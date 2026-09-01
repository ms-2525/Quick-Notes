/**
 * Pure geometry for typewriter-mode scrolling.
 *
 * Typewriter mode keeps the caret parked at a fixed height of the editor
 * while the document moves underneath it. Two numbers drive the behaviour,
 * both derived from the same constants so they can never drift apart:
 *
 * - The anchor: the caret parks TYPEWRITER_ANCHOR_ROW_OFFSET caret-rows
 *   BELOW the TYPEWRITER_CARET_ANCHOR fraction of the editor height
 *   (measured from the top). The 0.4 base line sits in the upper-middle of
 *   the editor — above the centre without hugging the title bar — and the
 *   one-row offset rests the active line a row lower, so the line you are
 *   typing on has breathing room above it without creeping towards the
 *   middle of the window. The offset is measured in caret heights (the rect
 *   `coordsAtPos` returns), so it stays exactly one text row at any font
 *   size.
 * - The tail padding: extra scrollable space added below the last line.
 *   Without it the browser cannot scroll past the end of the document, so a
 *   caret on the final line gets pinned against the bottom edge no matter
 *   where the anchor is. It must include the same one-row offset or a caret
 *   on the last line can no longer reach the parked position.
 *
 * DOM rects stay in tiptap-editor.js; this module only does the math so it
 * can be unit-tested like the other src/editor helpers.
 */

/** Fraction of the editor height (from the top) of the base anchor line. */
const TYPEWRITER_CARET_ANCHOR = 0.4;

/** How many caret-rows BELOW the anchor line the caret parks. */
const TYPEWRITER_ANCHOR_ROW_OFFSET = 1;

/** Height (px) of the caret rect — one text row at the current font size. */
function caretRowHeight(caret) {
    return caret.bottom - caret.top;
}

/** Vertical midpoint of a caret rect (`{ top, bottom }` viewport coords). */
function caretMidpoint(caret) {
    return caret.top + (caret.bottom - caret.top) / 2;
}

/**
 * Scroll offset (px) to add to the editor's scrollTop so the caret midpoint
 * lands on the parked line (anchor line + one caret-row down). Positive
 * scrolls the document up (caret moves up the screen); negative scrolls
 * back down. `caret` and `containerRect` are DOM rects in viewport coords.
 */
function typewriterScrollDelta(caret, containerRect) {
    const anchorY = containerRect.top
        + containerRect.height * TYPEWRITER_CARET_ANCHOR
        + caretRowHeight(caret) * TYPEWRITER_ANCHOR_ROW_OFFSET;
    return caretMidpoint(caret) - anchorY;
}

/**
 * Bottom padding (px) needed below the document so a caret sitting on the
 * last line can scroll up to its parked position. Derived from the same
 * constants as `typewriterScrollDelta`, so the two always agree. Pass the
 * caret rect height to include the one-row offset; callers that omit it get
 * the base anchor padding.
 */
function typewriterTailPadding(containerHeight, caretHeight = 0) {
    return Math.round(
        containerHeight * (1 - TYPEWRITER_CARET_ANCHOR)
        + caretHeight * TYPEWRITER_ANCHOR_ROW_OFFSET
    );
}

module.exports = {
    TYPEWRITER_CARET_ANCHOR,
    TYPEWRITER_ANCHOR_ROW_OFFSET,
    typewriterScrollDelta,
    typewriterTailPadding,
};

