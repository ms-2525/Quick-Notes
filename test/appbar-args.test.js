const assert = require('node:assert/strict');
const test = require('node:test');
const {
    buildAppBarArgs,
    getPhysicalDisplayBounds,
    scaleDockWidthToPhysical,
} = require('../src/main/appbar-args.js');

const display = {
    scaleFactor: 1.5,
    bounds: { x: 100, y: 50, width: 1280, height: 720 },
};

test('scaleDockWidthToPhysical converts DIP width using display scale', () => {
    assert.equal(scaleDockWidthToPhysical(320, 1.5), 480);
});

test('getPhysicalDisplayBounds falls back to manual scaling without screen API', () => {
    assert.deepEqual(getPhysicalDisplayBounds(display, null), {
        x: 150,
        y: 75,
        width: 1920,
        height: 1080,
    });
});

test('buildAppBarArgs produces the PowerShell argument list', () => {
    assert.deepEqual(
        buildAppBarArgs(
            'register',
            { side: 'right', width: 320, handle: '12345', display },
            null
        ),
        [
            '-Action',
            'register',
            '-Side',
            'right',
            '-Width',
            '480',
            '-Handle',
            '12345',
            '-ScreenX',
            '150',
            '-ScreenY',
            '75',
            '-ScreenWidth',
            '1920',
            '-ScreenHeight',
            '1080',
        ]
    );
});