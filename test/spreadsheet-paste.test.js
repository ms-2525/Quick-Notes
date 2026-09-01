const assert = require('node:assert/strict');
const test = require('node:test');
const {
    buildTableHtmlFromPlainText,
    looksLikeSpreadsheetPlainText,
    normalizeClipboardText,
    parseSpreadsheetPlainText,
} = require('../src/editor/spreadsheet-paste.js');

test('normalizeClipboardText strips zero-width and non-breaking spaces', () => {
    assert.equal(normalizeClipboardText(' a\u00a0b\u200b '), 'a b');
});

test('parseSpreadsheetPlainText preserves trailing empty columns and rows', () => {
    const parsed = parseSpreadsheetPlainText('A\tB\t\n1\t\t\n');

    assert.deepEqual(parsed, {
        rows: 2,
        cols: 3,
        matrix: [
            ['A', 'B', ''],
            ['1', '', ''],
        ],
    });
});

test('looksLikeSpreadsheetPlainText detects tabular clipboard data', () => {
    assert.equal(looksLikeSpreadsheetPlainText('A\tB'), true);
    assert.equal(looksLikeSpreadsheetPlainText('A\nB'), true);
    assert.equal(looksLikeSpreadsheetPlainText('plain text'), false);
});

test('buildTableHtmlFromPlainText wraps each cell in a paragraph for TipTap', () => {
    const html = buildTableHtmlFromPlainText('Name\tAmount\nTax\t100');

    assert.match(html, /^<table><tbody><tr><td><p>Name<\/p><\/td><td><p>Amount<\/p><\/td><\/tr>/);
    assert.match(html, /<tr><td><p>Tax<\/p><\/td><td><p>100<\/p><\/td><\/tr><\/tbody><\/table>$/);
    assert.doesNotMatch(html, /<script/i);
});

test('buildTableHtmlFromPlainText escapes HTML in cell values', () => {
    const html = buildTableHtmlFromPlainText('<b>Total</b>\t1 & 2');
    assert.match(html, /<td><p>&lt;b&gt;Total&lt;\/b&gt;<\/p><\/td>/);
    assert.match(html, /<td><p>1 &amp; 2<\/p><\/td>/);
});