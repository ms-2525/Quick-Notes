/**
 * Excel HTML paste sanitizer — the tested sibling of spreadsheet-paste.js.
 *
 * Excel paste strategy (owned here as pure/DOMParser logic):
 * - text/plain (TSV) is the real selection (rows/cols, including intentional
 *   blanks). spreadsheet-paste.js rebuilds the table from it; this module only
 *   sanitizes the text/html copy when TSV is unavailable or fails.
 * - Excel's text/html often adds a phantom trailing column, spacer rows,
 *   junk images (v:imagedata), inline on* handlers and mso styles.
 * - The Tiptap adapter (tiptap-editor.js) orchestrates the paste order:
 *   TSV grid first → sanitized HTML second → raw HTML last resort. Keep that
 *   order; do not reimplement any of it back inside the adapter.
 *
 * Everything here is plain DOM/DOMParser work — no Tiptap imports — so the
 * pure decisions are unit-testable with small duck-typed fakes (the repo has
 * no jsdom; DOMParser-heavy paths are covered by e2e instead).
 */

const { normalizeClipboardText, parseSpreadsheetPlainText } = require('./spreadsheet-paste.js');

// Node type constants — MUST match the DOM `Node` interface
// (ELEMENT_NODE = 1, TEXT_NODE = 3). Declared locally so the pure helpers
// never depend on the browser-only `Node` global.
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

const EXCEL_NOISE_MEDIA_SELECTOR = 'img, image, picture, object, embed, canvas, svg, v\\:shape, v\\:group, v\\:rect, v\\:imagedata';

function cellLooksEmpty(cell) {
    const clone = cell.cloneNode(true);
    if (clone.querySelectorAll) {
        clone.querySelectorAll(EXCEL_NOISE_MEDIA_SELECTOR).forEach((node) => node.remove());
    }
    return normalizeClipboardText(clone.textContent).length === 0;
}

function rowLooksEmpty(row) {
    const cells = getDirectRowCells(row);
    if (cells.length === 0) return true;
    return cells.every(cellLooksEmpty);
}

function getDirectRowCells(row) {
    return Array.from(row.children).filter((el) => /^(TD|TH)$/i.test(el.tagName));
}

function getTableRows(table) {
    // Prefer section-scoped rows; fall back to all tr.
    const sectionRows = table.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr');
    if (sectionRows.length > 0) return Array.from(sectionRows);
    return Array.from(table.querySelectorAll('tr'));
}

function rowHasZeroHeight(row) {
    const heightAttr = (row.getAttribute('height') || '').trim().toLowerCase();
    if (heightAttr === '0' || heightAttr === '0pt' || heightAttr === '0px') return true;

    const style = (row.getAttribute('style') || '').toLowerCase();
    if (/display\s*:\s*none/.test(style)) return true;
    if (/visibility\s*:\s*hidden/.test(style)) return true;
    if (/height\s*:\s*0(\.\d+)?(pt|px|%)?/.test(style)) return true;
    if (/mso-height-source\s*:\s*userset/.test(style) && /height\s*:\s*0/.test(style)) return true;

    return false;
}

function removeExcelMedia(root) {
    root.querySelectorAll(EXCEL_NOISE_MEDIA_SELECTOR).forEach((node) => node.remove());
    root.querySelectorAll('a').forEach((anchor) => {
        if (cellLooksEmpty(anchor) && !anchor.querySelector('table')) anchor.remove();
    });
}

function simplifyExcelCell(cell) {
    removeExcelMedia(cell);

    cell.querySelectorAll('p, span, font, div').forEach((node) => {
        if (cellLooksEmpty(node) && node !== cell && !node.querySelector('table')) {
            node.remove();
        }
    });

    const meaningful = Array.from(cell.childNodes).filter((node) => {
        if (node.nodeType === TEXT_NODE) return normalizeClipboardText(node.textContent).length > 0;
        if (node.nodeType === ELEMENT_NODE) {
            const el = /** @type {Element} */ (node);
            if (el.tagName === 'BR') return false;
            return !cellLooksEmpty(el) || Boolean(el.querySelector('table'));
        }
        return false;
    });

    if (meaningful.length === 1 && meaningful[0].nodeType === ELEMENT_NODE) {
        const only = /** @type {Element} */ (meaningful[0]);
        if (/^(P|DIV|SPAN|FONT)$/i.test(only.tagName)) {
            cell.innerHTML = only.innerHTML;
        }
    }

    if (cellLooksEmpty(cell) && !cell.querySelector('table')) {
        // Keep a paragraph so TipTap's block+ cell schema stays valid.
        cell.innerHTML = '<p></p>';
    }
}

function countLeadingEmptyRows(rows) {
    let count = 0;
    for (const row of rows) {
        if (!rowLooksEmpty(row)) break;
        count += 1;
    }
    return count;
}

function countTrailingEmptyRows(rows) {
    let count = 0;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
        if (!rowLooksEmpty(rows[i])) break;
        count += 1;
    }
    return count;
}

function countLeadingEmptyPlainRows(matrix) {
    let count = 0;
    for (const row of matrix) {
        if (row.some((cell) => normalizeClipboardText(cell).length > 0)) break;
        count += 1;
    }
    return count;
}

function countTrailingEmptyPlainRows(matrix) {
    let count = 0;
    for (let i = matrix.length - 1; i >= 0; i -= 1) {
        if (matrix[i].some((cell) => normalizeClipboardText(cell).length > 0)) break;
        count += 1;
    }
    return count;
}

/**
 * Align HTML table geometry to text/plain dimensions (keeps intentional blanks,
 * drops Excel phantom trailing columns / extra spacer rows).
 *
 * Row removals are tracked on the local `rows` array (remove + shift/pop)
 * instead of re-querying the DOM after every removal — the same elements are
 * removed under the same conditions, without requiring a live document.
 */
function fitTableToPlainDimensions(table, plainDims) {
    if (!plainDims) return;

    // Trim extra columns from the right (Excel's common phantom column).
    getTableRows(table).forEach((row) => {
        const cells = getDirectRowCells(row);
        while (cells.length > plainDims.cols) {
            const last = cells.pop();
            last?.remove();
        }
    });

    // Drop zero-height spacer rows first (never intentional selection content).
    getTableRows(table).forEach((row) => {
        if (rowHasZeroHeight(row)) row.remove();
    });

    let rows = getTableRows(table);
    if (rows.length <= plainDims.rows) return;

    const plainLeading = countLeadingEmptyPlainRows(plainDims.matrix);
    const plainTrailing = countTrailingEmptyPlainRows(plainDims.matrix);

    // Remove excess leading empty rows beyond what plain text says.
    let htmlLeading = countLeadingEmptyRows(rows);
    while (rows.length > plainDims.rows && htmlLeading > plainLeading) {
        rows[0].remove();
        rows.shift();
        htmlLeading = countLeadingEmptyRows(rows);
    }

    // Remove excess trailing empty rows beyond what plain text says.
    let htmlTrailing = countTrailingEmptyRows(rows);
    while (rows.length > plainDims.rows && htmlTrailing > plainTrailing) {
        rows[rows.length - 1].remove();
        rows.pop();
        htmlTrailing = countTrailingEmptyRows(rows);
    }

    // Still too many (non-empty extras): drop from the bottom.
    while (rows.length > plainDims.rows) {
        const last = rows.pop();
        last.remove();
    }

    // Drop colgroup cols beyond target width.
    table.querySelectorAll('colgroup col, :scope > col').forEach((col, index) => {
        if (index >= plainDims.cols) col.remove();
    });
}

function scoreTable(table) {
    const rows = getTableRows(table);
    const cells = Array.from(table.querySelectorAll('td, th'));
    const dataCells = cells.filter((cell) => !cellLooksEmpty(cell)).length;
    const cols = rows[0] ? getDirectRowCells(rows[0]).length : 0;
    return dataCells * 100 + rows.length * 10 + cols;
}

function pickBestTables(tables) {
    if (tables.length <= 1) return tables;

    const scored = tables
        .map((table) => ({ table, score: scoreTable(table) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);

    if (scored.length === 0) return tables.slice(0, 1);
    return [scored[0].table];
}

/**
 * Attribute cleanup for one element: strip inline handlers (on*), Excel/mso
 * class noise, and reduce inline styles to a plain width when present.
 */
function sanitizeElementAttributes(el) {
    [...el.attributes].forEach((attr) => {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) el.removeAttribute(attr.name);
        if (name === 'class' && /mso|xl|x_|msopaste/i.test(attr.value)) {
            el.removeAttribute(attr.name);
        }
        if (name === 'style') {
            const widthMatch = attr.value.match(/(?:^|;)\s*width\s*:\s*([^;]+)/i);
            if (widthMatch && !/mso-/i.test(widthMatch[1])) {
                el.setAttribute('style', `width:${widthMatch[1].trim()}`);
            } else if (/mso-/i.test(attr.value) || /border|padding|background|height/i.test(attr.value)) {
                if (widthMatch) el.setAttribute('style', `width:${widthMatch[1].trim()}`);
                else el.removeAttribute('style');
            }
        }
    });
}

function sanitizePastedTableHtml(html, plainText = '') {
    if (typeof DOMParser === 'undefined') return html;

    const plainDims = parseSpreadsheetPlainText(plainText);

    try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        removeExcelMedia(doc.body || doc.documentElement);

        let tables = Array.from(doc.querySelectorAll('table'));
        if (tables.length === 0) return html;

        tables = pickBestTables(tables);

        tables.forEach((table) => {
            removeExcelMedia(table);
            table.querySelectorAll('table').forEach((nested) => {
                if (nested === table) return;
                if (scoreTable(nested) === 0) nested.remove();
            });

            table.querySelectorAll('th, td').forEach(simplifyExcelCell);

            // Fit to the real Excel selection when plain text is available.
            // Do NOT strip intentional blank rows/columns that plain text includes.
            if (plainDims) {
                fitTableToPlainDimensions(table, plainDims);
            } else {
                // Non-spreadsheet HTML tables: only drop zero-height noise rows.
                getTableRows(table).forEach((row) => {
                    if (rowHasZeroHeight(row)) row.remove();
                });
            }

            table.querySelectorAll('*').forEach(sanitizeElementAttributes);
        });

        const usable = tables.filter((table) => getTableRows(table).length > 0);
        if (usable.length === 0) return '';

        return usable.map((table) => table.outerHTML).join('');
    } catch (error) {
        console.warn('Unable to sanitize pasted table HTML:', error);
        return html;
    }
}

module.exports = {
    ELEMENT_NODE,
    TEXT_NODE,
    EXCEL_NOISE_MEDIA_SELECTOR,
    cellLooksEmpty,
    countLeadingEmptyPlainRows,
    countLeadingEmptyRows,
    countTrailingEmptyPlainRows,
    countTrailingEmptyRows,
    fitTableToPlainDimensions,
    getDirectRowCells,
    getTableRows,
    pickBestTables,
    removeExcelMedia,
    rowHasZeroHeight,
    rowLooksEmpty,
    sanitizeElementAttributes,
    sanitizePastedTableHtml,
    scoreTable,
    simplifyExcelCell,
};
