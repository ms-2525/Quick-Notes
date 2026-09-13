const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const editorSource = fs.readFileSync(path.join(root, 'src/tiptap-editor.js'), 'utf8');
const editorStyles = fs.readFileSync(path.join(root, 'src/styles/editor.css'), 'utf8');
// Ticket 07: the one thin-scrollbar recipe lives in shell.css (.scroll-thin);
// the Tiptap-generated tableWrapper joins it via grouped selectors there.
const shellStyles = fs.readFileSync(path.join(root, 'src/styles/shell.css'), 'utf8');

test('editor enables editable tables and intercepts table HTML paste', () => {
    assert.match(editorSource, /import \{ TableKit \} from '@tiptap\/extension-table';/);
    assert.match(editorSource, /TableKit\.configure\(\{[\s\S]*resizable: true/);
    assert.match(editorSource, /cellMinWidth: tableCellMinWidth/);
    assert.match(editorSource, /getData\('text\/html'\)/);
    assert.match(editorSource, /<table\\b\/i/);
    assert.match(editorSource, /sanitizePastedTableHtml/);
    assert.match(editorSource, /excel-table-html\.js/);
    assert.match(editorSource, /spreadsheet-paste\.js/);
    assert.match(editorSource, /buildTableHtmlFromPlainText/);
    assert.match(editorSource, /looksLikeSpreadsheetPlainText/);
    assert.match(editorSource, /markdown-shortcuts\.js/);
    assert.match(editorSource, /matchMarkdownSpaceShortcut/);
    assert.match(editorSource, /tryInsertTableHtml/);
    assert.match(editorSource, /insertContent\(html\)\.run\(\)/);
    assert.match(editorSource, /stopPropagation/);
    assert.match(editorSource, /handleTableMouseDown/);
    assert.match(editorSource, /handleTableTripleClick/);
    assert.match(editorSource, /TextSelection\.between/);
});

test('table geometry comes from CONSTANTS via create() options, not hardcoded copies', () => {
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

    // Single source: constants.js → create() options (the editor bundle
    // cannot import constants.js — it is a window-global script).
    assert.match(appSource, /tableCellMinWidth: CONSTANTS\.TABLE_CELL_MIN_WIDTH/);
    assert.match(appSource, /tableDefaultRows: CONSTANTS\.TABLE_DEFAULT_ROWS/);
    assert.match(appSource, /tableDefaultCols: CONSTANTS\.TABLE_DEFAULT_COLS/);
    // The insert-table button uses the same CONSTANTS (no local 3×3 copy).
    assert.match(appSource, /rows: CONSTANTS\.TABLE_DEFAULT_ROWS/);
    assert.match(appSource, /cols: CONSTANTS\.TABLE_DEFAULT_COLS/);

    // Ticket 12: the long Excel sanitize implementation must not creep back
    // into the adapter — it lives (and is unit-tested) in excel-table-html.js.
    for (const name of [
        'sanitizePastedTableHtml',
        'fitTableToPlainDimensions',
        'simplifyExcelCell',
        'pickBestTables',
        'removeExcelMedia',
        'cellLooksEmpty',
        'rowHasZeroHeight',
    ]) {
        assert.doesNotMatch(editorSource, new RegExp(`function ${name}\\b`));
    }
    assert.doesNotMatch(editorSource, /cellMinWidth: 60/);
    assert.match(editorSource, /cellMinWidth: tableCellMinWidth/);
});

test('table mouse handling preserves double-click word and triple-click paragraph selection', () => {
    // Custom drag-select only on single click; multi-click falls through.
    assert.match(editorSource, /event\.detail !== 1/);
    // Triple-click selects the textblock (paragraph), not the entire cell.
    assert.match(editorSource, /isTextblock/);
    assert.match(
        editorSource,
        /handleTableTripleClick[\s\S]*\$position\.start\(depth\)[\s\S]*\$position\.end\(depth\)/,
    );
});

test('table styling keeps pasted tables readable without importing spreadsheet styling', () => {
    assert.match(editorStyles, /\.editor \.tableWrapper/);
    assert.match(editorStyles, /\.editor table/);
    assert.match(editorStyles, /\.editor th,[\s\S]*\.editor td/);
    assert.match(editorStyles, /table-layout: fixed/);
    assert.match(editorStyles, /overflow-wrap: anywhere/);
    assert.match(editorStyles, /\.editor \.tableWrapper[\s\S]*user-select: text/);
    assert.match(editorStyles, /\.editor th,[\s\S]*user-select: text/);
    // WHAT scrolls stays fenced here (editor.css); the thumb STYLING comes
    // from the shared .scroll-thin recipe in shell.css.
    assert.match(editorStyles, /\.editor \.tableWrapper[\s\S]*overflow-x: auto/);
    assert.match(shellStyles, /\.editor \.tableWrapper::-webkit-scrollbar/);
    assert.match(shellStyles, /\.scroll-thin::-webkit-scrollbar/);
    assert.match(editorStyles, /\.editor \.ProseMirror\.resize-cursor[\s\S]*cursor: col-resize/);
    assert.match(editorStyles, /\.editor \.column-resize-handle/);
    assert.match(editorStyles, /position: relative/);
});

test('table mouse handling yields to column resize gestures', () => {
    assert.match(editorSource, /function isTableColumnResizeGesture/);
    assert.match(editorSource, /resize-cursor/);
    assert.match(editorSource, /TABLE_COLUMN_RESIZE_HANDLE_WIDTH/);
    assert.match(editorSource, /isTableColumnResizeGesture\(view, event\)/);
});

test('table drag selection uses CellSelection across cells (empty cells too)', () => {
    assert.match(editorSource, /import \{ CellSelection, cellAround \} from '@tiptap\/pm\/tables'/);
    assert.match(editorSource, /function setTableSelection/);
    assert.match(editorSource, /new CellSelection\(/);
});

test('editor exposes table structure commands used by the context menu', () => {
    assert.match(editorSource, /const TABLE_COMMANDS = new Set\(\[/);
    for (const command of [
        'addRowBefore',
        'addRowAfter',
        'deleteRow',
        'addColumnBefore',
        'addColumnAfter',
        'deleteColumn',
        'deleteTable',
    ]) {
        assert.match(editorSource, new RegExp(`'${command}'`));
    }
    assert.match(editorSource, /runTableCommand\(command\)/);
    assert.match(editorSource, /selectTableCellAtPoint\(left, top\)/);
});

test('editor does not use custom pipe-marker table insertion', () => {
    // TipTap has no default typing shortcut for insertTable; keep paste + TableKit commands only.
    assert.doesNotMatch(editorSource, /insertTableFromPipeMarker/);
    assert.doesNotMatch(editorSource, /handleEnterShortcut/);
    assert.doesNotMatch(editorSource, /\^\(\\\|\{2,8\}\)/);
    assert.match(editorSource, /TableKit\.configure/);
    assert.match(editorSource, /tryInsertTableHtml/);
});

test('editor exposes TipTap default insertTable for the toolbar button', () => {
    assert.match(editorSource, /insertTable\(options = \{\}\)/);
    assert.match(editorSource, /insertTable\(\{\s*rows,\s*cols,\s*withHeaderRow\s*\}\)/);
    // Defaults arrive via create() options (CONSTANTS in app.js); Tiptap's
    // own 3×3 default applies when they are absent.
    assert.match(editorSource, /rows \?\? defaultTableRows/);
    assert.match(editorSource, /cols \?\? defaultTableCols/);
    assert.match(editorSource, /withHeaderRow !== false/);
});

test('a table paste that fails every insert path falls back to the default paste', () => {
    const pasteBody = editorSource.slice(
        editorSource.indexOf('function insertTablePasteContent'),
        editorSource.indexOf('function getTableCellContext')
    );

    // The three strategies keep their order: TSV grid → sanitized HTML → raw.
    assert.match(
        pasteBody,
        /looksLikeSpreadsheetPlainText[\s\S]*?buildTableHtmlFromPlainText[\s\S]*?sanitizePastedTableHtml[\s\S]*?return tryInsertTableHtml\(editor, html\)/
    );

    // The event is only claimed AFTER a strategy inserted something; when
    // every strategy fails the click-free fallback is ProseMirror's own
    // paste handling (return false, no preventDefault).
    assert.match(
        pasteBody,
        /if \(!insertTablePasteContent\(editor, html, plain\)\) \{[\s\S]*?return false;[\s\S]*?\}[\s\S]*?event\.preventDefault\(\);[\s\S]*?event\.stopPropagation\(\);[\s\S]*?return true;/
    );
});
