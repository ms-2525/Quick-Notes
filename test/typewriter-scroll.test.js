const assert = require('node:assert/strict');
const test = require('node:test');
const {
    TYPEWRITER_CARET_ANCHOR,
    TYPEWRITER_ANCHOR_ROW_OFFSET,
    typewriterScrollDelta,
    typewriterTailPadding,
} = require('../src/editor/typewriter-scroll.js');

// A 360x500 sticky note leaves an editor surface roughly this tall.
const EDITOR = { top: 100, height: 400 };
const CARET_HEIGHT = 24;

/** Caret rect whose vertical MIDPOINT sits `distance` px below the editor top. */
function caretAt(distance) {
    const top = EDITOR.top + distance - CARET_HEIGHT / 2;
    return { top, bottom: top + CARET_HEIGHT };
}

/** Distance below the editor top where the caret parks: anchor + one row. */
function parkedDistance() {
    return EDITOR.height * TYPEWRITER_CARET_ANCHOR
        + CARET_HEIGHT * TYPEWRITER_ANCHOR_ROW_OFFSET;
}

test('typewriter anchor parks the caret above the middle of the editor', () => {
    assert.equal(TYPEWRITER_CARET_ANCHOR, 0.4);
});

test('the parked line sits exactly one caret-row below the anchor line', () => {
    // User-facing contract: with typewriter on, the active line rests ONE
    // row lower than the 40% anchor line. A caret sitting on the old anchor
    // line must therefore scroll DOWN by exactly one caret height.
    const delta = typewriterScrollDelta(
        caretAt(EDITOR.height * TYPEWRITER_CARET_ANCHOR),
        EDITOR
    );
    assert.equal(delta, -CARET_HEIGHT * TYPEWRITER_ANCHOR_ROW_OFFSET);
});

test('caret below the parked line scrolls the document up (positive delta)', () => {
    // Caret at the editor's centre (50%) must move up to the parked line.
    const delta = typewriterScrollDelta(caretAt(EDITOR.height * 0.5), EDITOR);
    assert.equal(
        delta,
        EDITOR.height * 0.1 - CARET_HEIGHT * TYPEWRITER_ANCHOR_ROW_OFFSET
    );
});

test('caret already on the parked line needs no scrolling', () => {
    const delta = typewriterScrollDelta(caretAt(parkedDistance()), EDITOR);
    assert.equal(delta, 0);
});

test('caret above the anchor scrolls the document back down (negative delta)', () => {
    const delta = typewriterScrollDelta(caretAt(EDITOR.height * 0.2), EDITOR);
    assert.ok(delta < 0);
});

test('tail padding leaves exactly the room below the parked line (regression)', () => {
    // Regression: the old CSS `padding-bottom: 50%` was WIDTH-relative, so on
    // a narrow note window the caret was pinned near the bottom edge when
    // typing at the end of a note. The padding must also cover the one-row
    // offset, or a caret on the LAST line can no longer scroll up to its
    // parked position.
    const padding = typewriterTailPadding(EDITOR.height, CARET_HEIGHT);
    assert.equal(padding, 264);
    // Base anchor line + padding account for the full editor height plus the
    // one-row offset (± rounding).
    assert.ok(
        Math.abs(
            EDITOR.height * TYPEWRITER_CARET_ANCHOR
            + padding
            - EDITOR.height
            - CARET_HEIGHT * TYPEWRITER_ANCHOR_ROW_OFFSET
        ) <= 1
    );
});

test('tail padding without a caret height keeps the base anchor padding', () => {
    // Defensive default: callers that don't know the caret height get the
    // old behaviour (padding = distance from the anchor line to the bottom).
    assert.equal(typewriterTailPadding(EDITOR.height), 240);
});

