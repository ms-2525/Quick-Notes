const assert = require('node:assert/strict');
const test = require('node:test');
const {
    canPersistFloatingPosition,
    computeResizeBounds,
    isWindowVisibleOnDisplays,
    resolveInitialWindowBounds,
    resolveStrandedWindowBounds,
} = require('../src/main/window-bounds.js');

const constants = {
    FLOATING_WIDTH: 360,
    FLOATING_HEIGHT: 500,
    MIN_FLOATING_WIDTH: 240,
    MIN_FLOATING_HEIGHT: 320,
};

const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }];
const primaryWorkArea = displays[0].workArea;

test('isWindowVisibleOnDisplays accepts windows that remain mostly on-screen', () => {
    assert.equal(
        isWindowVisibleOnDisplays({ x: 100, y: 100, width: 360, height: 500 }, displays, 30),
        true
    );
});

test('isWindowVisibleOnDisplays rejects windows that are fully off-screen', () => {
    assert.equal(
        isWindowVisibleOnDisplays({ x: -2000, y: 100, width: 360, height: 500 }, displays, 30),
        false
    );
});

test('resolveInitialWindowBounds keeps saved coordinates when visible', () => {
    assert.deepEqual(
        resolveInitialWindowBounds(
            { defaultWindowWidth: 400, defaultWindowHeight: 450, windowX: 200, windowY: 150 },
            primaryWorkArea,
            displays,
            constants
        ),
        { x: 200, y: 150, width: 400, height: 450 }
    );
});

test('resolveInitialWindowBounds recenters when saved coordinates are off-screen', () => {
    const bounds = resolveInitialWindowBounds(
        { defaultWindowWidth: 400, defaultWindowHeight: 450, windowX: -5000, windowY: 150 },
        primaryWorkArea,
        displays,
        constants
    );

    assert.equal(bounds.width, 400);
    assert.equal(bounds.height, 450);
    assert.equal(bounds.x, 760);
    assert.equal(bounds.y, 315);
});

test('computeResizeBounds clamps oversized requests and centers by default', () => {
    assert.deepEqual(
        computeResizeBounds({
            workArea: primaryWorkArea,
            width: 5000,
            height: 5000,
            constants,
        }),
        { x: 0, y: 0, width: 1920, height: 1080 }
    );
});

test('computeResizeBounds honors positional presets', () => {
    assert.deepEqual(
        computeResizeBounds({
            workArea: primaryWorkArea,
            width: 400,
            height: 300,
            position: 'bottom-right',
            constants,
        }),
        { x: 1520, y: 760, width: 400, height: 320 }
    );
});

test('computeResizeBounds keeps current position inside the work area', () => {
    assert.deepEqual(
        computeResizeBounds({
            workArea: primaryWorkArea,
            width: 800,
            height: 700,
            position: 'current',
            currentBounds: { x: 1700, y: 900, width: 200, height: 150 },
            constants,
        }),
        { x: 1120, y: 380, width: 800, height: 700 }
    );
});

test('resolveStrandedWindowBounds returns null when the window is visible on a display', () => {
    assert.equal(
        resolveStrandedWindowBounds(
            { x: 100, y: 100, width: 360, height: 500 },
            displays,
            primaryWorkArea
        ),
        null
    );
});

test('resolveStrandedWindowBounds returns null for partially visible windows', () => {
    // The right edge hangs 20px off-screen — inside the 30px margin.
    assert.equal(
        resolveStrandedWindowBounds(
            { x: 1580, y: 100, width: 360, height: 500 },
            displays,
            primaryWorkArea
        ),
        null
    );
});

test('resolveStrandedWindowBounds pulls a stranded window back, preserving its size', () => {
    assert.deepEqual(
        resolveStrandedWindowBounds(
            { x: 2400, y: 100, width: 360, height: 500 },
            displays,
            primaryWorkArea
        ),
        { x: 1560, y: 100, width: 360, height: 500 }
    );
});

test('resolveStrandedWindowBounds clamps an oversized window to the work-area origin', () => {
    // The window is larger than the work area: the corner is pinned to the
    // origin and the size is never changed.
    assert.deepEqual(
        resolveStrandedWindowBounds(
            { x: 2200, y: -1500, width: 2400, height: 1600 },
            displays,
            primaryWorkArea
        ),
        { x: 0, y: 0, width: 2400, height: 1600 }
    );
});

test('resolveStrandedWindowBounds honors a work area that does not start at 0,0', () => {
    const offsetWorkArea = { x: 100, y: 50, width: 1000, height: 700 };
    assert.deepEqual(
        resolveStrandedWindowBounds(
            { x: -2000, y: 200, width: 360, height: 500 },
            [{ workArea: offsetWorkArea }],
            offsetWorkArea
        ),
        { x: 100, y: 200, width: 360, height: 500 }
    );
});

test('resolveStrandedWindowBounds returns null without a fallback work area', () => {
    assert.equal(
        resolveStrandedWindowBounds(
            { x: 2400, y: 100, width: 360, height: 500 },
            displays,
            null
        ),
        null
    );
});
test('canPersistFloatingPosition refuses a docked or destroyed window', () => {
    // The debounced position save re-checks at fire time: a dock inside the
    // debounce window must never store AppBar bounds as the floating position.
    assert.equal(canPersistFloatingPosition({}), true);
    assert.equal(canPersistFloatingPosition({ hasWindow: true, isDocked: false, isDestroyed: false }), true);
    assert.equal(canPersistFloatingPosition({ isDocked: true }), false);
    assert.equal(canPersistFloatingPosition({ isDestroyed: true }), false);
    assert.equal(canPersistFloatingPosition({ hasWindow: false }), false);
});
