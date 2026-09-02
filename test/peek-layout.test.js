const test = require('node:test');
const assert = require('node:assert/strict');
const {
    computeCollapsedBounds,
    computeIconCollapsedBounds,
    computeExpandedBounds,
    easeOutCubic,
    interpolateBounds
} = require('../src/main/peek-layout.js');

const CONSTANTS = { MIN_FLOATING_WIDTH: 200, MIN_FLOATING_HEIGHT: 320 };

// --- Peek glide math (animation curve + interpolation) ----------------------

test('easeOutCubic maps 0 to 0 and 1 to 1', () => {
    assert.equal(easeOutCubic(0), 0);
    assert.equal(easeOutCubic(1), 1);
});

test('easeOutCubic eases out: half-way input has travelled 87.5%', () => {
    assert.equal(easeOutCubic(0.5), 0.875);
});

test('easeOutCubic clamps out-of-range progress', () => {
    assert.equal(easeOutCubic(-1), 0);
    assert.equal(easeOutCubic(2), 1);
});

test('easeOutCubic never moves backwards', () => {
    let previous = -1;
    for (let t = 0; t <= 1.0001; t += 0.05) {
        const eased = easeOutCubic(t);
        assert.ok(eased >= previous, `eased(${t}) = ${eased} below previous ${previous}`);
        previous = eased;
    }
});

test('interpolateBounds returns the start bounds at t=0 and the target at t=1', () => {
    const from = { x: 100, y: 100, width: 360, height: 500 };
    const to = { x: 100, y: 100, width: 44, height: 44 };
    assert.deepEqual(interpolateBounds(from, to, 0), from);
    assert.deepEqual(interpolateBounds(from, to, 1), to);
});

test('interpolateBounds interpolates every field and rounds to whole pixels', () => {
    const from = { x: 0, y: 0, width: 360, height: 500 };
    const to = { x: 90, y: 50, width: 45, height: 45 };
    assert.deepEqual(interpolateBounds(from, to, 0.5), { x: 45, y: 25, width: 203, height: 273 });
});

test('interpolateBounds treats a non-numeric progress as the start', () => {
    const from = { x: 1, y: 2, width: 3, height: 4 };
    const to = { x: 9, y: 9, width: 9, height: 9 };
    assert.deepEqual(interpolateBounds(from, to, Number.NaN), from);
});

test('computeCollapsedBounds keeps top-left and width, caps height', () => {
    assert.deepEqual(
        computeCollapsedBounds({ x: 12, y: 34, width: 360, height: 500 }, 44),
        { x: 12, y: 34, width: 360, height: 44 }
    );
});

test('computeCollapsedBounds never grows a window smaller than the strip', () => {
    assert.deepEqual(
        computeCollapsedBounds({ x: 0, y: 0, width: 300, height: 30 }, 44),
        { x: 0, y: 0, width: 300, height: 30 }
    );
});

test('computeIconCollapsedBounds shrinks to a square at the top-left corner', () => {
    assert.deepEqual(
        computeIconCollapsedBounds({ x: 12, y: 34, width: 360, height: 500 }, 44),
        { x: 12, y: 34, width: 44, height: 44 }
    );
});

test('computeIconCollapsedBounds never grows a smaller window', () => {
    assert.deepEqual(
        computeIconCollapsedBounds({ x: 0, y: 0, width: 300, height: 30 }, 44),
        { x: 0, y: 0, width: 30, height: 30 }
    );
});

test('computeIconCollapsedBounds floors the size at 1px', () => {
    assert.deepEqual(
        computeIconCollapsedBounds({ x: 5, y: 6, width: 10, height: 10 }, 0),
        { x: 5, y: 6, width: 1, height: 1 }
    );
});

test('computeExpandedBounds restores the saved size at the current position', () => {
    assert.deepEqual(
        computeExpandedBounds(
            { x: 100, y: 200, width: 360, height: 44 },
            { width: 360, height: 500 },
            { x: 0, y: 0, width: 1920, height: 1040 },
            CONSTANTS
        ),
        { x: 100, y: 200, width: 360, height: 500 }
    );
});

test('computeExpandedBounds floors the height at MIN_FLOATING_HEIGHT without a saved size', () => {
    assert.deepEqual(
        computeExpandedBounds(
            { x: 50, y: 60, width: 360, height: 44 },
            null,
            { x: 0, y: 0, width: 1920, height: 1040 },
            CONSTANTS
        ),
        { x: 50, y: 60, width: 360, height: 320 }
    );
});

test('computeExpandedBounds nudges the window back inside the work area', () => {
    // Strip dragged into the very bottom-right corner: the restored window
    // must be pulled up/left so it stays fully on screen.
    assert.deepEqual(
        computeExpandedBounds(
            { x: 1740, y: 1010, width: 360, height: 44 },
            { width: 360, height: 500 },
            { x: 0, y: 0, width: 1920, height: 1040 },
            CONSTANTS
        ),
        { x: 1560, y: 540, width: 360, height: 500 }
    );
});

test('computeExpandedBounds clamps sizes larger than the work area', () => {
    assert.deepEqual(
        computeExpandedBounds(
            { x: 0, y: 0, width: 360, height: 44 },
            { width: 3000, height: 2000 },
            { x: 0, y: 0, width: 1920, height: 1040 },
            CONSTANTS
        ),
        { x: 0, y: 0, width: 1920, height: 1040 }
    );
});
