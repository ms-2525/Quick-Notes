const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAppBarRect } = require('../src/main/appbar-protocol.js');

test('parseAppBarRect converts shell coordinates to a rectangle', () => {
    assert.deepEqual(parseAppBarRect('Success|10|20|210|820'), {
        x: 10,
        y: 20,
        width: 200,
        height: 800
    });
});

test('parseAppBarRect rejects malformed and empty rectangles', () => {
    assert.throws(() => parseAppBarRect('Error'));
    assert.throws(() => parseAppBarRect('Success|10|20|10|820'));
});
