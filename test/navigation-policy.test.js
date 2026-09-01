const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const {
    fileUrlToPath,
    isAllowedAppNavigation,
} = require('../src/main/navigation-policy.js');

const entry = path.join('C:', 'Users', 'Test', 'QuickNotes', 'src', 'index.html');

test('fileUrlToPath converts Windows file URLs', () => {
    const url = pathToFileURL(entry).href;
    assert.equal(
        path.normalize(fileUrlToPath(url)).toLowerCase(),
        path.normalize(entry).toLowerCase()
    );
});

test('isAllowedAppNavigation accepts only the app entry file', () => {
    const entryUrl = pathToFileURL(entry).href;
    assert.equal(isAllowedAppNavigation(entryUrl, entry), true);
    assert.equal(isAllowedAppNavigation('https://example.com', entry), false);
    assert.equal(isAllowedAppNavigation('file:///C:/Windows/System32/calc.exe', entry), false);
    assert.equal(
        isAllowedAppNavigation(
            pathToFileURL(path.join(path.dirname(entry), 'other.html')).href,
            entry
        ),
        false
    );
});

test('isAllowedAppNavigation rejects empty or invalid inputs', () => {
    assert.equal(isAllowedAppNavigation('', entry), false);
    assert.equal(isAllowedAppNavigation(null, entry), false);
    assert.equal(isAllowedAppNavigation(pathToFileURL(entry).href, ''), false);
});
