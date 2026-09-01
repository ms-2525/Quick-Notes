const test = require('node:test');
const assert = require('node:assert/strict');
const { computeAnchoredPopupPosition } = require('../src/renderer/popup-position.js');

// Shared geometry: a 140x36 popup anchored to a button at x=100, y=200..224
// inside an 800px-wide viewport (the color palette's default geometry).
const BASE = {
    anchorTop: 200,
    anchorBottom: 224,
    anchorLeft: 100,
    popupWidth: 140,
    popupHeight: 36,
    viewportWidth: 800,
};

test('opens above the anchor with the standard flip gap', () => {
    const result = computeAnchoredPopupPosition(BASE);
    assert.deepEqual(result, { left: 100, top: 160 }); // 200 - 36 - 4
});

test('flips below the anchor when there is not enough headroom', () => {
    const result = computeAnchoredPopupPosition({ ...BASE, anchorTop: 50, anchorBottom: 74 });
    assert.deepEqual(result, { left: 100, top: 78 }); // 74 + 4
});

test('a popup exactly at the headroom threshold stays above', () => {
    // top would be 40 (== minTopSpace), so no flip: the original rule flips only when top < 40.
    const result = computeAnchoredPopupPosition({ ...BASE, anchorTop: 80, anchorBottom: 104 });
    assert.deepEqual(result, { left: 100, top: 40 });
});

test('clamps the left edge so the popup stays inside the viewport', () => {
    const result = computeAnchoredPopupPosition({ ...BASE, anchorLeft: 780 });
    assert.equal(result.left, 800 - 140 - 8); // 652
    assert.equal(result.top, 160);
});

test('keeps the edge padding as the minimum left position', () => {
    const result = computeAnchoredPopupPosition({ ...BASE, anchorLeft: 2 });
    assert.equal(result.left, 8);
});

test('honors tag-selector geometry (wider/taller popup, custom gaps)', () => {
    const result = computeAnchoredPopupPosition({
        ...BASE,
        popupWidth: 150,
        popupHeight: 140,
    });
    assert.deepEqual(result, { left: 100, top: 56 }); // 200 - 140 - 4
});

test('custom edge padding, flip gap and headroom override the defaults', () => {
    const result = computeAnchoredPopupPosition({
        ...BASE,
        edgePadding: 20,
        flipGap: 10,
        minTopSpace: 150,
    });
    // 200 - 36 - 10 = 154 >= 150, so it stays above with the bigger gap.
    assert.deepEqual(result, { left: 100, top: 154 });
});

test('custom minTopSpace flips below when the default headroom is insufficient', () => {
    const result = computeAnchoredPopupPosition({
        ...BASE,
        anchorTop: 100,
        anchorBottom: 124,
        minTopSpace: 150,
    });
    assert.deepEqual(result, { left: 100, top: 128 }); // flipped below: anchorBottom (124) + default flipGap (4)
});
