/**
 * Pure find-in-note matching engine.
 *
 * Used by the Tiptap adapter (src/tiptap-editor.js), which walks the
 * document's text nodes and maps these offsets onto document positions.
 * No DOM, no Tiptap imports — fully unit-testable (test/note-search.test.js).
 *
 * Matching is a plain SUBSTRING search: "sea" matches inside "search",
 * "asea" and "aseaaas". Range keys are `from`/`to` everywhere (offsets are
 * relative to the text given to collectMatches; the adapter adds the node
 * position) so the pure engine and the plugin share one vocabulary.
 */

/**
 * Safety cap so a pathological query on a huge note can never freeze the
 * editor. The find bar shows the honest "N of N" for the matches found.
 */
const DEFAULT_MAX_MATCHES = 2000;

/**
 * Escape user input so it matches LITERALLY inside a RegExp.
 * Searching "a.b" must find "a.b", not "axb"; searching "(" must not throw.
 */
function escapeRegExp(text) {
    return String(text ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Build the search regex for a query. Returns null for an empty/blank
 * query (nothing to highlight). Case-insensitive by default.
 */
function buildSearchRegExp(query, { caseSensitive = false } = {}) {
    const source = String(query ?? '');
    if (!source.trim()) return null;
    return new RegExp(escapeRegExp(source), caseSensitive ? 'g' : 'gi');
}

/**
 * Find every occurrence of `query` in `text`.
 * Returns [{ from, to }] — half-open offsets into `text`, in order.
 */
function collectMatches(text, query, { caseSensitive = false, maxMatches = DEFAULT_MAX_MATCHES } = {}) {
    const haystack = String(text ?? '');
    const regex = buildSearchRegExp(query, { caseSensitive });
    if (!regex) return [];

    const matches = [];
    let match;
    while ((match = regex.exec(haystack)) !== null) {
        // Zero-length guard: an empty match would loop forever.
        if (match[0].length === 0) {
            regex.lastIndex += 1;
            continue;
        }
        matches.push({ from: match.index, to: match.index + match[0].length });
        if (matches.length >= maxMatches) break;
    }
    return matches;
}

/**
 * Next/previous index with wrap-around (the last match's "next" is the
 * first). direction > 0 → next, direction < 0 → previous.
 * Returns -1 when there is nothing to navigate.
 */
function nextMatchIndex(currentIndex, matchCount, direction) {
    if (!Number.isFinite(matchCount) || matchCount <= 0) return -1;
    const step = direction >= 0 ? 1 : -1;
    const current = Number.isFinite(currentIndex) ? currentIndex : 0;
    return (current + step + matchCount) % matchCount;
}

/**
 * Which match should be active when a query first lands?
 * The first match at or after the caret (so searching feels like it starts
 * "from where you are"); if the caret sits past the last match, wrap to
 * the first. Returns -1 when there are no matches.
 */
function pickInitialMatchIndex(matches, caretPos = 0) {
    if (!Array.isArray(matches) || matches.length === 0) return -1;
    const at = Number.isFinite(caretPos) ? caretPos : 0;
    const found = matches.findIndex(m => (m?.from ?? 0) >= at);
    return found === -1 ? 0 : found;
}

module.exports = {
    DEFAULT_MAX_MATCHES,
    escapeRegExp,
    buildSearchRegExp,
    collectMatches,
    nextMatchIndex,
    pickInitialMatchIndex,
};
