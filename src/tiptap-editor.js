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
import {
    MARKDOWN_SHORTCUTS,
    matchMarkdownSpaceShortcut,
} from './editor/markdown-shortcuts.js';
import {
    buildTableHtmlFromPlainText,
    looksLikeSpreadsheetPlainText,
} from './editor/spreadsheet-paste.js';
// Excel HTML sanitize/fit helpers — the tested sibling of spreadsheet-paste.js.
// This adapter only orchestrates paste order: TSV grid first → sanitized
// HTML second → raw HTML last resort.
import { sanitizePastedTableHtml } from './editor/excel-table-html.js';
import {
    typewriterScrollDelta,
    typewriterTailPadding,
} from './editor/typewriter-scroll.js';
// Find-in-note: pure match math (unit-tested); the plugin below adapts it
// to ProseMirror decorations.
import {
    DEFAULT_MAX_MATCHES,
    collectMatches,
    nextMatchIndex,
    pickInitialMatchIndex,
} from './editor/note-search.js';
// Empty-note HTML rule — shared single source with the renderer (app.js).
import { normalizeEmptyHtml } from './renderer/note-text.js';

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

    // ONE source of truth: these rules are BUILT from MARKDOWN_SHORTCUTS —
    // the same table the Space-keydown path (handleSpaceShortcut) uses.
    // Do not hardcode a second copy of the regexes here.
    addInputRules() {
        return MARKDOWN_SHORTCUTS.map(
            shortcut => new InputRule({
                find: shortcut.inputRule,
                handler: ({ state, range, match, chain }) => {
                    // A divider inside a list item renders as a stray line
                    // under a bullet dot — inside lists the dashes stay
                    // literal text. Same guard as the Space path in
                    // handleSpaceShortcut.
                    if (
                        shortcut.id === 'horizontalRule' &&
                        isInsideListItem(state.selection.$from)
                    ) {
                        return;
                    }
                    applyMarkdownShortcutConversion(
                        chain().deleteRange(range),
                        { id: shortcut.id, match }
                    ).run();
                },
            })
        );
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

// normalizeEmptyHtml lives in renderer/note-text.js (shared with app.js).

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

function tryInsertTableHtml(editor, html) {
    if (!html) return false;
    try {
        return editor.chain().focus().insertContent(html).run();
    } catch (error) {
        console.warn('Table insert failed:', error);
        return false;
    }
}

/**
 * Insert pasted table content, trying every strategy in order:
 * 1) TSV → exact Excel selection size (needs <p> wrappers for TipTap schema).
 * 2) Sanitized HTML fitted to plain-text dimensions when available.
 * 3) Original HTML (better than swallowing the paste).
 * Returns true when one of them inserted.
 */
function insertTablePasteContent(editor, html, plain) {
    if (looksLikeSpreadsheetPlainText(plain)) {
        const fromPlain = buildTableHtmlFromPlainText(plain);
        if (fromPlain && tryInsertTableHtml(editor, fromPlain)) {
            return true;
        }
    }

    const cleaned = sanitizePastedTableHtml(html, plain);
    if (cleaned && tryInsertTableHtml(editor, cleaned)) {
        return true;
    }

    return tryInsertTableHtml(editor, html);
}

function handleTablePaste(editor, event) {
    const html = event.clipboardData?.getData('text/html') || '';
    if (!/<table\b/i.test(html)) return false;

    const plain = event.clipboardData?.getData('text/plain') || '';

    if (!insertTablePasteContent(editor, html, plain)) {
        // Every insert strategy failed. Do not claim the event: ProseMirror's
        // own paste handling runs so the clipboard content still lands
        // (visible fallback) instead of vanishing silently.
        return false;
    }

    event.preventDefault();
    event.stopPropagation();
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

// ========================================
// FIND IN NOTE (highlight engine)
// Pure matching lives in src/editor/note-search.js; this extension adapts
// it to ProseMirror: plugin state + inline decorations. Highlights are
// DECORATIONS ONLY — the document is never modified, so searching can
// never dirty the note, trigger a save, or reach the file on disk.
// ========================================
const noteSearchKey = new PluginKey('quicknotesNoteSearch');

// Safety cap so a pathological query on a huge note can never freeze the
// editor. The value lives once in note-search.js (DEFAULT_MAX_MATCHES) —
// never mirror it here.

/**
 * Walk every text node and collect match ranges in document positions.
 * Matches never span nodes (a query across a bold/regular boundary is
 * missed) — the standard trade-off for decoration-based find bars.
 */
function computeDocMatches(doc, query, caseSensitive) {
    if (!query || !String(query).trim()) return [];
    const matches = [];
    doc.descendants((node, pos) => {
        if (matches.length >= DEFAULT_MAX_MATCHES) return false;
        if (!node.isText || !node.text) return;
        const found = collectMatches(node.text, query, {
            caseSensitive,
            maxMatches: DEFAULT_MAX_MATCHES - matches.length,
        });
        for (const match of found) {
            matches.push({ from: pos + match.from, to: pos + match.to });
        }
    });
    return matches;
}

/** Put the caret on a match and let ProseMirror scroll it into view. */
function selectMatch(tr, match) {
    if (!match) return tr;
    return tr
        .setSelection(TextSelection.create(tr.doc, match.from, match.to))
        .scrollIntoView();
}

const NoteSearchHighlight = Extension.create({
    name: 'noteSearchHighlight',

    addProseMirrorPlugins() {
        return [
            new Plugin({
                key: noteSearchKey,
                state: {
                    init: () => ({ query: '', caseSensitive: false, matches: [], activeIndex: -1 }),
                    apply(transaction, previous) {
                        const meta = transaction.getMeta(noteSearchKey);
                        let next = meta ? { ...previous, ...meta } : previous;

                        // Recompute on query/case changes AND on every doc
                        // change (typing) so highlights track live edits.
                        if (
                            (meta && (meta.query !== undefined || meta.caseSensitive !== undefined)) ||
                            transaction.docChanged
                        ) {
                            next = {
                                ...next,
                                matches: computeDocMatches(transaction.doc, next.query, next.caseSensitive),
                            };
                        }

                        // Keep the active index honest: drop it when matches
                        // disappear, clamp when edits remove some of them.
                        const count = next.matches.length;
                        let { activeIndex } = next;
                        if (count === 0) {
                            activeIndex = -1;
                        } else if (activeIndex >= count) {
                            activeIndex = count - 1;
                        } else if (activeIndex < 0) {
                            activeIndex = 0;
                        }
                        return { ...next, activeIndex };
                    },
                },
                props: {
                    decorations(state) {
                        const search = noteSearchKey.getState(state);
                        if (!search || !search.query || search.matches.length === 0) {
                            return DecorationSet.empty;
                        }
                        return DecorationSet.create(
                            state.doc,
                            search.matches.map((match, index) => Decoration.inline(
                                match.from,
                                match.to,
                                {
                                    class: index === search.activeIndex
                                        ? 'search-match search-match-active'
                                        : 'search-match',
                                },
                            )),
                        );
                    },
                },
            }),
        ];
    },
});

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

/** Pass-through for numeric create() options: keeps positive numbers, else undefined. */
function positiveNumberOrUndefined(value) {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : undefined;
}

function createQuickNotesEditor(element, options = {}) {
    let editor;
    // Table geometry comes from the renderer (src/constants.js) via create()
    // options — constants.js is a window-global script, so this bundle cannot
    // import it. When absent (a non-renderer consumer), Tiptap's own defaults
    // apply; production always passes the CONSTANTS values (see app.js).
    const tableCellMinWidth = positiveNumberOrUndefined(options.tableCellMinWidth);
    const defaultTableRows = positiveNumberOrUndefined(options.tableDefaultRows);
    const defaultTableCols = positiveNumberOrUndefined(options.tableDefaultCols);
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
                    // From CONSTANTS.TABLE_CELL_MIN_WIDTH via create(); Tiptap
                    // falls back to its own minimum (25) when absent.
                    cellMinWidth: tableCellMinWidth,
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
            NoteSearchHighlight,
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
        onUpdate: ({ editor: instance, transaction }) => {
            // Find-in-note transactions only move plugin state / selection —
            // never the document — so they must not reach the save path.
            if (transaction.getMeta(noteSearchKey)) return;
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
        /** Focus without moving the caret (used when the find bar closes). */
        focusPreserveSelection() {
            editor.commands.focus();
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
            if (!editor.isEditable) return false;
            editor.chain().focus().insertContent(text).run();
            return true;
        },
        insertImage(src) {
            if (!editor.isEditable) return false;
            editor.chain().focus().setImage({ src }).run();
            return true;
        },
        toggleBold() {
            if (!editor.isEditable) return false;
            return editor.chain().focus().toggleBold().run();
        },
        toggleItalic() {
            if (!editor.isEditable) return false;
            return editor.chain().focus().toggleItalic().run();
        },
        toggleUnderline() {
            if (!editor.isEditable) return false;
            return editor.chain().focus().toggleUnderline().run();
        },
        setColor(color) {
            if (!editor.isEditable) return false;
            return editor.chain().focus().setColor(color).run();
        },
        /** TipTap insertTable; sizes default to CONSTANTS via create() options. */
        insertTable(options = {}) {
            if (!editor.isEditable) return false;
            // Absent values fall through to Tiptap's own default (3×3 + header).
            const rows = options.rows ?? defaultTableRows;
            const cols = options.cols ?? defaultTableCols;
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
        // --- Find in note (see NoteSearchHighlight above) ---------------
        /** Set/replace the query; returns { count, activeIndex, query }. */
        setNoteSearch(query, { caseSensitive = false } = {}) {
            const trimmed = String(query ?? '');
            const matches = computeDocMatches(editor.state.doc, trimmed, caseSensitive);
            const activeIndex = pickInitialMatchIndex(matches, editor.state.selection.from);
            const tr = editor.state.tr
                .setMeta(noteSearchKey, { query: trimmed, caseSensitive, matches, activeIndex })
                .setMeta('addToHistory', false);
            if (activeIndex >= 0) selectMatch(tr, matches[activeIndex]);
            editor.view.dispatch(tr);
            return { count: matches.length, activeIndex, query: trimmed };
        },
        /** Next (1) / previous (-1) with wrap-around; returns the new state. */
        noteSearchStep(direction) {
            const search = noteSearchKey.getState(editor.state);
            const count = search?.matches.length ?? 0;
            if (!search || !search.query || count === 0) {
                return { count, activeIndex: -1, query: search?.query ?? '' };
            }
            const activeIndex = nextMatchIndex(search.activeIndex, count, direction);
            const tr = editor.state.tr
                .setMeta(noteSearchKey, { activeIndex })
                .setMeta('addToHistory', false);
            selectMatch(tr, search.matches[activeIndex]);
            editor.view.dispatch(tr);
            return { count, activeIndex, query: search.query };
        },
        /** Drop all highlights and the stored query. */
        clearNoteSearch() {
            editor.view.dispatch(
                editor.state.tr
                    .setMeta(noteSearchKey, { query: '', caseSensitive: false, matches: [], activeIndex: -1 })
                    .setMeta('addToHistory', false),
            );
        },
        /** Current { count, activeIndex, query } for the count label. */
        getNoteSearchState() {
            const search = noteSearchKey.getState(editor.state);
            if (!search) return null;
            return { count: search.matches.length, activeIndex: search.activeIndex, query: search.query };
        },
    };
}

window.QuickNotesRichEditor = {
    create: createQuickNotesEditor,
};
