const assert = require('node:assert/strict');
const test = require('node:test');

const {
    ELEMENT_NODE,
    TEXT_NODE,
    cellLooksEmpty,
    countLeadingEmptyPlainRows,
    countTrailingEmptyPlainRows,
    fitTableToPlainDimensions,
    getTableRows,
    pickBestTables,
    rowHasZeroHeight,
    rowLooksEmpty,
    sanitizeElementAttributes,
    sanitizePastedTableHtml,
    simplifyExcelCell,
} = require('../src/editor/excel-table-html.js');

// ----------------------------------------
// Duck-typed DOM fakes (the repo has no jsdom; these exercise the module's
// REAL decisions, while the DOMParser-heavy full pipeline is e2e territory).
// ----------------------------------------

/** Element fake that records attribute removals/replacements. */
function fakeElement(attributes = []) {
    const el = {
        attributes,
        removedNames: [],
        setCalls: [],
        removeAttribute(name) {
            el.attributes = el.attributes.filter((attr) => attr.name !== name);
            el.removedNames.push(name);
        },
        setAttribute(name, value) {
            el.setCalls.push([name, value]);
        },
    };
    return el;
}

/** Cell fake: TD/TH with text content, cloneable like cellLooksEmpty expects. */
function fakeCell(text, tagName = 'TD') {
    return {
        tagName,
        textContent: text,
        removed: false,
        remove() { this.removed = true; },
        cloneNode() {
            return { querySelectorAll: () => [], textContent: this.textContent };
        },
    };
}

/** Row fake: TR with direct TD/TH children and simple attribute lookups. */
function fakeRow(cells, attrs = {}) {
    return {
        children: cells,
        removed: false,
        remove() { this.removed = true; },
        getAttribute(name) {
            return attrs[name] === undefined ? null : attrs[name];
        },
    };
}

/** Table fake: getTableRows-style queries return non-removed rows. */
function fakeTable(rows) {
    return {
        querySelectorAll(selector) {
            if (selector.includes('> tr') || selector === 'tr') {
                return rows.filter((row) => !row.removed);
            }
            return []; // colgroup col, td/th probes, nested tables…
        },
    };
}

// ----------------------------------------
// sanitizeElementAttributes (on* handlers, mso classes, style reduction)
// ----------------------------------------

test('sanitizeElementAttributes strips inline on* event handlers', () => {
    const el = fakeElement([
        { name: 'onerror', value: 'steal()' },
        { name: 'ONCLICK', value: 'pwn()' },
        { name: 'width', value: '72' },
    ]);

    sanitizeElementAttributes(el);

    assert.ok(el.removedNames.includes('onerror'));
    assert.ok(el.removedNames.includes('ONCLICK'));
    assert.equal(el.attributes.some((attr) => attr.name.toLowerCase().startsWith('on')), false);
});

test('sanitizeElementAttributes drops Excel class noise but keeps real classes', () => {
    const msoEl = fakeElement([{ name: 'class', value: 'xl65 mso-default' }]);
    const realEl = fakeElement([{ name: 'class', value: 'legit-note-class' }]);

    sanitizeElementAttributes(msoEl);
    sanitizeElementAttributes(realEl);

    assert.deepEqual(msoEl.removedNames, ['class']);
    assert.deepEqual(realEl.removedNames, []);
});

test('sanitizeElementAttributes keeps a plain width style and removes junk styles', () => {
    const widthEl = fakeElement([{ name: 'style', value: 'width:72.0pt;background:white' }]);
    const junkEl = fakeElement([{ name: 'style', value: 'mso-width-source:userset' }]);
    const plainEl = fakeElement([{ name: 'style', value: 'color:red' }]);

    sanitizeElementAttributes(widthEl);
    sanitizeElementAttributes(junkEl);
    sanitizeElementAttributes(plainEl);

    // width survives (reduced to a width-only style), mso junk is removed,
    // and a style with none of the noise keywords is left untouched.
    assert.deepEqual(widthEl.setCalls, [['style', 'width:72.0pt']]);
    assert.deepEqual(junkEl.removedNames, ['style']);
    assert.deepEqual(plainEl.removedNames, []);
    assert.deepEqual(plainEl.setCalls, []);
});

// ----------------------------------------
// Empty cell / row detection and zero-height rows
// ----------------------------------------

test('cellLooksEmpty ignores invisible characters and media noise', () => {
    assert.equal(cellLooksEmpty(fakeCell(' \u00a0\u200b ')), true);
    assert.equal(cellLooksEmpty(fakeCell('')), true);
    assert.equal(cellLooksEmpty(fakeCell('100')), false);
    assert.equal(cellLooksEmpty(fakeCell('Tax')), false);
});

test('rowLooksEmpty is true for rows without TD/TH cells or with only empty cells', () => {
    assert.equal(rowLooksEmpty({ children: [] }), true);
    assert.equal(rowLooksEmpty(fakeRow([fakeCell(''), fakeCell(' \u00a0 ')])), true);
    assert.equal(rowLooksEmpty(fakeRow([fakeCell(''), fakeCell('Total')])), false);
});

test('rowHasZeroHeight detects spacer rows Excel hides with attributes or styles', () => {
    assert.equal(rowHasZeroHeight(fakeRow([], { height: '0' })), true);
    assert.equal(rowHasZeroHeight(fakeRow([], { height: '0pt' })), true);
    assert.equal(
        rowHasZeroHeight(fakeRow([], { style: 'display:none;mso-height-source:userset' })),
        true,
    );
    assert.equal(
        rowHasZeroHeight(fakeRow([], { style: 'height:12.75pt' })),
        false,
    );
    assert.equal(rowHasZeroHeight(fakeRow([], { height: '20' })), false);
});

// ----------------------------------------
// Plain-text matrix row counting (drives the HTML fit)
// ----------------------------------------

test('countLeading/TrailingEmptyPlainRows measure blank margins in the TSV matrix', () => {
    const matrix = [
        ['', '', ''],
        ['A', 'B', ''],
        ['1', '', ''],
        ['', '', '\u00a0'],
    ];

    assert.equal(countLeadingEmptyPlainRows(matrix), 1);
    assert.equal(countTrailingEmptyPlainRows(matrix), 1);
    assert.equal(countLeadingEmptyPlainRows([['A']]), 0);
    assert.equal(countTrailingEmptyPlainRows([['A']]), 0);
    assert.equal(countLeadingEmptyPlainRows([]), 0);
});

// ----------------------------------------
// fitTableToPlainDimensions (phantom column / spacer row / overflow trim)
// ----------------------------------------

test('fitTableToPlainDimensions trims the Excel phantom trailing column', () => {
    const row1 = fakeRow([fakeCell('A'), fakeCell('B'), fakeCell('')]);
    const row2 = fakeRow([fakeCell('1'), fakeCell('2'), fakeCell('')]);
    const table = fakeTable([row1, row2]);

    fitTableToPlainDimensions(table, { rows: 2, cols: 2, matrix: [['A', 'B'], ['1', '2']] });

    // Every row loses exactly its third (empty) cell.
    assert.deepEqual(row1.children.map((cell) => cell.removed), [false, false, true]);
    assert.deepEqual(row2.children.map((cell) => cell.removed), [false, false, true]);
});

test('fitTableToPlainDimensions drops trailing empty rows beyond the TSV shape', () => {
    const kept = fakeRow([fakeCell('Total'), fakeCell('100')]);
    const spacer = fakeRow([fakeCell(''), fakeCell('')]);
    const table = fakeTable([kept, spacer]);

    fitTableToPlainDimensions(table, { rows: 1, cols: 2, matrix: [['Total', '100']] });

    assert.equal(kept.removed, false);
    assert.equal(spacer.removed, true);
});

test('fitTableToPlainDimensions drops zero-height spacer rows first', () => {
    const row1 = fakeRow([fakeCell('A')]);
    const hidden = fakeRow([fakeCell('')], { height: '0' });
    const row2 = fakeRow([fakeCell('B')]);
    const table = fakeTable([row1, hidden, row2]);

    fitTableToPlainDimensions(table, { rows: 2, cols: 1, matrix: [['A'], ['B']] });

    assert.equal(row1.removed, false);
    assert.equal(hidden.removed, true);
    assert.equal(row2.removed, false);
});

test('fitTableToPlainDimensions keeps intentional blank rows the TSV includes', () => {
    const row1 = fakeRow([fakeCell('A')]);
    const blank = fakeRow([fakeCell('')]);
    const row2 = fakeRow([fakeCell('B')]);
    const table = fakeTable([row1, blank, row2]);

    // The plain-text selection contains the blank row on purpose — keep it.
    fitTableToPlainDimensions(table, { rows: 3, cols: 1, matrix: [['A'], [''], ['B']] });

    assert.equal(row1.removed, false);
    assert.equal(blank.removed, false);
    assert.equal(row2.removed, false);
});

test('fitTableToPlainDimensions falls back to bottom-drop for non-empty extras', () => {
    const rows = [
        fakeRow([fakeCell('A')]),
        fakeRow([fakeCell('X')]),
        fakeRow([fakeCell('Y')]),
    ];
    const table = fakeTable(rows);

    fitTableToPlainDimensions(table, { rows: 1, cols: 1, matrix: [['A']] });

    assert.equal(rows[0].removed, false);
    assert.equal(rows[1].removed, true);
    assert.equal(rows[2].removed, true);
});

test('fitTableToPlainDimensions ignores a missing plainDims and untouched tables', () => {
    const row = fakeRow([fakeCell('A')]);
    const table = fakeTable([row]);

    fitTableToPlainDimensions(table, null);

    assert.equal(row.removed, false);
    assert.deepEqual(getTableRows(table), [row]);
});

// ----------------------------------------
// Table picking (Excel often pastes several nested/scratch tables)
// ----------------------------------------

test('pickBestTables keeps the richest table and discards empty scratch tables', () => {
    const small = fakeTable([fakeRow([fakeCell('a')])]);
    const rich = fakeTable([
        fakeRow([fakeCell('A'), fakeCell('B')]),
        fakeRow([fakeCell('1'), fakeCell('2')]),
    ]);

    assert.deepEqual(pickBestTables([rich]), [rich]);
    assert.deepEqual(pickBestTables([small, rich]), [rich]);
});

// ----------------------------------------
// sanitizePastedTableHtml guards (the DOMParser pipeline itself is e2e)
// ----------------------------------------

test('TEXT_NODE and ELEMENT_NODE match the DOM Node interface', () => {
    // A swapped pair would keep wrapping <p> cells instead of unwrapping them.
    assert.equal(ELEMENT_NODE, 1);
    assert.equal(TEXT_NODE, 3);
});

test('simplifyExcelCell unwraps a single wrapping paragraph using real nodeTypes', () => {
    const paragraph = {
        nodeType: ELEMENT_NODE,
        tagName: 'P',
        textContent: 'hello',
        innerHTML: 'hello',
        querySelector() { return null; },
        cloneNode() {
            return { textContent: 'hello', querySelectorAll() { return []; } };
        },
    };
    const cell = {
        childNodes: [paragraph],
        innerHTML: '<p>hello</p>',
        textContent: 'hello',
        querySelectorAll() { return []; },
        querySelector() { return null; },
        cloneNode() {
            return { textContent: 'hello', querySelectorAll() { return []; } };
        },
    };

    simplifyExcelCell(cell);

    assert.equal(cell.innerHTML, 'hello');
});

test('sanitizePastedTableHtml passes HTML through unchanged without a DOM', () => {
    // Node has no DOMParser; the editor bundle does. This guard keeps the
    // module importable (and testable) outside the browser.
    const html = '<table><tr><td>A</td></tr></table>';

    assert.equal(sanitizePastedTableHtml(html), html);
    assert.equal(sanitizePastedTableHtml(html, 'A\n'), html);
});
