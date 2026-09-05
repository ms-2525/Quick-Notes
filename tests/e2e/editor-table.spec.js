/**
 * E2E: table behaviour in the rich editor.
 *
 * Covers the whole table lifecycle a user touches:
 * - inserting tables (toolbar button) and where they land (between paragraphs,
 *   at the start, at the end, inside another table)
 * - the right-click table context menu (open, actions, outside/Escape close,
 *   trash-preview guard)
 * - row operations: insert above/below, delete, delete-header-row, delete-last-row
 *   refusal, repeated inserts, undo
 * - column operations: insert before/after, delete, delete-first-column,
 *   delete-last-column refusal, add+delete round trip, undo
 * - deleting the whole table (context menu, full-cell-selection Backspace/Delete)
 *   and undo
 * - typing and keyboard navigation inside cells (Tab / Shift+Tab, Enter,
 *   Backspace safety)
 * - mouse selection (click, drag multi-cell selection, Shift+click extend,
 *   double-click word, triple-click paragraph) and the column-resize gesture
 * - paste from spreadsheets (Excel/Sheets TSV + HTML) with dimension fitting
 * - persistence: save → disk HTML, restart round-trip, auto-save, order kept
 *
 * Library behaviours verified against the prosemirror-tables source and pinned
 * here on purpose (these are contracts other code may rely on):
 * - Tab on the LAST cell appends a new row and moves into it.
 * - Deleting the only remaining row/column is refused by prosemirror-tables
 *   (the command returns false) — the app shows a warning notification and the
 *   table survives.
 * - A row added directly above/below the header row becomes a normal (td) row;
 *   the header row is never duplicated.
 */
const { test, expect } = require('../helpers/fixtures');

const EDITABLE = '#editor [contenteditable="true"]';
const MENU = '#table-context-menu';
const WARNING_TOAST = '.notification-warning';

// ----------------------------------------
// Shared helpers
// ----------------------------------------

/** Creates a fully saved empty note and clicks into the editor. */
async function startEmptyNote(session, title) {
    await session.createNote(title, '');
    const { page } = session;
    await page.locator(EDITABLE).click();
    return page;
}

/** Inserts the default table via the real toolbar button (3×3 with header). */
async function insertDefaultTable(page) {
    // Relative count: several tests insert a SECOND table into a note that
    // already has one.
    const before = await page.locator('#editor table').count();
    await page.locator('#insert-table-btn').click();
    await expect(page.locator('#editor table')).toHaveCount(before + 1);
}

/**
 * Locator for one cell (header cells surface as th, body cells as td).
 * Uses DIRECT rows only — a nested table inside a cell must never leak its
 * rows into outer-table indexing.
 */
function cellLoc(page, row, col, tableIndex = 0) {
    return page
        .locator('#editor table')
        .nth(tableIndex)
        .locator('xpath=./thead/tr | ./tbody/tr | ./tfoot/tr | ./tr')
        .nth(row)
        .locator('th, td')
        .nth(col);
}

/** Direct-row selector: never rows of tables nested inside cells. */
const DIRECT_ROWS_SELECTOR =
    ':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr';

/** The table as a matrix of trimmed cell texts. Null when no table exists. */
async function getTableMatrix(page, tableIndex = 0) {
    return page.evaluate(({ index, selector }) => {
        const table = document.querySelectorAll('#editor table')[index];
        if (!table) return null;
        return Array.from(table.querySelectorAll(selector)).map((tr) =>
            Array.from(tr.children)
                .filter((cell) => /^(TD|TH)$/i.test(cell.tagName))
                .map((cell) => cell.textContent.trim())
        );
    }, { index: tableIndex, selector: DIRECT_ROWS_SELECTOR });
}

/** Per-row arrays of cell tag names ('th' / 'td'). */
async function getRowCellTags(page, tableIndex = 0) {
    return page.evaluate(({ index, selector }) => {
        const table = document.querySelectorAll('#editor table')[index];
        if (!table) return null;
        return Array.from(table.querySelectorAll(selector)).map((tr) =>
            Array.from(tr.children)
                .filter((cell) => /^(TD|TH)$/i.test(cell.tagName))
                .map((cell) => cell.tagName.toLowerCase())
        );
    }, { index: tableIndex, selector: DIRECT_ROWS_SELECTOR });
}

/** Right-clicks a cell and waits for the custom table menu to appear. */
async function rightClickCell(page, row, col, tableIndex = 0) {
    await cellLoc(page, row, col, tableIndex).click({ button: 'right' });
    await expect(page.locator(MENU)).toBeVisible();
}

/** Clicks one of the menu's data-table-action buttons. */
async function clickMenuAction(page, action) {
    await page.locator(`${MENU} [data-table-action="${action}"]`).click();
}

/** Clicks a cell and types text into it. */
async function fillCell(page, row, col, text, tableIndex = 0) {
    await cellLoc(page, row, col, tableIndex).click();
    await page.keyboard.type(text);
}

/**
 * Fills a 3×3 table with predictable letters: row 0 = A1..A3 etc.
 * Waits until the editor actually shows that content.
 */
async function fillNineCells(page) {
    const matrix = [
        ['A1', 'A2', 'A3'],
        ['B1', 'B2', 'B3'],
        ['C1', 'C2', 'C3'],
    ];
    for (let row = 0; row < matrix.length; row += 1) {
        for (let col = 0; col < matrix[row].length; col += 1) {
            await fillCell(page, row, col, matrix[row][col]);
        }
    }
    await expect.poll(() => getTableMatrix(page)).toEqual(matrix);
    return matrix;
}

/**
 * Writes to the real OS clipboard — exactly what Excel puts there: an HTML
 * fragment plus the tab-separated plain text — then presses Ctrl+V.
 */
async function pasteFromClipboard(session, { text = '', html = '' } = {}) {
    const payload = {};
    if (text) payload.text = text;
    if (html) payload.html = html;
    await session.electronApp.evaluate(({ clipboard }, data) => {
        clipboard.write(data);
    }, payload);
    await session.page.keyboard.press('Control+v');
}

/** Top-level blocks of the ProseMirror document as outer HTML strings. */
async function getTopLevelBlocks(page) {
    return page.evaluate(() =>
        Array.from(document.querySelector('#editor .ProseMirror').children).map(
            (element) => element.outerHTML
        )
    );
}

// ----------------------------------------
// 1. Inserting tables
// ----------------------------------------

test.describe('Inserting tables', () => {
    test('toolbar button inserts a 3×3 table with a header row in an empty note', async ({ session }) => {
        const page = await startEmptyNote(session, 'Insert basics');

        await insertDefaultTable(page);

        expect(await getTableMatrix(page)).toEqual([
            ['', '', ''],
            ['', '', ''],
            ['', '', ''],
        ]);
        const tags = await getRowCellTags(page);
        expect(tags[0]).toEqual(['th', 'th', 'th']);
        expect(tags[1]).toEqual(['td', 'td', 'td']);
        expect(tags[2]).toEqual(['td', 'td', 'td']);
    });

    test('inserting between two paragraphs keeps both texts around the table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Insert between');

        await page.keyboard.type('Above');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Below');

        // Park the caret at the end of the "Above" line, then insert.
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('End');
        await insertDefaultTable(page);

        const blocks = await getTopLevelBlocks(page);
        expect(blocks).toHaveLength(3);
        expect(blocks[0]).toContain('Above');
        expect(blocks[1]).toContain('<table');
        expect(blocks[2]).toContain('Below');
    });

    test('inserting with the caret in the middle of a word splits it without losing characters', async ({ session }) => {
        const page = await startEmptyNote(session, 'Insert mid-word');

        await page.keyboard.type('HelloWorld');
        await page.keyboard.press('Home');
        for (let i = 0; i < 5; i += 1) {
            await page.keyboard.press('ArrowRight'); // caret between Hello | World
        }
        await insertDefaultTable(page);

        const blocks = await getTopLevelBlocks(page);
        expect(blocks).toHaveLength(3);
        expect(blocks[0]).toContain('Hello');
        expect(blocks[1]).toContain('<table');
        expect(blocks[2]).toContain('World');
    });

    test('inserting at the very start puts the table above the existing text', async ({ session }) => {
        const page = await startEmptyNote(session, 'Insert at start');

        await page.keyboard.type('Content here');
        await page.keyboard.press('Home');
        await insertDefaultTable(page);

        const blocks = await getTopLevelBlocks(page);
        expect(blocks[0]).toContain('<table');
        expect(blocks[1]).toContain('Content here');
    });

    test('a second table can be added below the first one', async ({ session }) => {
        const page = await startEmptyNote(session, 'Two tables');

        await insertDefaultTable(page);
        // TrailingNode keeps an empty paragraph below a table — click it.
        await page.locator('#editor .ProseMirror > p').last().click();
        await page.keyboard.type('middle text');
        await page.keyboard.press('Enter');
        await insertDefaultTable(page);

        await expect(page.locator('#editor table')).toHaveCount(2);
        const blocks = await getTopLevelBlocks(page);
        expect(blocks[0]).toContain('<table');
        expect(blocks[1]).toContain('middle text');
        expect(blocks[2]).toContain('<table');
    });

    test('inserting while the caret is inside another table stays valid (nested)', async ({ session }) => {
        const page = await startEmptyNote(session, 'Nested insert');

        await insertDefaultTable(page);
        await page.keyboard.type('outer'); // caret lands in the first cell

        await page.locator('#insert-table-btn').click();
        await expect(page.locator('#editor table')).toHaveCount(2);

        // TipTap's cell content model (block+) nests the second table inside
        // the cell. Both tables must exist and the outer cell text survive.
        expect(await getTableMatrix(page)).toEqual([
            ['outer', '', ''],
            ['', '', ''],
            ['', '', ''],
        ]);
        expect(await getTableMatrix(page, 1)).toEqual([
            ['', '', ''],
            ['', '', ''],
            ['', '', ''],
        ]);
    });
});

// ----------------------------------------
// 2. Context menu
// ----------------------------------------

test.describe('Table context menu', () => {
    test('right-clicking a cell opens the custom menu with all 7 actions', async ({ session }) => {
        const page = await startEmptyNote(session, 'Menu opens');

        await insertDefaultTable(page);
        await rightClickCell(page, 1, 1);

        for (const action of [
            'addRowBefore',
            'addRowAfter',
            'deleteRow',
            'addColumnBefore',
            'addColumnAfter',
            'deleteColumn',
            'deleteTable',
        ]) {
            await expect(page.locator(`${MENU} [data-table-action="${action}"]`)).toBeVisible();
        }
    });

    test('right-clicking the header (th) cell opens the menu too', async ({ session }) => {
        const page = await startEmptyNote(session, 'Menu on header');

        await insertDefaultTable(page);
        await rightClickCell(page, 0, 2);
    });

    test('right-clicking outside a table keeps the menu hidden', async ({ session }) => {
        const page = await startEmptyNote(session, 'Menu outside');

        await page.keyboard.type('just a paragraph');
        await page.locator('#editor p').first().click({ button: 'right' });

        await expect(page.locator(MENU)).toBeHidden();
    });

    test('Escape closes the menu (highest escape priority) and leaves the table intact', async ({ session }) => {
        const page = await startEmptyNote(session, 'Menu escape');

        await insertDefaultTable(page);
        await rightClickCell(page, 1, 1);

        await page.keyboard.press('Escape');

        await expect(page.locator(MENU)).toBeHidden();
        expect(await getTableMatrix(page)).toHaveLength(3);
    });

    test('clicking an action runs it and closes the menu', async ({ session }) => {
        const page = await startEmptyNote(session, 'Menu action closes');

        await insertDefaultTable(page);
        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'addRowAfter');

        await expect(page.locator(MENU)).toBeHidden();
        expect(await getTableMatrix(page)).toHaveLength(4);
    });

    test('right-click never edits the cell: a warning toast proves the refusal path works', async ({ session }) => {
        // A 1-row table cannot lose its only row — prosemirror-tables refuses
        // and the app must say so instead of silently doing nothing.
        const page = await startEmptyNote(session, 'Menu refusal toast');

        await pasteFromClipboard(session, {
            text: 'A\tB\tC',
            html: '<table><tr><td>A</td><td>B</td><td>C</td></tr></table>',
        });
        await expect(page.locator('#editor table')).toHaveCount(1);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'deleteRow');

        await expect(page.locator(WARNING_TOAST)).toContainText(
            'That table operation is not available here.'
        );
        expect(await getTableMatrix(page)).toEqual([['A', 'B', 'C']]);
    });
});

// ----------------------------------------
// 3. Row operations
// ----------------------------------------

test.describe('Row operations', () => {
    test('insert row above a middle row adds an empty row above it', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row above');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'addRowBefore');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['', '', ''],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('insert row below a middle row adds an empty row below it', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row below');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'addRowAfter');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['', '', ''],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('insert row above the header creates a normal row above it (header never duplicated)', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row above header');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 0, 1);
        await clickMenuAction(page, 'addRowBefore');

        const tags = await getRowCellTags(page);
        expect(tags).toHaveLength(4);
        expect(tags[0]).toEqual(['td', 'td', 'td']);
        expect(tags[1]).toEqual(['th', 'th', 'th']);
        expect(await getTableMatrix(page)).toEqual([
            ['', '', ''],
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('insert row below the header creates a normal row between header and body', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row below header');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'addRowAfter');

        const tags = await getRowCellTags(page);
        expect(tags).toHaveLength(4);
        expect(tags[0]).toEqual(['th', 'th', 'th']);
        expect(tags[1]).toEqual(['td', 'td', 'td']);
        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['', '', ''],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('insert row below the last row appends at the bottom', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row at bottom');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 2, 1);
        await clickMenuAction(page, 'addRowAfter');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
            ['', '', ''],
        ]);
    });

    test('delete a middle row removes just that row', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row delete middle');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 2);
        await clickMenuAction(page, 'deleteRow');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('delete the header row keeps the remaining body rows', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row delete header');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'deleteRow');

        expect(await getTableMatrix(page)).toEqual([
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
        const tags = await getRowCellTags(page);
        expect(tags[0]).toEqual(['td', 'td', 'td']);
    });

    test('rows can be added repeatedly and each lands in the right place', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row repeated');

        await insertDefaultTable(page);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'addRowAfter');
        await rightClickCell(page, 1, 0);
        await clickMenuAction(page, 'addRowAfter');
        await rightClickCell(page, 2, 0);
        await clickMenuAction(page, 'addRowAfter');

        const matrix = await getTableMatrix(page);
        expect(matrix).toHaveLength(6);
        expect(matrix.every((row) => row.length === 3)).toBe(true);
    });

    test('undo brings back a deleted row with its content', async ({ session }) => {
        const page = await startEmptyNote(session, 'Row undo');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 0);
        await clickMenuAction(page, 'deleteRow');
        expect(await getTableMatrix(page)).toHaveLength(2);

        await page.keyboard.press('Control+z');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });
});

// ----------------------------------------
// 4. Column operations
// ----------------------------------------

test.describe('Column operations', () => {
    test('insert column before a middle column shifts existing content right', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col before');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'addColumnBefore');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', '', 'A2', 'A3'],
            ['B1', '', 'B2', 'B3'],
            ['C1', '', 'C2', 'C3'],
        ]);
    });

    test('insert column after a middle column leaves a gap behind it', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col after');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'addColumnAfter');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', '', 'A3'],
            ['B1', 'B2', '', 'B3'],
            ['C1', 'C2', '', 'C3'],
        ]);
    });

    test('insert column before the first column adds a leading column', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col first');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'addColumnBefore');

        expect(await getTableMatrix(page)).toEqual([
            ['', 'A1', 'A2', 'A3'],
            ['', 'B1', 'B2', 'B3'],
            ['', 'C1', 'C2', 'C3'],
        ]);
        const tags = await getRowCellTags(page);
        expect(tags[0]).toHaveLength(4);
    });

    test('insert column after the last column appends a trailing column', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col last');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 2, 2);
        await clickMenuAction(page, 'addColumnAfter');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3', ''],
            ['B1', 'B2', 'B3', ''],
            ['C1', 'C2', 'C3', ''],
        ]);
    });

    test('delete a middle column removes it and keeps other content', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col delete middle');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'deleteColumn');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A3'],
            ['B1', 'B3'],
            ['C1', 'C3'],
        ]);
    });

    test('delete the first (header) column keeps the remaining columns', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col delete first');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'deleteColumn');

        expect(await getTableMatrix(page)).toEqual([
            ['A2', 'A3'],
            ['B2', 'B3'],
            ['C2', 'C3'],
        ]);
        // The header row keeps its th cells for the remaining columns.
        const tags = await getRowCellTags(page);
        expect(tags[0]).toEqual(['th', 'th']);
    });

    test('deleting the only column is refused with a warning toast (table survives)', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col refusal');

        await pasteFromClipboard(session, {
            text: 'Jan\nFeb\nMar',
            html: '<table><tr><td>Jan</td></tr><tr><td>Feb</td></tr><tr><td>Mar</td></tr></table>',
        });
        await expect(page.locator('#editor table')).toHaveCount(1);

        await rightClickCell(page, 0, 0);
        await clickMenuAction(page, 'deleteColumn');

        await expect(page.locator(WARNING_TOAST)).toContainText(
            'That table operation is not available here.'
        );
        expect(await getTableMatrix(page)).toEqual([['Jan'], ['Feb'], ['Mar']]);
    });

    test('adding a column and deleting it returns to the original grid', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col round trip');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 2);
        await clickMenuAction(page, 'addColumnAfter');
        expect((await getTableMatrix(page))[0]).toHaveLength(4);

        await rightClickCell(page, 1, 3);
        await clickMenuAction(page, 'deleteColumn');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('undo restores a deleted column', async ({ session }) => {
        const page = await startEmptyNote(session, 'Col undo');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'deleteColumn');
        expect((await getTableMatrix(page))[0]).toHaveLength(2);

        await page.keyboard.press('Control+z');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });
});

// ----------------------------------------
// 5. Delete table
// ----------------------------------------

test.describe('Delete table', () => {
    test('delete table removes it while the text around it stays', async ({ session }) => {
        const page = await startEmptyNote(session, 'Delete table');

        await page.keyboard.type('Top');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Bottom');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('End');
        await insertDefaultTable(page);

        await rightClickCell(page, 1, 1);
        await clickMenuAction(page, 'deleteTable');

        await expect(page.locator('#editor table')).toHaveCount(0);
        const blocks = await getTopLevelBlocks(page);
        expect(blocks.some((block) => block.includes('Top'))).toBe(true);
        expect(blocks.some((block) => block.includes('Bottom'))).toBe(true);
    });

    test('deleting one of two tables keeps the other intact', async ({ session }) => {
        const page = await startEmptyNote(session, 'Two tables delete one');

        await insertDefaultTable(page);
        await page.locator('#editor .ProseMirror > p').last().click();
        await page.keyboard.type('between');
        await page.keyboard.press('Enter');
        await insertDefaultTable(page);

        await rightClickCell(page, 1, 1, 1); // second table
        await clickMenuAction(page, 'deleteTable');

        await expect(page.locator('#editor table')).toHaveCount(1);
        expect(await getTableMatrix(page, 0)).toHaveLength(3);
        const blocks = await getTopLevelBlocks(page);
        expect(blocks.some((block) => block.includes('between'))).toBe(true);
    });

    test('undo brings back a deleted table with all its content', async ({ session }) => {
        const page = await startEmptyNote(session, 'Delete table undo');

        await insertDefaultTable(page);
        await fillNineCells(page);

        // prosemirror-history groups edits made within ~500ms of each other
        // (newGroupDelay). Without a pause, the last cell typing and the
        // deleteTable step land in ONE undo group, so a single Ctrl+Z would
        // only restore that cell's text instead of the table.
        await page.waitForTimeout(700);

        await rightClickCell(page, 2, 2);
        await clickMenuAction(page, 'deleteTable');
        await expect(page.locator('#editor table')).toHaveCount(0);

        await page.keyboard.press('Control+z');

        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
    });

    test('selecting every cell and pressing Backspace removes the whole table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Backspace all cells');

        await insertDefaultTable(page);
        await fillNineCells(page);

        await cellLoc(page, 0, 0).click();
        await cellLoc(page, 2, 2).click({ modifiers: ['Shift'] });
        await page.keyboard.press('Backspace');

        await expect(page.locator('#editor table')).toHaveCount(0);
    });

    test('selecting every cell and pressing Delete also removes the whole table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Delete key all cells');

        await insertDefaultTable(page);

        await cellLoc(page, 0, 0).click();
        await cellLoc(page, 2, 2).click({ modifiers: ['Shift'] });
        await page.keyboard.press('Delete');

        await expect(page.locator('#editor table')).toHaveCount(0);
    });
});

// ----------------------------------------
// 6. Editing inside cells
// ----------------------------------------

test.describe('Editing inside cells', () => {
    test('clicking a cell places the caret there and typing fills exactly that cell', async ({ session }) => {
        const page = await startEmptyNote(session, 'Type in cell');

        await insertDefaultTable(page);
        await fillCell(page, 1, 2, 'hello');

        expect(await getTableMatrix(page)).toEqual([
            ['', '', ''],
            ['', '', 'hello'],
            ['', '', ''],
        ]);
    });

    test('Enter inside a cell adds a line inside the cell, not a new row', async ({ session }) => {
        const page = await startEmptyNote(session, 'Enter in cell');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'one');
        await page.keyboard.press('Enter');
        await page.keyboard.type('two');

        expect(await page.locator('#editor table tr')).toHaveCount(3);
        // Two paragraphs now live inside that cell.
        const paragraphs = await page
            .locator('#editor table tr')
            .nth(1)
            .locator('td')
            .nth(1)
            .locator('p')
            .count();
        expect(paragraphs).toBe(2);
        const cellText = (await getTableMatrix(page))[1][1];
        expect(cellText).toContain('one');
        expect(cellText).toContain('two');
    });

    test('Tab moves to the next cell and typing lands there', async ({ session }) => {
        const page = await startEmptyNote(session, 'Tab next cell');

        await insertDefaultTable(page);
        await fillCell(page, 0, 0, 'r0c0');
        await page.keyboard.press('Tab');
        await page.keyboard.type('r0c1');

        expect((await getTableMatrix(page))[0]).toEqual(['r0c0', 'r0c1', '']);
    });

    test('Shift+Tab moves back to the previous cell', async ({ session }) => {
        const page = await startEmptyNote(session, 'Shift tab prev cell');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'first');
        await page.keyboard.press('Shift+Tab');
        await page.keyboard.type('second');

        expect((await getTableMatrix(page))[1]).toEqual(['second', 'first', '']);
    });

    test('Tab on the last cell appends a new row and moves into it', async ({ session }) => {
        const page = await startEmptyNote(session, 'Tab last cell adds row');

        await insertDefaultTable(page);
        await fillCell(page, 2, 2, 'last!');
        await page.keyboard.press('Tab');
        await page.keyboard.type('new row');

        expect(await page.locator('#editor table tr')).toHaveCount(4);
        expect((await getTableMatrix(page))[3]).toEqual(['new row', '', '']);
    });

    test('Backspace empties a cell but never deletes the table from inside it', async ({ session }) => {
        const page = await startEmptyNote(session, 'Backspace safety');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'gone');
        for (let i = 0; i < 10; i += 1) {
            await page.keyboard.press('Backspace');
        }

        expect(await page.locator('#editor table tr')).toHaveCount(3);
        expect((await getTableMatrix(page))[1][1]).toBe('');
    });

    test('header cells are typeable like body cells', async ({ session }) => {
        const page = await startEmptyNote(session, 'Type in header');

        await insertDefaultTable(page);
        await fillCell(page, 0, 1, 'Total');

        expect((await getTableMatrix(page))[0]).toEqual(['', 'Total', '']);
    });
});

// ----------------------------------------
// 7. Mouse selection & column resize
// ----------------------------------------

test.describe('Mouse selection & column resize', () => {
    test('dragging across empty cells selects multiple cells', async ({ session }) => {
        const page = await startEmptyNote(session, 'Drag selection');

        await insertDefaultTable(page);

        const from = await cellLoc(page, 0, 0).boundingBox();
        const to = await cellLoc(page, 1, 1).boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
        await page.mouse.up();

        // prosemirror-tables marks every cell of a CellSelection.
        await expect(page.locator('#editor .selectedCell')).toHaveCount(4);
    });

    test('Shift+click extends the selection from the current cell', async ({ session }) => {
        const page = await startEmptyNote(session, 'Shift click selection');

        await insertDefaultTable(page);
        await fillCell(page, 0, 0, 'anchor');

        await cellLoc(page, 1, 1).click({ modifiers: ['Shift'] });

        await expect(page.locator('#editor .selectedCell')).toHaveCount(4);
    });

    test('double-click inside a cell selects a word, not the whole table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Double click word');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'hello world');

        await cellLoc(page, 1, 1).locator('p').dblclick();

        const selected = await page.evaluate(() => window.getSelection().toString());
        expect(selected).toBe('world');
        await expect(page.locator('#editor .selectedCell')).toHaveCount(0);
    });

    test('triple-click inside a cell selects the paragraph line', async ({ session }) => {
        const page = await startEmptyNote(session, 'Triple click line');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'select me please');

        await cellLoc(page, 1, 1).locator('p').click({ clickCount: 3 });

        const selected = await page.evaluate(() => window.getSelection().toString());
        expect(selected).toBe('select me please');
    });

    test('dragging a column edge resizes the column instead of selecting text', async ({ session }) => {
        const page = await startEmptyNote(session, 'Column resize');

        await insertDefaultTable(page);
        await fillNineCells(page);

        const cell = await cellLoc(page, 1, 0).boundingBox();
        const edgeX = cell.x + cell.width - 1; // inside the 5px resize zone
        const y = cell.y + cell.height / 2;

        const widthBefore = await page.evaluate(() => {
            const col = document.querySelector('#editor table colgroup col');
            return col ? parseFloat(col.style.width) || col.getBoundingClientRect().width : null;
        });

        await page.mouse.move(edgeX, y);
        await page.mouse.down();
        await page.mouse.move(edgeX + 40, y, { steps: 5 });
        await page.mouse.up();

        await expect
            .poll(() =>
                page.evaluate(() => {
                    const col = document.querySelector('#editor table colgroup col');
                    return col ? parseFloat(col.style.width) || col.getBoundingClientRect().width : null;
                })
            )
            .toBeGreaterThan(widthBefore + 10);
    });

    test('dragging within one table never extends the selection into other tables', async ({ session }) => {
        const page = await startEmptyNote(session, 'Selection same table only');

        await insertDefaultTable(page);
        await page.locator('#editor .ProseMirror > p').last().click();
        await page.keyboard.type('middle');
        await page.keyboard.press('Enter');
        await insertDefaultTable(page);

        // Drag inside the SECOND table only — first table must be untouched.
        const from = await cellLoc(page, 0, 0, 1).boundingBox();
        const to = await cellLoc(page, 1, 1, 1).boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
        await page.mouse.up();

        // Map every selected cell to the INDEX of its table — a Set of DOM
        // nodes would never dedupe (references are always distinct).
        const tableIndexes = await page.evaluate(() => {
            const tables = Array.from(document.querySelectorAll('#editor table'));
            return Array.from(document.querySelectorAll('#editor .selectedCell')).map((cell) =>
                tables.indexOf(cell.closest('table'))
            );
        });
        expect(tableIndexes.length).toBeGreaterThan(0);
        expect(new Set(tableIndexes).size).toBe(1);
    });
});

// ----------------------------------------
// 8. Paste from Excel / spreadsheets (TSV + HTML)
// ----------------------------------------

test.describe('Paste from spreadsheets', () => {
    test('a 2×2 Excel selection pastes as a 2×2 table without a header row', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste 2x2');

        await pasteFromClipboard(session, {
            text: 'Name\tAmount\nRent\t1200',
            html: '<table><tr><td>Name</td><td>Amount</td></tr><tr><td>Rent</td><td>1200</td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['Name', 'Amount'],
            ['Rent', '1200'],
        ]);
        // TSV-built tables have no header row — every cell is a td.
        const tags = await getRowCellTags(page);
        expect(tags[0]).toEqual(['td', 'td']);
    });

    test("Excel's phantom trailing column is dropped (plain text defines the width)", async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste phantom column');

        await pasteFromClipboard(session, {
            text: 'A\tB\n1\t2',
            // Excel often adds one extra empty column to its HTML fragment.
            html: '<table><tr><td>A</td><td>B</td><td></td></tr><tr><td>1</td><td>2</td><td></td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['A', 'B'],
            ['1', '2'],
        ]);
    });

    test('empty cells inside the grid keep their positions', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste empty cells');

        await pasteFromClipboard(session, {
            text: 'A\t\tC\n\t2\t',
            html: '<table><tr><td>A</td><td></td><td>C</td></tr><tr><td></td><td>2</td><td></td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['A', '', 'C'],
            ['', '2', ''],
        ]);
    });

    test('Windows CRLF line endings paste with correct rows', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste CRLF');

        await pasteFromClipboard(session, {
            text: 'A\tB\r\n1\t2',
            html: '<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['A', 'B'],
            ['1', '2'],
        ]);
    });

    test('plain text without tabs or newlines never becomes a table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste plain text');

        await pasteFromClipboard(session, { text: 'just a sentence' });

        await expect(page.locator('#editor table')).toHaveCount(0);
        await expect(page.locator('#editor .ProseMirror')).toContainText('just a sentence');
    });

    test('HTML-special characters survive as literal text (no script execution)', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste escaping');

        await pasteFromClipboard(session, {
            text: '<b>bold?\t1 & 2\n<img src=x>\t"quoted"',
            html: '<table><tr><td>&lt;b&gt;bold?</td><td>1 &amp; 2</td></tr><tr><td>&lt;img src=x&gt;</td><td>"quoted"</td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['<b>bold?', '1 & 2'],
            ['<img src=x>', '"quoted"'],
        ]);
        await expect(page.locator('#editor script')).toHaveCount(0);
        await expect(page.locator('#editor img')).toHaveCount(0);
    });
});

test.describe('Paste from spreadsheets — more edges', () => {
    test('trailing empty rows from the plain text are kept exactly as selected', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste trailing rows');

        // Two data rows plus one selected-but-empty row (a trailing \t\n pair).
        await pasteFromClipboard(session, {
            text: 'A\tB\n1\t2\n\t\n',
            html: '<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr><tr><td></td><td></td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['A', 'B'],
            ['1', '2'],
            ['', ''],
        ]);
    });

    test('a single-column multi-row selection becomes a one-column table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste one column');

        await pasteFromClipboard(session, {
            text: 'Jan\nFeb\nMar',
            html: '<table><tr><td>Jan</td></tr><tr><td>Feb</td></tr><tr><td>Mar</td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([['Jan'], ['Feb'], ['Mar']]);
    });

    test('a large 6×4 grid pastes with every cell in the right place', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste big grid');

        const expected = [];
        const lines = [];
        for (let r = 0; r < 6; r += 1) {
            const row = [];
            for (let c = 0; c < 4; c += 1) {
                row.push(`r${r}c${c}`);
            }
            expected.push(row);
            lines.push(row.join('\t'));
        }

        await pasteFromClipboard(session, {
            text: lines.join('\n'),
            html:
                '<table>' +
                expected.map((row) => `<tr>${row.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') +
                '</table>',
        });

        expect(await getTableMatrix(page)).toEqual(expected);
    });

    test('currency, unicode and long numbers survive exactly', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste unicode numbers');

        await pasteFromClipboard(session, {
            text: 'Item\tAmount\n₹1,250.50\t-45.75\n100%\t—',
            html: '<table><tr><td>Item</td><td>Amount</td></tr><tr><td>₹1,250.50</td><td>-45.75</td></tr><tr><td>100%</td><td>—</td></tr></table>',
        });

        expect(await getTableMatrix(page)).toEqual([
            ['Item', 'Amount'],
            ['₹1,250.50', '-45.75'],
            ['100%', '—'],
        ]);
    });

    test('pasting over a text selection replaces it with the table', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste over selection');

        await page.keyboard.type('REPLACE me');
        await page.keyboard.press('Home');
        await page.keyboard.press('Shift+End'); // select the whole line
        await pasteFromClipboard(session, {
            text: 'X\tY',
            html: '<table><tr><td>X</td><td>Y</td></tr></table>',
        });

        await expect(page.locator('#editor table')).toHaveCount(1);
        const blocks = await getTopLevelBlocks(page);
        expect(blocks.some((block) => block.includes('REPLACE'))).toBe(false);
    });

    test('pasting spreadsheet data while inside a table cell keeps the document valid', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste inside cell');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'target');

        await pasteFromClipboard(session, {
            text: 'P\tQ',
            html: '<table><tr><td>P</td><td>Q</td></tr></table>',
        });

        // Whatever TipTap decides (nested or sibling), the original table
        // content must survive and no error may be thrown.
        const outer = await getTableMatrix(page);
        expect(outer.flat().join(',')).toContain('target');
        expect(await page.locator('#editor table').count()).toBeGreaterThanOrEqual(1);
    });
});

// ----------------------------------------
// 9. Paste HTML tables (web / Word / Sheets)
// ----------------------------------------

test.describe('Paste HTML tables', () => {
    test('an HTML table with no spreadsheet plain text is inserted as-is', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste html table');

        // Only CF_HTML on the clipboard (like "Copy as HTML" from a web page).
        await pasteFromClipboard(session, {
            html: '<table><tr><td>A</td><td>B</td></tr></table>',
        });

        await expect(page.locator('#editor table')).toHaveCount(1);
        const matrix = await getTableMatrix(page);
        expect(matrix.flat().join(',')).toContain('A');
        expect(matrix.flat().join(',')).toContain('B');
    });

    test('Excel-style HTML (mso classes, widths) is cleaned and fitted to the plain-text size', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste excel html');

        const excelHtml = [
            '<table class="MsoTableGrid xl-wb" style="width:468pt;border-collapse:collapse">',
            '<colgroup><col style="width:156pt"><col style="width:156pt"><col style="width:156pt"></colgroup>',
            '<tr style="mso-yfti-irow:0;height:15.0pt"><td class="xl-aa" style="width:156pt">A</td>',
            '<td class="xl-bb" style="width:156pt">B</td><td style="width:156pt"></td></tr>',
            '<tr style="mso-yfti-irow:1"><td class="xl-cc">1</td><td class="xl-dd">2</td><td></td></tr>',
            '</table>',
        ].join('');

        await pasteFromClipboard(session, { text: 'A\tB\n1\t2', html: excelHtml });

        expect(await getTableMatrix(page)).toEqual([
            ['A', 'B'],
            ['1', '2'],
        ]);
        // No Excel/Office junk may survive into the note.
        const junkClasses = await page.evaluate(() =>
            Array.from(document.querySelectorAll('#editor [class]'))
                .map((el) => el.getAttribute('class'))
                .filter((cls) => /mso|xl[/-]|x_/i.test(cls))
        );
        expect(junkClasses).toEqual([]);
    });

    test('scripts and inline handlers in pasted HTML never reach the note', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste hostile html');

        await pasteFromClipboard(session, {
            text: 'safe',
            html: '<table><tr><td onclick="window.__pwned=1">safe<script>window.__pwned=2</script></td></tr></table>',
        });

        await expect(page.locator('#editor table')).toHaveCount(1);
        await expect(page.locator('#editor script')).toHaveCount(0);
        const pwned = await page.evaluate(() => window.__pwned || null);
        expect(pwned).toBeNull();
    });

    test('an empty nested table in pasted HTML stays nested inside its cell', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste nested table');

        await pasteFromClipboard(session, {
            text: 'Outer',
            html: '<table><tr><td>Outer<table><tr><td></td></tr></table></td></tr></table>',
        });

        // Pinned actual sanitizer behaviour: a nested table is only dropped
        // when it scores 0 (no rows at all). An empty-but-present nested
        // table still scores rows*10 + cols > 0, so it survives — nested
        // inside the outer cell, with the outer table intact.
        await expect(page.locator('#editor table')).toHaveCount(2);
        expect(await getTableMatrix(page)).toEqual([['Outer']]);

        const nestedIsInsideOuterCell = await page.evaluate(() => {
            const tables = document.querySelectorAll('#editor table');
            return tables.length === 2 && tables[0].contains(tables[1]);
        });
        expect(nestedIsInsideOuterCell).toBe(true);
    });

    test('pasting two HTML tables keeps only the richer one', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste best table');

        await pasteFromClipboard(session, {
            text: '',
            html:
                '<table><tr><td>Tiny</td></tr></table>' +
                '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>',
        });

        const count = await page.locator('#editor table').count();
        expect(count).toBeLessThanOrEqual(1);
        const text = await page.evaluate(() =>
            document.querySelector('#editor')?.textContent || ''
        );
        expect(text).toContain('A');
        expect(text).toContain('D');
    });

    test('zero-height Excel spacer rows are dropped', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste spacer rows');

        await pasteFromClipboard(session, {
            text: 'Real',
            html: '<table><tr style="height:0pt"><td style="height:0pt"></td></tr><tr><td>Real</td></tr></table>',
        });

        const matrix = await getTableMatrix(page);
        expect(matrix.flat()).toContain('Real');
        expect(matrix.flat().filter((text) => text === '')).toHaveLength(0);
    });

    test('pasting non-table HTML is untouched by the table logic', async ({ session }) => {
        const page = await startEmptyNote(session, 'Paste html no table');

        await pasteFromClipboard(session, {
            text: 'plain words',
            html: '<p>plain words</p>',
        });

        await expect(page.locator('#editor table')).toHaveCount(0);
        await expect(page.locator('#editor .ProseMirror')).toContainText('plain words');
    });
});

// ----------------------------------------
// 10. Persistence & integrity
// ----------------------------------------

test.describe('Table persistence', () => {
    test('Ctrl+S writes the table and its cell content to the note file on disk', async ({ session }) => {
        const page = await startEmptyNote(session, 'Save table to disk');

        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'persisted value');
        await session.saveNow();

        const allNotes = session.readAllNoteText();
        expect(allNotes).toContain('<table');
        expect(allNotes).toContain('persisted value');
    });

    test('a table with content survives an app restart exactly', async ({ session }) => {
        let page = await startEmptyNote(session, 'Restart round trip');

        await insertDefaultTable(page);
        await fillNineCells(page);
        await session.saveNow();

        await session.restart();
        ({ page } = session);

        await expect(page.locator('#note-title-input')).toHaveValue('Restart round trip', {
            timeout: 15_000,
        });
        await expect(page.locator('#editor table tr')).toHaveCount(3);
        expect(await getTableMatrix(page)).toEqual([
            ['A1', 'A2', 'A3'],
            ['B1', 'B2', 'B3'],
            ['C1', 'C2', 'C3'],
        ]);
        // The saved table keeps its header row.
        const tags = await getRowCellTags(page);
        expect(tags[0]).toEqual(['th', 'th', 'th']);
    });

    test('a table between two paragraphs keeps its position after restart', async ({ session }) => {
        let page = await startEmptyNote(session, 'Restart order');

        await page.keyboard.type('Top');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Bottom');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('End');
        await insertDefaultTable(page);
        await session.saveNow();

        await session.restart();
        ({ page } = session);

        await expect(page.locator('#editor table tr')).toHaveCount(3, { timeout: 15_000 });
        const blocks = await getTopLevelBlocks(page);
        expect(blocks[0]).toContain('Top');
        expect(blocks[1]).toContain('<table');
        expect(blocks[2]).toContain('Bottom');
    });

    test('auto-save lands cell edits on disk without pressing Ctrl+S', async ({ session }) => {
        const page = await startEmptyNote(session, 'Auto save table');

        await insertDefaultTable(page);
        await fillCell(page, 0, 0, 'autosaved');

        // 1.5s save debounce then disk write — poll the file.
        await expect
            .poll(() => session.readAllNoteText().includes('autosaved'), { timeout: 15_000 })
            .toBe(true);
    });

    test('right-clicking a table in a trashed note preview never opens the menu', async ({ session }) => {
        const { page } = session;

        await session.createNote('Keeper', 'alive');
        await session.createNote('Trashed table', '');

        // Focus the editor, then insert the table this note will be trashed for.
        await page.locator(EDITABLE).click();
        await insertDefaultTable(page);
        await fillCell(page, 1, 1, 'doomed');
        await session.saveNow();

        // Trash it from the notes list.
        await session.openNotesPanel();
        const row = session.noteRow('Trashed table');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();
        await expect(page.locator('.trash-item')).toHaveCount(1);

        // Open the trash preview — the editor goes read-only.
        await session.openTrashPanel();
        await page.locator('.trash-item').first().click();
        await expect(page.locator('#app')).toHaveClass(/trash-preview/);
        await expect(page.locator('#editor table tr').first()).toBeVisible();

        await cellLoc(page, 1, 1).click({ button: 'right' });

        await expect(page.locator(MENU)).toBeHidden();
    });
});
