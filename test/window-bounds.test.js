const assert = require('node:assert/strict');
const test = require('node:test');
const {
    computeResizeBounds,
    isWindowVisibleOnDisplays,
    resolveInitialWindowBounds,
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