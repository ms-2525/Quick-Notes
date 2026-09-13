'use strict';

const { CONSTANTS } = require('../constants.js');

/**
 * One owner for the note-content rules that used to be forked between the
 * Tiptap editor adapter (src/tiptap-editor.js) and the renderer orchestrator
 * (src/app.js): empty-note HTML detection, title sanitization, and the title
 * character-counter warning/error decision.
 *
 * Both bundles inline this module at build time, so there is still exactly
 * one SOURCE. Do not reimplement any of these rules in an orchestrator.
 */

/**
 * Empty-placeholder forms: the union of the two historical lists (the Tiptap
 * adapter list + the renderer list, which also matched `<div><br/></div>`).
 * Compared after removing ALL whitespace and lowercasing — exactly like both
 * former implementations.
 *
 * A wider rule could classify more HTML as empty, but a WRONG rule could
 * wipe real content, so this list is closed: only these forms normalize to
 * '', everything else is returned untouched.
 */
const EMPTY_PLACEHOLDER_FORMS = new Set([
    '',
    '<p></p>',
    '<p><br></p>',
    '<div><br></div>',
    '<div><br/></div>',
    '<br>',
    '<br/>',
]);

/**
 * Windows-invalid filename characters: the character list lives once in
 * CONSTANTS.INVALID_FILENAME_CHAR_CLASS. Each module builds its own /g
 * matcher from it (a shared /g RegExp object is stateful with .test();
 * this one is only ever used with .replace()).
 */
const INVALID_FILENAME_CHARS = new RegExp(CONSTANTS.INVALID_FILENAME_CHAR_CLASS, 'g');

/**
 * Return '' when the HTML is one of the known empty placeholder forms
 * (a just-created or fully-cleared note), otherwise the original HTML
 * unchanged. Never parses HTML with a DOM.
 *
 * @param {string} html Editor/note HTML.
 * @returns {string}
 */
function normalizeEmptyHtml(html) {
    const normalized = (html || '').replace(/\s+/g, '').toLowerCase();
    return EMPTY_PLACEHOLDER_FORMS.has(normalized) ? '' : html;
}

/**
 * Strip the Windows-invalid filename characters from a note title while the
 * user types. Returns the cleaned title plus how many characters were
 * removed — `strippedCount > 0` answers "did anything get stripped?" with
 * no stateful /g regex probe at all.
 *
 * @param {string} raw Raw title input.
 * @returns {{ nextTitle: string, strippedCount: number }}
 */
function sanitizeNoteTitle(raw) {
    const title = String(raw ?? '');
    const nextTitle = title.replace(INVALID_FILENAME_CHARS, '');
    return {
        nextTitle,
        strippedCount: title.length - nextTitle.length,
    };
}

/**
 * One comparison for the title character counter, used identically when a
 * note is loaded, when the user types, and after a save syncs the title.
 *
 *   'ok'      — below the warning threshold
 *   'warning' — at/above warningRatio of max, but under max
 *   'error'   — at/over max (typing can exceed max; load cannot)
 *
 * @param {number} length Current title length.
 * @param {number} max Maximum title length (CONSTANTS.MAX_NOTE_TITLE_LENGTH).
 * @param {number} warningRatio Fraction of max where warning starts (0–1).
 * @returns {'ok'|'warning'|'error'}
 */
function titleCounterState(length, max, warningRatio) {
    if (length >= max) return 'error';
    if (length >= max * warningRatio) return 'warning';
    return 'ok';
}

module.exports = {
    normalizeEmptyHtml,
    sanitizeNoteTitle,
    titleCounterState,
};
