const assert = require('node:assert/strict');
const test = require('node:test');
const {
    clampDockWidth,
    getDockedBounds,
    getFloatingBounds
} = require('../src/main/dock-layout.js');

const constants = {
    DEFAULT_DOCK_WIDTH: 320,
    MIN_DOCK_WIDTH_PX: 220,
    FLOATING_WIDTH: 700,
    FLOATING_HEIGHT: 600,
    MIN_FLOATING_WIDTH: 240,
    MIN_FLOATING_HEIGHT: 320
};

test('dock width is normalized to supported bounds', () => {
    assert.equal(clampDockWidth(100, constants), 220);
    assert.equal(clampDockWidth('450', constants), 450);
    assert.equal(clampDockWidth(1000, constants), 900);
});

test('floating and docked bounds remain inside the display work area', () => {
    const workArea = { x: 10, y: 20, width: 1000, height: 700 };
    assert.deepEqual(
        getFloatingBounds(workArea, { defaultWindowWidth: 2000, defaultWindowHeight: 100 }, constants),
        { x: 10, y: 210, width: 1000, height: 320 }
    );
    assert.deepEqual(
        getDockedBounds({ x: 710, y: 0, width: 300, height: 900 }, workArea),
        { x: 710, y: 20, width: 300, height: 700 }
    );
});
