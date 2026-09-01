const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { isPathInsideDirectory } = require('../src/main/image-path-policy.js');

test('isPathInsideDirectory accepts files directly inside the images directory', () => {
    const imagesDir = 'C:/Users/Test/AppData/notes/images';
    const filePath = path.join(imagesDir, '2026-01-01.png');

    assert.equal(isPathInsideDirectory(filePath, imagesDir), true);
});

test('isPathInsideDirectory rejects path traversal outside the images directory', () => {
    const imagesDir = 'C:/Users/Test/AppData/notes/images';
    const filePath = 'C:/Users/Test/AppData/notes/secret.html';

    assert.equal(isPathInsideDirectory(filePath, imagesDir), false);
    assert.equal(
        isPathInsideDirectory(path.join(imagesDir, '..', 'settings.json'), imagesDir),
        false
    );
});