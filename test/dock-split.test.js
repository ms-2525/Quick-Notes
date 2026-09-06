const test = require('node:test');
const assert = require('node:assert/strict');
const { clampNumber, CONSTANTS } = require('../src/constants.js');
const { ratioFromPointer, clampDockRatio } = require('../src/renderer/dock-split.js');

const limits = CONSTANTS.DOCK_SPLIT;

// --- ratioFromPointer: pointer → editor-pane percentage ----------------------

test('maps the pointer position to the editor percentage', () => {
    // 1000px layout, pointer 510px below the top, 8px splitter: the pointer
    // aims at (510 - 4) = 506 editor px → 50.6%.
    const ratio = ratioFromPointer({
        clientY: 510,
        layoutTop: 0,
        layoutHeight: 1000,
        splitterHeight: 8,
        currentRatio: 58,
        limits,
        clampNumber,
    });
    assert.equal(ratio, 50.6);
});

test('aims at the splitter center line, not its top edge', () => {
    // A 10px splitter: at y=515 the editor edge is at 510px → 51% of 1000px.
    const ratio = ratioFromPointer({
        clientY: 515,
        layoutTop: 0,
        layoutHeight: 1000,
        splitterHeight: 10,
        currentRatio: 58,
        limits,
        clampNumber,
    });
    assert.equal(ratio, 51);
});

test('respects the layout top offset (viewport vs layout space)', () => {
    const ratio = ratioFromPointer({
        clientY: 610,
        layoutTop: 100,
        layoutHeight: 1000,
        splitterHeight: 10,
        currentRatio: 58,
        limits,
        clampNumber,
    });
    // 610 - 100 - 5 = 505 editor px → 50.5%.
    assert.equal(ratio, 50.5);
});

test('clamps the editor height to the pane minimums', () => {
    // Dragging far ABOVE the layout: the editor keeps at least
    // MIN_EDITOR_PX (90px) of the 1000px layout → 9%.
    const draggedUp = ratioFromPointer({
        clientY: -500,
        layoutTop: 0,
        layoutHeight: 1000,
        splitterHeight: 8,
        currentRatio: 58,
        limits,
        clampNumber,
    });
    assert.equal(draggedUp, 9);

    // Dragging far BELOW: the notes pane keeps at least MIN_NOTES_PX (110px)
    // plus the splitter (8px) → editor at most 882px → 88.2%.
    const draggedDown = ratioFromPointer({
        clientY: 5000,
        layoutTop: 0,
        layoutHeight: 1000,
        splitterHeight: 8,
        currentRatio: 58,
        limits,
        clampNumber,
    });
    assert.equal(draggedDown, 88.2);
});

test('keeps the current ratio when the pointer position is NaN', () => {
    const ratio = ratioFromPointer({
        clientY: NaN,
        layoutTop: 0,
        layoutHeight: 1000,
        splitterHeight: 8,
        currentRatio: 58,
        limits,
        clampNumber,
    });
    // Float rounding: 1000 * (58/100) / 1000 * 100 is not exactly 58 —
    // compare with a tolerance well below any perceivable pane shift.
    assert.ok(Math.abs(ratio - 58) < 1e-9, `expected ~58, got ${ratio}`);
});

// --- clampDockRatio: the single ratio rule -----------------------------------

test('clamps the ratio into the MIN/MAX band', () => {
    assert.equal(clampDockRatio(10, limits, clampNumber), limits.MIN_RATIO);
    assert.equal(clampDockRatio(90, limits, clampNumber), limits.MAX_RATIO);
    assert.equal(clampDockRatio(42, limits, clampNumber), 42);
});

test('falls back to the default ratio for non-numeric values', () => {
    assert.equal(clampDockRatio(NaN, limits, clampNumber), limits.DEFAULT_RATIO);
    assert.equal(clampDockRatio('not-a-number', limits, clampNumber), limits.DEFAULT_RATIO);
});
