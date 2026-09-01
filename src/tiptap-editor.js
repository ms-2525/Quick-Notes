import { Editor, Extension, InputRule } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { CellSelection, cellAround } from '@tiptap/pm/tables';
import StarterKit from '@tiptap/starter-kit';
import HorizontalRule from '@tiptap/extension-horizontal-rule';
import Underline from '@tiptap/extension-underline';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Typography from '@tiptap/extension-typography';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { matchMarkdownSpaceShortcut } from './editor/markdown-shortcuts.js';
import {
    buildTableHtmlFromPlainText,
    looksLikeSpreadsheetPlainText,
    normalizeClipboardText,
    parseSpreadsheetPlainText,
} from './editor/spreadsheet-paste.js';
import {
    typewriterScrollDelta,
    typewriterTailPadding,
} from './editor/typewriter-scroll.js';

/**
 * Single source of truth for turning a typed markdown prefix into a block.
 *
 * The app converts markdown prefixes in two places: the Space keydown
 * handler (which fires first and stops the space from being inserted) and
 * TipTap input rules (a safety net for typing paths keydown never sees).
 * Both paths MUST behave identically; this helper exists so the two paths
 * can never drift apart.
 *
 * `chain` is a TipTap chainable to build the conversion onto; `shortcut`
 * is `{ id, match }` from matchMarkdownSpaceShortcut or the equivalent
 * input-rule match. Returns the chainable to `.run()`, or null for an
 * unknown shortcut id.
 */
function applyMarkdownShortcutConversion(chain, shortcut) {
    switch (shortcut.id) {
        case 'bulletList':
            return chain.toggleBulletList();
        case 'orderedList': {
            const start = Number.parseInt(shortcut.match[1], 10) || 1;
            return chain
                .toggleOrderedList()
                .updateAttributes('orderedList', { start });
        }
        case 'taskList': {
            const checked = (shortcut.match[1] || '').toLowerCase() === 'x';
            return chain
                .toggleTaskList()
                .updateAttributes('taskItem', { checked });
        }
        case 'horizontalRule':
            return chain.setHorizontalRule();
        case 'heading':
            return chain.setHeading({ level: shortcut.match[1].length });
        default:
            return null;
    }
}

const QuickNotesInputRules = Extension.create({
    name: 'quickNotesInputRules',

    addInputRules() {
        return [
            new InputRule({
                find: /^[-*]\s$/,
                handler: ({ range, chain }) => {
                    applyMarkdownShortcutConversion(
                        chain().deleteRange(range),
                        { id: 'bulletList' }
                    ).run();
                },
            }),
            new InputRule({
                find: /^(\d+)\.\s$/,
                handler: ({ range, match, chain }) => {
                    applyMarkdownShortcutConversion(
                        chain().deleteRange(range),
                        { id: 'orderedList', match }
                    ).run();
                },
            }),
            new InputRule({
                find: /^\[( |x|X)?\]\s$/,
                handler: ({ range, match, chain }) => {
                    applyMarkdownShortcutConversion(
                        chain().deleteRange(range),
                        { id: 'taskList', match }
                    ).run();
                },
            }),
            new InputRule({
                find: /^(?:---|—-)\s$/,
                handler: ({ state, range, chain }) => {
                    // Inside list items the dashes stay literal text — a
                    // divider inside a bullet renders as a stray line under
                    // a bullet dot. A plain no-op is safe here (nothing else
                    // converts it: QuickNotesHorizontalRule has no input
                    // rules — see its comment).
                    if (isInsideListItem(state.selection.$from)) {
                        return;
                    }
                    applyMarkdownShortcutConversion(
                        chain().deleteRange(range),
                        { id: 'horizontalRule' }
                    ).run();
                },
            }),
            new InputRule({
                find: /^(#{1,4})\s$/,
                handler: ({ range, match, chain }) => {
                    applyMarkdownShortcutConversion(
                        chain().deleteRange(range),
                        { id: 'heading', match }
                    ).run();
                },
            }),
        ];
    },
});

/**
 * The divider node WITHOUT StarterKit's automatic input rules.
 *
 * StarterKit's horizontal-rule extension ships a space-less input rule
 * (`---` OR `—-`) that fired on the third dash of `---` — BEFORE the user
 * pressed Space. Two visible bugs came from that:
 * 1. the divider appeared one keystroke early, and
 * 2. the Space that followed could not be converted any more (the dashes
 *    were already gone), so it landed as a stray leading space on the line
 *    below every divider (`<p> Beta</p>`).
 *
 * Dividers are created ONLY through the shared markdown conversion (space
 * shortcut + the fallback input rule above), which always goes through
 * Tiptap's `setHorizontalRule` command — keeping the typeable paragraph
 * below the rule and single-step undo. Keep parse/serialize behavior by
 * extending the original extension; only the auto-conversion is removed.
 */
const QuickNotesHorizontalRule = HorizontalRule.extend({
    addInputRules() {
        return [];
    },
});

/**
 * One-press deletion of an adjacent divider.
 *
 * ProseMirror's default Backspace cannot JOIN across an atom block like a
 * divider, so it silently SELECTS the rule first and only a second press
 * removes it — and with no visible selection the first press feels like a
 * dead key (the next keystroke then overwrites the rule). Normal editors
 * (Notion, Obsidian) delete the rule in one press; this extension matches
 * that:
 * - Backspace at the very start of a text block whose previous sibling is
 *   a divider removes the rule.
 * - Delete at the very end of a text block whose next sibling is a divider
 *   removes the rule (not relying on Chromium's native forward-delete,
 *   which happens to work but is not guaranteed everywhere).
 * Every other case returns false and falls through to the default keymap.
 */
const AdjacentDividerDeletion = Extension.create({
    name: 'adjacentDividerDeletion',

    addKeyboardShortcuts() {
        const deleteAdjacentRule = (side, editor) => {
            const { state } = editor;
            const { selection } = state;
            if (!selection.empty) return false;

            const ruleType = state.schema.nodes.horizontalRule;
            if (!ruleType) return false;

            const { $from } = selection;
            if (!$from.parent.isTextblock) return false;
            if (side === 'before' && $from.parentOffset !== 0) return false;
            if (side === 'after' && $from.parentOffset !== $from.parent.content.size) return false;

            const boundary = side === 'before'
                ? $from.before($from.depth)
                : $from.after($from.depth);
            const neighbour = side === 'before'
                ? state.doc.resolve(boundary).nodeBefore
                : state.doc.resolve(boundary).nodeAfter;
            if (!neighbour || neighbour.type !== ruleType) return false;

            const from = side === 'before' ? boundary - neighbour.nodeSize : boundary;
            return editor.chain().focus().deleteRange({ from, to: from + neighbour.nodeSize }).run();
        };

        return {
            Backspace: ({ editor }) => deleteAdjacentRule('before', editor),
            Delete: ({ editor }) => deleteAdjacentRule('after', editor),
        };
    },
});

/**
 * True when the resolved position sits inside a bullet/ordered list item or
 * a task item. Used to keep `---` from becoming a divider inside lists.
 */
function isInsideListItem($position) {
    for (let depth = $position.depth - 1; depth >= 1; depth -= 1) {
        const name = $position.node(depth).type.name;
        if (name === 'listItem' || name === 'taskItem') {
            return true;
        }
    }
    return false;
}

function normalizeEmptyHtml(html) {
    const normalized = (html || '').replace(/\s+/g, '').toLowerCase();
    if (
        normalized === '' ||
        normalized === '<p></p>' ||
        normalized === '<p><br></p>' ||
        normalized === '<div><br></div>' ||
        normalized === '<br>' ||
        normalized === '<br/>'
    ) {
        return '';
    }

    return html;
}

// Module-level so the editor wrapper can clear fold state when the app
// swaps note content (setContent / clear). Without this, a heading folded
// in one note stays "collapsed" at the same document position in the next
// note — silently hiding the new note's content as it is typed.
const collapsibleHeadingsKey = new PluginKey('quicknotesCollapsibleHeadings');

function resetCollapsibleHeadingState(editorInstance) {
    editorInstance.view.dispatch(
        editorInstance.state.tr.setMeta(collapsibleHeadingsKey, { clear: true }),
    );
}

const CollapsibleHeadings = Extension.create({
    name: 'collapsibleHeadings',

    addProseMirrorPlugins() {
        const key = collapsibleHeadingsKey;

        return [
            new Plugin({
                key,
                state: {
                    init: () => new Set(),
                    apply(transaction, previous) {
                        // Whole-document replacement (note switch / clear):
                        // fold positions belonged to the previous note.
                        const clearSignal = transaction.getMeta(key);
                        if (clearSignal && clearSignal.clear) {
                            return new Set();
                        }

                        const mapped = new Set();
                        previous.forEach((pos) => {
                            const next = transaction.mapping.mapResult(pos);
                            if (!next.deleted) mapped.add(next.pos);
                        });

                        const togglePos = transaction.getMeta(key);
                        if (typeof togglePos === 'number') {
                            if (mapped.has(togglePos)) {
                                mapped.delete(togglePos);
                            } else {
                                mapped.add(togglePos);
                            }
                        }

                        return mapped;
                    },
                },
                props: {
                    handleClick(view, pos, event) {
                        const target = event.target instanceof HTMLElement ? event.target : null;
                        let heading = target?.closest('h1, h2, h3, h4, h5, h6') || null;

                        if (!heading) {
                            heading = Array.from(view.dom.querySelectorAll('h1, h2, h3, h4, h5, h6'))
                                .find((candidate) => {
                                    const rect = candidate.getBoundingClientRect();
                                    return event.clientY >= rect.top &&
                                        event.clientY <= rect.bottom &&
                                        event.clientX >= rect.left - 20 &&
                                        event.clientX < rect.left;
                                }) || null;
                        }

                        if (!heading || !view.dom.contains(heading)) return false;

                        const rect = heading.getBoundingClientRect();
                        if (event.clientX < rect.left - 20 || event.clientX >= rect.left) return false;

                        const rawPos = view.posAtDOM(heading, 0);
                        const resolved = view.state.doc.resolve(Math.max(0, rawPos));
                        let headingPos = rawPos;
                        for (let depth = resolved.depth; depth > 0; depth -= 1) {
                            if (resolved.node(depth).type.name === 'heading') {
                                headingPos = resolved.before(depth);
                                break;
                            }
                        }

                        view.dispatch(view.state.tr.setMeta(key, headingPos));
                        return true;
                    },
                    decorations(state) {
                        const collapsed = key.getState(state);
                        if (!collapsed?.size) return DecorationSet.empty;

                        const decorations = [];
                        const doc = state.doc;
                        const topLevel = [];
                        let offset = 0;

                        doc.forEach((node) => {
                            topLevel.push({ node, pos: offset });
                            offset += node.nodeSize;
                        });

                        topLevel.forEach(({ node, pos }, index) => {
                            if (!collapsed.has(pos) || node.type.name !== 'heading') return;

                            decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'collapsed' }));

                            const level = node.attrs.level;
                            for (let i = index + 1; i < topLevel.length; i += 1) {
                                const next = topLevel[i];
                                const isStopHeading = next.node.type.name === 'heading' && next.node.attrs.level <= level;
                                if (isStopHeading || next.node.type.name === 'horizontalRule') break;

                                decorations.push(Decoration.node(
                                    next.pos,
                                    next.pos + next.node.nodeSize,
                                    { class: 'heading-hidden' },
                                ));
                            }
                        });

                        return DecorationSet.create(doc, decorations);
                    },
                },
            }),
        ];
    },
});

function handleSpaceShortcut(editor, view, event) {
    if (event.key !== ' ' || !editor || !editor.isEditable) return false;

    const { state } = view;
    const { selection } = state;
    if (!selection.empty) return false;

    const { $from } = selection;
    if (!$from.parent.isTextblock) return false;

    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
    const shortcut = matchMarkdownSpaceShortcut(textBefore);
    if (!shortcut) return false;

    // A divider inside a list item renders as a stray line under a bullet
    // dot — not what anyone means. Inside lists the dashes stay literal
    // text (the input-rule path guards this the same way).
    if (shortcut.id === 'horizontalRule' && isInsideListItem($from)) {
        return false;
    }

    const from = $from.pos - textBefore.length;
    const to = $from.pos;
    const baseChain = () => editor.chain().focus().deleteRange({ from, to });

    // Shared with the input rules so both conversion paths behave
    // identically (including the stray-paragraph cleanup after lists).
    const conversion = applyMarkdownShortcutConversion(baseChain(), shortcut);
    if (!conversion) return false;

    event.preventDefault();
    conversion.run();
    return true;
}

/**
 * Excel paste strategy:
 * - text/plain (TSV) is the real selection (rows/cols, including intentional blanks).
 * - text/html often adds a phantom trailing column, spacer rows, images, etc.
 * Prefer rebuilding the table from TSV when it looks like a spreadsheet grid.
 */
const EXCEL_NOISE_MEDIA_SELECTOR = 'img, image, picture, object, embed, canvas, svg, v\\:shape, v\\:group, v\\:rect, v\\:imagedata';

function tryInsertTableHtml(editor, html) {
    if (!html) return false;
    try {
        return editor.chain().focus().insertContent(html).run();
    } catch (error) {
        console.warn('Table insert failed:', error);
        return false;
    }
}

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
        if (node.nodeType === Node.TEXT_NODE) return normalizeClipboardText(node.textContent).length > 0;
        if (node.nodeType === Node.ELEMENT_NODE) {
            const el = /** @type {Element} */ (node);
            if (el.tagName === 'BR') return false;
            return !cellLooksEmpty(el) || Boolean(el.querySelector('table'));
        }
        return false;
    });

    if (meaningful.length === 1 && meaningful[0].nodeType === Node.ELEMENT_NODE) {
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
        rows = getTableRows(table);
        htmlLeading = countLeadingEmptyRows(rows);
    }

    // Remove excess trailing empty rows beyond what plain text says.
    let htmlTrailing = countTrailingEmptyRows(rows);
    while (rows.length > plainDims.rows && htmlTrailing > plainTrailing) {
        rows[rows.length - 1].remove();
        rows = getTableRows(table);
        htmlTrailing = countTrailingEmptyRows(rows);
    }

    // Still too many (non-empty extras): drop from the bottom.
    while (rows.length > plainDims.rows) {
        rows[rows.length - 1].remove();
        rows = getTableRows(table);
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

            table.querySelectorAll('*').forEach((el) => {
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
            });
        });

        const usable = tables.filter((table) => getTableRows(table).length > 0);
        if (usable.length === 0) return '';

        return usable.map((table) => table.outerHTML).join('');
    } catch (error) {
        console.warn('Unable to sanitize pasted table HTML:', error);
        return html;
    }
}

function handleTablePaste(editor, event) {
    const html = event.clipboardData?.getData('text/html') || '';
    if (!/<table\b/i.test(html)) return false;

    event.preventDefault();
    event.stopPropagation();

    const plain = event.clipboardData?.getData('text/plain') || '';

    // 1) Prefer TSV → exact Excel selection size (needs <p> wrappers for TipTap schema).
    if (looksLikeSpreadsheetPlainText(plain)) {
        const fromPlain = buildTableHtmlFromPlainText(plain);
        if (fromPlain && tryInsertTableHtml(editor, fromPlain)) {
            return true;
        }
    }

    // 2) Sanitized HTML fitted to plain-text dimensions when available.
    const cleaned = sanitizePastedTableHtml(html, plain);
    if (cleaned && tryInsertTableHtml(editor, cleaned)) {
        return true;
    }

    // 3) Last resort: original HTML (better than swallowing the paste).
    if (tryInsertTableHtml(editor, html)) {
        return true;
    }

    return true;
}

function getTableCellContext(view, target) {
    const element = target instanceof Element ? target.closest('td, th') : null;
    if (!element || !view.dom.contains(element)) return null;

    const position = view.posAtDOM(element, 0);
    const $position = view.state.doc.resolve(position);
    for (let depth = $position.depth; depth > 0; depth -= 1) {
        const node = $position.node(depth);
        if (node.type.spec.tableRole === 'cell' || node.type.spec.tableRole === 'header_cell') {
            return {
                depth,
                element,
                $position,
                tableDepth: findTableDepth($position, depth),
            };
        }
    }

    return null;
}

function findTableDepth($position, cellDepth) {
    for (let depth = cellDepth - 1; depth > 0; depth -= 1) {
        if ($position.node(depth).type.spec.tableRole === 'table') return depth;
    }
    return -1;
}

function getTableCellAtPosition(view, position) {
    const $position = view.state.doc.resolve(position);
    for (let depth = $position.depth; depth > 0; depth -= 1) {
        const node = $position.node(depth);
        if (node.type.spec.tableRole === 'cell' || node.type.spec.tableRole === 'header_cell') {
            return {
                depth,
                $position,
                tableDepth: findTableDepth($position, depth),
            };
        }
    }
    return null;
}

function isSameTable(view, firstPosition, secondPosition) {
    const first = getTableCellAtPosition(view, firstPosition);
    const second = getTableCellAtPosition(view, secondPosition);
    return Boolean(first && second && first.tableDepth === second.tableDepth &&
        first.$position.before(first.tableDepth) === second.$position.before(second.tableDepth));
}

function setTableTextSelection(view, anchor, head) {
    const doc = view.state.doc;
    try {
        const selection = TextSelection.between(
            doc.resolve(anchor),
            doc.resolve(head),
            head >= anchor ? 1 : -1,
        );
        view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
        return true;
    } catch (error) {
        console.warn('Unable to set table text selection:', error);
        return false;
    }
}

/**
 * Prefer CellSelection across cells (works for empty cells).
 * Use TextSelection only inside a single cell that has text to select.
 */
function setTableSelection(view, anchor, head) {
    try {
        const $anchorCell = cellAround(view.state.doc.resolve(anchor));
        const $headCell = cellAround(view.state.doc.resolve(head));
        if (!$anchorCell || !$headCell) {
            return setTableTextSelection(view, anchor, head);
        }

        if ($anchorCell.pos !== $headCell.pos) {
            const selection = new CellSelection($anchorCell, $headCell);
            view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
            return true;
        }

        return setTableTextSelection(view, anchor, head);
    } catch (error) {
        console.warn('Unable to set table selection:', error);
        return setTableTextSelection(view, anchor, head);
    }
}

function getTableSelectionAnchor(view, event, point) {
    const current = view.state.selection;
    if (!(event.shiftKey)) return point;

    if (current instanceof CellSelection) {
        const cellPos = current.$anchorCell.pos;
        if (getTableCellAtPosition(view, cellPos) && isSameTable(view, cellPos, point)) {
            return cellPos;
        }
    }

    if (current instanceof TextSelection && getTableCellAtPosition(view, current.anchor)
        && isSameTable(view, current.anchor, point)) {
        return current.anchor;
    }

    return point;
}

function getTableSelectionPoint(view, event) {
    const point = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!point || !getTableCellAtPosition(view, point.pos)) return null;
    return point.pos;
}

// Matches prosemirror-tables columnResizing handleWidth (default 5).
const TABLE_COLUMN_RESIZE_HANDLE_WIDTH = 5;

/**
 * Column resize handles use pointer-events: none; the plugin detects the edge
 * via cursor class / geometry. Our text-select mousedown must not steal those drags.
 */
function isTableColumnResizeGesture(view, event) {
    if (view.dom.classList.contains('resize-cursor')) return true;

    const target = event.target instanceof Element ? event.target : null;
    if (!target) return false;
    if (target.closest('.column-resize-handle')) return true;

    const cell = target.closest('td, th');
    if (!cell || !view.dom.contains(cell)) return false;

    const { left, right } = cell.getBoundingClientRect();
    const x = event.clientX;
    return x - left <= TABLE_COLUMN_RESIZE_HANDLE_WIDTH
        || right - x <= TABLE_COLUMN_RESIZE_HANDLE_WIDTH;
}

function handleTableMouseDown(view, event) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey) return false;
    // detail > 1 is double/triple-click — let ProseMirror select word/paragraph.
    if (event.detail !== 1) return false;
    // Let TipTap/prosemirror-tables column resizing own the drag.
    if (isTableColumnResizeGesture(view, event)) return false;

    const cellContext = getTableCellContext(view, event.target);
    if (!cellContext) return false;

    const point = getTableSelectionPoint(view, event);
    if (point === null) return false;

    const anchor = getTableSelectionAnchor(view, event, point);

    view.focus();
    setTableSelection(view, anchor, point);
    event.preventDefault();

    const root = view.root;
    const cleanup = () => {
        root.removeEventListener('mousemove', handleMouseMove);
        root.removeEventListener('mouseup', cleanup);
        root.removeEventListener('mouseleave', cleanup);
    };
    const handleMouseMove = (moveEvent) => {
        if (moveEvent.buttons === 0) {
            cleanup();
            return;
        }

        const nextPoint = getTableSelectionPoint(view, moveEvent);
        if (nextPoint === null || !isSameTable(view, anchor, nextPoint)) return;

        setTableSelection(view, anchor, nextPoint);
        moveEvent.preventDefault();
    };

    root.addEventListener('mousemove', handleMouseMove);
    root.addEventListener('mouseup', cleanup);
    root.addEventListener('mouseleave', cleanup);
    return true;
}

function handleTableTripleClick(view, position) {
    if (!getTableCellAtPosition(view, position)) return false;

    // Match normal editor UX: triple-click selects the paragraph (textblock), not the whole cell.
    const $position = view.state.doc.resolve(position);
    for (let depth = $position.depth; depth > 0; depth -= 1) {
        if ($position.node(depth).isTextblock) {
            return setTableTextSelection(
                view,
                $position.start(depth),
                $position.end(depth),
            );
        }
    }

    return false;
}

const TABLE_COMMANDS = new Set([
    'addRowBefore',
    'addRowAfter',
    'deleteRow',
    'addColumnBefore',
    'addColumnAfter',
    'deleteColumn',
    'deleteTable',
]);

/**
 * How many animation frames the checkbox scroll guard keeps watching the
 * editor's scroll position after a task-checkbox toggle.
 *
 * Tiptap's own checkbox handler re-focuses the editor one animation frame
 * after the change event (see TaskItem's node view), and Chromium then
 * scrolls the caret back into view. The caret usually sits at the end of
 * the note from the last typing session, so a checkbox click would yank
 * the view to the bottom. A handful of frames covers that delayed focus
 * scroll; any real user scrolling releases the hold immediately.
 */
const CHECKBOX_SCROLL_GUARD_FRAMES = 6;

/**
 * Hold the editor's scroll position still for a few animation frames.
 *
 * Any programmatic scroll of `element` within the watch window is undone,
 * unless the user scrolls themselves (wheel / touch / key / pointer) —
 * their intent always wins. Returns a release() function so a rapid second
 * checkbox toggle can retire the previous watch instead of stacking holds.
 */
function holdEditorScrollPosition(element, frames = CHECKBOX_SCROLL_GUARD_FRAMES) {
    const lockedScrollTop = element.scrollTop;
    let released = false;

    const markUserScroll = () => {
        released = true;
    };
    const intentOptions = { capture: true, passive: true };
    const intentEvents = ['wheel', 'touchmove', 'keydown', 'pointerdown'];
    intentEvents.forEach((type) => element.addEventListener(type, markUserScroll, intentOptions));

    const release = () => {
        released = true;
        intentEvents.forEach((type) =>
            element.removeEventListener(type, markUserScroll, intentOptions)
        );
    };

    const watch = (framesLeft) => {
        if (released || framesLeft <= 0) {
            release();
            return;
        }
        // Undo the browser scrolling the caret back into view while Tiptap
        // re-focuses the editor after the checkbox click.
        if (element.scrollTop !== lockedScrollTop) {
            element.scrollTop = lockedScrollTop;
        }
        requestAnimationFrame(() => watch(framesLeft - 1));
    };

    requestAnimationFrame(() => watch(frames));
    return release;
}

function createQuickNotesEditor(element, options = {}) {
    let editor;
    // True when the next update was caused by a task-checkbox toggle (set by
    // the capture-phase change guard below, consumed by the update callback),
    // so the renderer can skip its scroll-to-cursor for that update. Checkbox
    // toggles must SAVE like typing — but never scroll the view.
    let skipNextUpdateScroll = false;
    editor = new Editor({
        element,
        content: '',
        extensions: [
            // Registered BEFORE StarterKit so our stricter markdown patterns
            // win the input-rule dispatch over StarterKit's built-in list
            // rules — keeping both typing paths on one shared conversion.
            QuickNotesInputRules,
            // Owns the divider node; its input rules are intentionally empty
            // (see QuickNotesHorizontalRule above) so `---` + Space is the
            // only way a divider is created.
            QuickNotesHorizontalRule,
            // One-press Backspace/Delete for a divider next to the caret.
            AdjacentDividerDeletion,
            StarterKit.configure({
                link: false,
                underline: false,
                // The divider NODE is provided by QuickNotesHorizontalRule
                // above; StarterKit's copy (with its early `---`/`—-` input
                // rules) is switched off.
                horizontalRule: false,
                // StarterKit v3 registers TrailingNode, which silently appends
                // an empty paragraph whenever the document ends with anything
                // other than a paragraph. After a list conversion that blank
                // line WAS the reported bug: Enter looked like a double line
                // break and clicks landed a full row below the list.
                // Headings and quotes misbehave the same way: `##` + Space +
                // Enter produced TWO blank lines (TrailingNode's stray one
                // plus the one Enter created). notAfter excludes those blocks
                // too. Horizontal rules and code blocks KEEP the trailing
                // paragraph on purpose — it gives the caret/clicks somewhere
                // to land below them.
                trailingNode: {
                    notAfter: [
                        'bulletList',
                        'orderedList',
                        'taskList',
                        'heading',
                        'blockquote',
                    ],
                },
            }),
            Underline,
            TextStyle,
            Color,
            Link.configure({
                openOnClick: false,
                autolink: true,
                linkOnPaste: true,
            }),
            Image.configure({
                allowBase64: true,
                inline: false,
            }),
            TaskList,
            TaskItem.configure({
                nested: true,
            }),
            TableKit.configure({
                table: {
                    resizable: true,
                    cellMinWidth: 60, // keep in sync with CONSTANTS.TABLE_CELL_MIN_WIDTH
                    renderWrapper: true,
                },
            }),
            Typography,
            CollapsibleHeadings,
            Placeholder.configure({
                placeholder: options.placeholder || '',
                emptyEditorClass: 'is-editor-empty',
                emptyNodeClass: 'is-empty-node',
            }),
        ],
        editorProps: {
            attributes: {
                class: 'quicknotes-prosemirror',
            },
            handleKeyDown(view, event) {
                return handleSpaceShortcut(editor, view, event);
            },
            handleTripleClick(view, position) {
                return handleTableTripleClick(view, position);
            },
            handleDOMEvents: {
                mousedown(view, event) {
                    return handleTableMouseDown(view, event);
                },
            },
            handlePaste(view, event) {
                return handleTablePaste(editor, event);
            },
        },
        onUpdate: ({ editor: instance }) => {
            if (typeof options.onUpdate === 'function') {
                // Second argument tells the renderer WHY this update happened.
                // skipScroll is true for task-checkbox toggles, which must
                // save like any edit but never scroll to the caret.
                options.onUpdate(instance, {
                    type: 'tiptap-update',
                    skipScroll: skipNextUpdateScroll,
                });
                skipNextUpdateScroll = false;
            }
        },
        onFocus: ({ editor: instance }) => {
            if (typeof options.onFocus === 'function') {
                options.onFocus(instance);
            }
        },
    });

    // --- Task checkbox scroll guard -----------------------------------
    // Toggling a task checkbox is a non-typing update: the view must stay
    // exactly where the user is looking. Two scroll sources had to be tamed:
    //
    // 1. The renderer scrolled to the caret on every update — the skipScroll
    //    flag above tells it to skip that for checkbox toggles.
    // 2. Tiptap's own checkbox handler re-focuses the editor one animation
    //    frame after the change event, and Chromium then scrolls the caret
    //    back into view. holdEditorScrollPosition undoes that for a few
    //    frames and releases immediately if the user scrolls themselves.
    //
    // The listener is CAPTURE-phase on purpose: Tiptap attaches its change
    // listener to the checkbox itself (target phase) and dispatches the
    // update transaction synchronously, so a bubble-phase listener here
    // would run after that dispatch and flag the update too late.
    let releaseScrollHold = null;
    element.addEventListener('change', (event) => {
        const target = event.target;
        if (!target || target.type !== 'checkbox') return;

        skipNextUpdateScroll = true;
        // Safety valve: if no transaction follows (a read-only editor
        // without an onReadOnlyChecked handler reverts the box without
        // touching the document), drop the flag so the next real typing
        // update scrolls normally. A real toggle dispatches synchronously
        // and consumes the flag long before this timeout runs.
        setTimeout(() => {
            skipNextUpdateScroll = false;
        }, 0);

        if (releaseScrollHold) releaseScrollHold();
        releaseScrollHold = holdEditorScrollPosition(element);
    }, true);

    return {
        editor,
        destroy() {
            editor.destroy();
        },
        focus(position = 'end') {
            editor.commands.focus(position);
        },
        blur() {
            editor.commands.blur();
        },
        setEditable(isEditable) {
            editor.setEditable(isEditable);
        },
        setContent(html) {
            editor.commands.setContent(html || '', { emitUpdate: false });
            resetCollapsibleHeadingState(editor);
        },
        clear() {
            editor.commands.clearContent(false);
            resetCollapsibleHeadingState(editor);
        },
        getHTML() {
            return normalizeEmptyHtml(editor.getHTML());
        },
        getText() {
            return editor.getText();
        },
        isEmpty() {
            return normalizeEmptyHtml(editor.getHTML()) === '' && editor.getText().trim() === '';
        },
        insertText(text) {
            editor.chain().focus().insertContent(text).run();
        },
        insertImage(src) {
            editor.chain().focus().setImage({ src }).run();
        },
        toggleBold() {
            editor.chain().focus().toggleBold().run();
        },
        toggleItalic() {
            editor.chain().focus().toggleItalic().run();
        },
        toggleUnderline() {
            editor.chain().focus().toggleUnderline().run();
        },
        setColor(color) {
            editor.chain().focus().setColor(color).run();
        },
        /** TipTap default insertTable: 3×3 with header row. */
        insertTable(options = {}) {
            if (!editor.isEditable) return false;
            const rows = options.rows ?? 3;
            const cols = options.cols ?? 3;
            const withHeaderRow = options.withHeaderRow !== false;
            return editor.chain().focus().insertTable({ rows, cols, withHeaderRow }).run();
        },
        selectTableCellAtPoint(left, top) {
            const point = editor.view.posAtCoords({ left, top });
            if (!point || !getTableCellAtPosition(editor.view, point.pos)) return false;
            editor.commands.focus();
            return setTableTextSelection(editor.view, point.pos, point.pos);
        },
        runTableCommand(command) {
            if (!TABLE_COMMANDS.has(command) || !editor.isEditable) return false;
            const chain = editor.chain().focus();
            if (typeof chain[command] !== 'function') return false;
            return chain[command]().run();
        },
        scrollToSelection(container, typewriterMode = false) {
            const { state, view } = editor;
            const coords = view.coordsAtPos(state.selection.head);
            const editorRect = container.getBoundingClientRect();

            if (typewriterMode) {
                // Keep enough scrollable room below the last line for the
                // caret to reach its parked position (anchor + one row) even
                // when typing at the very end of a note (otherwise the caret
                // pins to the bottom edge).
                const padding = `${typewriterTailPadding(
                    editorRect.height,
                    coords.bottom - coords.top
                )}px`;
                if (container.style.paddingBottom !== padding) {
                    container.style.paddingBottom = padding;
                }
                container.scrollTop += typewriterScrollDelta(coords, editorRect);
                return;
            }

            // Typewriter mode off: drop the tail padding it added.
            if (container.style.paddingBottom) {
                container.style.paddingBottom = '';
            }

            if (coords.bottom > editorRect.bottom - 10) {
                container.scrollTop += coords.bottom - editorRect.bottom + 30;
            }
            if (coords.top < editorRect.top + 10) {
                container.scrollTop -= editorRect.top - coords.top + 30;
            }
        },
    };
}

window.QuickNotesRichEditor = {
    create: createQuickNotesEditor,
};
