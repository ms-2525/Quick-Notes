/**
 * Find-in-note bar controller.
 *
 * Pure DOM wiring — no Tiptap, no app state. app.js owns visibility (the
 * hidden attribute, the keyboard uiState flag) and talks to the editor;
 * this controller owns the input, the count label and the three buttons,
 * and reports intent through callbacks. Unit-tested with fake elements
 * (test/note-search.test.js), like its sibling controllers.
 */

/**
 * One render of the count label — the single phrasing rule:
 *   query empty            → ''           (nothing searched yet)
 *   count 0                → 'No matches'
 *   otherwise              → '3 of 17'    (1-based active position)
 * Accepts null/undefined freely (callers pass null when the editor is
 * absent) — null simply renders the blank state.
 */
function formatMatchCount(searchState) {
    const { count = 0, activeIndex = -1, query = '' } = searchState || {};
    if (!String(query ?? '').trim()) return '';
    if (!Number.isFinite(count) || count <= 0) return 'No matches';
    const position = Number.isFinite(activeIndex) && activeIndex >= 0 ? activeIndex + 1 : 1;
    return `${position} of ${count}`;
}

function createNoteSearchBarController({
    getDom,
    onQueryChange = () => {},
    onNext = () => {},
    onPrev = () => {},
    onClose = () => {},
    debounceMs = 0,
} = {}) {
    let debounceTimer = null;

    function emitQuery(value) {
        const query = String(value ?? '');
        if (debounceTimer) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
        }
        if (Number.isFinite(debounceMs) && debounceMs > 0) {
            debounceTimer = setTimeout(() => {
                debounceTimer = null;
                onQueryChange(query);
            }, debounceMs);
        } else {
            onQueryChange(query);
        }
    }

    /** Wire the bar's listeners once, at startup. */
    function bind() {
        const els = getDom() || {};
        const { input, prevBtn, nextBtn, closeBtn } = els;

        if (input) {
            input.addEventListener('input', () => emitQuery(input.value));
            input.addEventListener('keydown', (event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                event.stopPropagation();
                if (event.shiftKey) {
                    onPrev();
                } else {
                    onNext();
                }
            });
        }

        // Buttons hand focus back to the input so Enter keeps navigating.
        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                input?.focus();
                onPrev();
            });
        }
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                input?.focus();
                onNext();
            });
        }
        if (closeBtn) {
            closeBtn.addEventListener('click', () => onClose());
        }
    }

    /** One render of the count label. Accepts the editor's search state. */
    function setCount(searchState) {
        const els = getDom() || {};
        if (!els.count) return;
        const label = formatMatchCount(searchState);
        els.count.textContent = label;
        // "No matches" is a different visual state, not just different text.
        els.count.classList.toggle('no-matches', label === 'No matches');
    }

    function focusInput({ selectAll = true } = {}) {
        const els = getDom() || {};
        if (!els.input) return;
        els.input.focus();
        if (selectAll && typeof els.input.select === 'function') {
            els.input.select();
        }
    }

    function getQuery() {
        const els = getDom() || {};
        return els.input ? String(els.input.value ?? '') : '';
    }

    /** Drop a pending debounced query (used when the bar closes). */
    function cancelPendingQuery() {
        if (debounceTimer) {
            clearTimeout(debounceTimer);
            debounceTimer = null;
        }
    }

    return { bind, setCount, focusInput, getQuery, cancelPendingQuery };
}

module.exports = {
    formatMatchCount,
    createNoteSearchBarController,
};
