const assert = require('node:assert/strict');
const test = require('node:test');
const {
    buildTableHtmlFromPlainText,
    escapeHtmlText,
    looksLikeSpreadsheetPlainText,
    normalizeClipboardText,
    parseSpreadsheetPlainText,
} = require('../src/editor/spreadsheet-paste.js');

test('normalizeClipboardText strips zero-width and non-breaking spaces', () => {
    assert.equal(normalizeClipboardText(' a\u00a0b\u200b '), 'a b');
});

test('parseSpreadsheetPlainText preserves trailing empty columns and rows', () => {
    const parsed = parseSpreadsheetPlainText('A\tB\t\n1\t\t\n');

    assert.deepEqual(parsed, {
        rows: 2,
        cols: 3,
        matrix: [
            ['A', 'B', ''],
            ['1', '', ''],
        ],
    });
});

test('looksLikeSpreadsheetPlainText detects tabular clipboard data', () => {
    assert.equal(looksLikeSpreadsheetPlainText('A\tB'), true);
    assert.equal(looksLikeSpreadsheetPlainText('A\nB'), true);
    assert.equal(looksLikeSpreadsheetPlainText('plain text'), false);
});

test('buildTableHtmlFromPlainText wraps each cell in a paragraph for TipTap', () => {
    const html = buildTableHtmlFromPlainText('Name\tAmount\nTax\t100');

    assert.match(html, /^<table><tbody><tr><td><p>Name<\/p><\/td><td><p>Amount<\/p><\/td><\/tr>/);
    assert.match(html, /<tr><td><p>Tax<\/p><\/td><td><p>100<\/p><\/td><\/tr><\/tbody><\/table>$/);
    assert.doesNotMatch(html, /<script/i);
});

test('buildTableHtmlFromPlainText escapes HTML in cell values', () => {
    const html = buildTableHtmlFromPlainText('<b>Total</b>\t1 & 2');
    assert.match(html, /<td><p>&lt;b&gt;Total&lt;\/b&gt;<\/p><\/td>/);
    assert.match(html, /<td><p>1 &amp; 2<\/p><\/td>/);
});

// ----------------------------------------
// Edge cases (paste parser contract)
// ----------------------------------------

test('normalizeClipboardText treats missing input as empty text', () => {
    assert.equal(normalizeClipboardText(null), '');
    assert.equal(normalizeClipboardText(undefined), '');
    assert.equal(normalizeClipboardText(''), '');
});

test('normalizeClipboardText removes every invisible clipboard character', () => {
    // Excel cells can end with any of these; a cell of only invisibles
    // must read as empty (the editor's cellLooksEmpty relies on this).
    assert.equal(normalizeClipboardText('\u200ba\u200c\u200db\ufeff'), 'ab');
    assert.equal(normalizeClipboardText('\u00a0\u200b'), '');
});

test('normalizeClipboardText turns non-breaking spaces into plain spaces and trims', () => {
    assert.equal(normalizeClipboardText('\u00a0Hello\u00a0World\u00a0'), 'Hello World');
});

test('parseSpreadsheetPlainText rejects missing or non-string input', () => {
    assert.equal(parseSpreadsheetPlainText(''), null);
    assert.equal(parseSpreadsheetPlainText(null), null);
    assert.equal(parseSpreadsheetPlainText(undefined), null);
    assert.equal(parseSpreadsheetPlainText(42), null);
    assert.equal(parseSpreadsheetPlainText({}), null);
});

test('parseSpreadsheetPlainText accepts CRLF and lone-CR line endings', () => {
    assert.deepEqual(parseSpreadsheetPlainText('A\tB\r\n1\t2'), {
        rows: 2,
        cols: 2,
        matrix: [['A', 'B'], ['1', '2']],
    });
    assert.deepEqual(parseSpreadsheetPlainText('A\rB'), {
        rows: 2,
        cols: 1,
        matrix: [['A'], ['B']],
    });
});

test('parseSpreadsheetPlainText pads ragged rows to the widest row', () => {
    assert.deepEqual(parseSpreadsheetPlainText('A\tB\tC\n1\n2\t3'), {
        rows: 3,
        cols: 3,
        matrix: [
            ['A', 'B', 'C'],
            ['1', '', ''],
            ['2', '3', ''],
        ],
    });
});

test('parseSpreadsheetPlainText maps a tab-only line to empty cells', () => {
    assert.deepEqual(parseSpreadsheetPlainText('\t\t'), {
        rows: 1,
        cols: 3,
        matrix: [['', '', '']],
    });
});

test('parseSpreadsheetPlainText strips exactly one trailing newline', () => {
    // Excel selections always end with one newline; a DOUBLE newline means the
    // user deliberately included an empty last row — keep it.
    assert.deepEqual(parseSpreadsheetPlainText('A\tB\n1\t2\n\n'), {
        rows: 3,
        cols: 2,
        matrix: [['A', 'B'], ['1', '2'], ['', '']],
    });
});

test('parseSpreadsheetPlainText still parses tab-free single lines (size gate lives in looksLike)', () => {
    // Parsing alone does not decide "is a table" — plain sentences parse as a
    // 1×1 grid; looksLikeSpreadsheetPlainText is what keeps them out.
    assert.deepEqual(parseSpreadsheetPlainText('just a sentence'), {
        rows: 1,
        cols: 1,
        matrix: [['just a sentence']],
    });
});

test('looksLikeSpreadsheetPlainText treats CR/CRLF text as tabular and rejects empties', () => {
    assert.equal(looksLikeSpreadsheetPlainText('A\r\nB'), true);
    assert.equal(looksLikeSpreadsheetPlainText('A\rB'), true);
    assert.equal(looksLikeSpreadsheetPlainText(''), false);
    assert.equal(looksLikeSpreadsheetPlainText(null), false);
    assert.equal(looksLikeSpreadsheetPlainText('word'), false);
});

test('escapeHtmlText escapes quotes and entities literally without double-escaping', () => {
    assert.equal(escapeHtmlText('a & b < c > d " e'), 'a &amp; b &lt; c &gt; d &quot; e');
    // Already-escaped input is escaped AGAIN — values are treated as literal
    // text, never as HTML that should survive.
    assert.equal(escapeHtmlText('&amp;'), '&amp;amp;');
});

test('escapeHtmlText accepts non-string values and nullish input', () => {
    assert.equal(escapeHtmlText(1250.5), '1250.5');
    assert.equal(escapeHtmlText(null), '');
    assert.equal(escapeHtmlText(undefined), '');
});

test('buildTableHtmlFromPlainText returns null for missing input', () => {
    assert.equal(buildTableHtmlFromPlainText(''), null);
    assert.equal(buildTableHtmlFromPlainText(null), null);
    assert.equal(buildTableHtmlFromPlainText(42), null);
});

test('buildTableHtmlFromPlainText makes header-free single-column tables from plain lines', () => {
    // TSV-built tables never get a header row — pinned because the E2E suite
    // asserts all <td> for pasted tables.
    assert.equal(
        buildTableHtmlFromPlainText('Jan\nFeb'),
        '<table><tbody><tr><td><p>Jan</p></td></tr><tr><td><p>Feb</p></td></tr></tbody></table>'
    );
});

test('buildTableHtmlFromPlainText renders a 6×4 grid as 6 rows and 24 cells', () => {
    const lines = [];
    for (let r = 0; r < 6; r += 1) {
        lines.push([0, 1, 2, 3].map((c) => `r${r}c${c}`).join('\t'));
    }

    const html = buildTableHtmlFromPlainText(lines.join('\n'));

    assert.equal(html.split('<tr>').length - 1, 6);
    assert.equal(html.split('<td>').length - 1, 24);
    assert.match(html, /<td><p>r5c3<\/p><\/td><\/tr><\/tbody><\/table>$/);
});