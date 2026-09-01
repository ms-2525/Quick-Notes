const assert = require('node:assert/strict');
const test = require('node:test');
const {
    MARKDOWN_SHORTCUTS,
    getMarkdownInputRulePatterns,
    matchMarkdownSpaceShortcut,
} = require('../src/editor/markdown-shortcuts.js');

test('markdown shortcuts cover bullet, ordered, task, rule, and heading triggers', () => {
    assert.deepEqual(
        MARKDOWN_SHORTCUTS.map(shortcut => shortcut.id),
        ['bulletList', 'orderedList', 'taskList', 'horizontalRule', 'heading']
    );
});

test('matchMarkdownSpaceShortcut recognizes bullet and ordered list prefixes', () => {
    assert.equal(matchMarkdownSpaceShortcut('-')?.id, 'bulletList');
    assert.equal(matchMarkdownSpaceShortcut('-')?.match[1], undefined);
    assert.equal(matchMarkdownSpaceShortcut('3.')?.id, 'orderedList');
    assert.equal(matchMarkdownSpaceShortcut('3.')?.match[1], '3');
});

test('matchMarkdownSpaceShortcut recognizes task items and headings', () => {
    assert.equal(matchMarkdownSpaceShortcut('[x]')?.id, 'taskList');
    assert.equal(matchMarkdownSpaceShortcut('[x]')?.match[1], 'x');
    assert.equal(matchMarkdownSpaceShortcut('##')?.id, 'heading');
    assert.equal(matchMarkdownSpaceShortcut('##')?.match[1], '##');
    assert.equal(matchMarkdownSpaceShortcut('---')?.id, 'horizontalRule');
});

test('the divider shortcut accepts the em-dash form Typography leaves behind', () => {
    // Typography rewrites `--` into `—` while typing, so by the time Space
    // is pressed the paragraph contains `—-`, not `---`. Both forms (and
    // only those forms) must convert.
    assert.equal(matchMarkdownSpaceShortcut('—-')?.id, 'horizontalRule');
    assert.equal(matchMarkdownSpaceShortcut('---')?.id, 'horizontalRule');
    // Two dashes are just an em dash — never a divider.
    assert.equal(matchMarkdownSpaceShortcut('—'), null);
    assert.equal(matchMarkdownSpaceShortcut('--'), null);
    // Dashes mid-sentence never convert.
    assert.equal(matchMarkdownSpaceShortcut('Price---'), null);
    assert.equal(matchMarkdownSpaceShortcut('Price—-'), null);
    // Four dashes (autocorrected to two em dashes) never convert.
    assert.equal(matchMarkdownSpaceShortcut('——'), null);
});

test('input rule patterns align with space-key patterns', () => {
    const inputPatterns = getMarkdownInputRulePatterns();
    assert.equal(inputPatterns.length, MARKDOWN_SHORTCUTS.length);
    assert.match(String(inputPatterns[0]), /\\s\$/);
});