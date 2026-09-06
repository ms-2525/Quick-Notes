const assert = require('node:assert/strict');
const test = require('node:test');
const {
    normalizeEmptyHtml,
    sanitizeNoteTitle,
    titleCounterState,
} = require('../src/renderer/note-text.js');

const MAX_NOTE_TITLE_LENGTH = 120;
const TITLE_COUNTER_WARNING_RATIO = 0.8;

test('normalizeEmptyHtml clears every known empty placeholder form', () => {
    // The union of BOTH former lists (Tiptap adapter + renderer orchestrator),
    // including the renderer-only form <div><br/></div>.
    const emptyForms = [
        '',
        '<p></p>',
        '<p><br></p>',
        '<div><br></div>',
        '<div><br/></div>',
        '<br>',
        '<br/>',
        // Whitespace/case handling identical to both former implementations
        '   ',
        '<P></P>',
        '  <p><br></p>  ',
        '<br />',
        '<p> </p>',
    ];
    for (const form of emptyForms) {
        assert.equal(
            normalizeEmptyHtml(form),
            '',
            `expected empty: ${JSON.stringify(form)}`
        );
    }
    assert.equal(normalizeEmptyHtml(null), '');
    assert.equal(normalizeEmptyHtml(undefined), '');
});

test('normalizeEmptyHtml keeps real content untouched', () => {
    assert.equal(
        normalizeEmptyHtml('<p>Hello <b>world</b></p>'),
        '<p>Hello <b>world</b></p>'
    );
    assert.equal(normalizeEmptyHtml('<p>Notes</p>'), '<p>Notes</p>');
    // Deliberately NOT in the union list — neither former list treated it as
    // empty, so the shared rule must not either.
    assert.equal(normalizeEmptyHtml('<p><br/></p>'), '<p><br/></p>');
});

test('titleCounterState applies one load/type/save-proof threshold rule', () => {
    const max = MAX_NOTE_TITLE_LENGTH;
    const ratio = TITLE_COUNTER_WARNING_RATIO;
    assert.equal(titleCounterState(0, max, ratio), 'ok');
    assert.equal(titleCounterState(95, max, ratio), 'ok');
    assert.equal(titleCounterState(96, max, ratio), 'warning'); // exactly 80%
    assert.equal(titleCounterState(119, max, ratio), 'warning');
    // The historical fork: load showed error at max, typing showed warning.
    // One function means load, type, and save can never disagree again.
    assert.equal(titleCounterState(120, max, ratio), 'error');
    assert.equal(titleCounterState(130, max, ratio), 'error'); // typing may exceed max
});

test('sanitizeNoteTitle strips invalid filename characters and reports the count', () => {
    assert.deepEqual(sanitizeNoteTitle('Tax: Q1/2026 "final" <v2>?*|'), {
        nextTitle: 'Tax Q12026 final v2',
        strippedCount: 9,
    });
    assert.deepEqual(sanitizeNoteTitle('a\\b'), {
        nextTitle: 'ab',
        strippedCount: 1,
    });
    assert.deepEqual(sanitizeNoteTitle('Plain title'), {
        nextTitle: 'Plain title',
        strippedCount: 0,
    });
    assert.deepEqual(sanitizeNoteTitle(''), { nextTitle: '', strippedCount: 0 });
});
