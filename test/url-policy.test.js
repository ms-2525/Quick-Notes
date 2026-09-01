const assert = require('node:assert/strict');
const test = require('node:test');
const { isAllowedExternalUrl } = require('../src/main/url-policy.js');

test('isAllowedExternalUrl accepts http and https links', () => {
    assert.equal(isAllowedExternalUrl('https://example.com/docs'), true);
    assert.equal(isAllowedExternalUrl('http://localhost:3000'), true);
});

test('isAllowedExternalUrl blocks file, javascript, and malformed URLs', () => {
    assert.equal(isAllowedExternalUrl('file:///C:/secret.txt'), false);
    assert.equal(isAllowedExternalUrl('javascript:alert(1)'), false);
    assert.equal(isAllowedExternalUrl('not-a-url'), false);
    assert.equal(isAllowedExternalUrl(''), false);
    assert.equal(isAllowedExternalUrl(null), false);
});