const test = require('node:test');
const assert = require('node:assert/strict');
const {
    createNoteHtml,
    extractNoteContentDiv,
    extractNoteId,
    extractNoteMeta,
    parseNoteHtml,
    sanitizeFilename
} = require('../src/main/note-format.js');

test('note HTML round trips metadata and nested content', () => {
    const note = {
        id: 42,
        title: 'A & B',
        content: '<div><p>Hello</p><div>Nested</div></div>',
        pinned: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        tags: ['one', 'two']
    };

    const html = createNoteHtml(note);
    const parsed = parseNoteHtml(html, 'A & B.html');

    assert.equal(extractNoteId(html), 42);
    assert.equal(parsed.success, true);
    assert.equal(parsed.note.id, note.id);
    assert.equal(parsed.note.title, note.title);
    assert.equal(parsed.note.content, note.content);
    assert.equal(parsed.note.pinned, true);
    assert.deepEqual(parsed.note.tags, note.tags);
    assert.match(html, /a \{ color: #6b9bcf; \}/);
    assert.doesNotMatch(html, /#6366f1/);
});

test('note parser keeps an intentionally empty note empty', () => {
    const parsed = parseNoteHtml(createNoteHtml({ id: 7, content: '' }), 'Empty.html');
    assert.equal(parsed.success, true);
    assert.equal(parsed.note.content, '');
});

test('note parser rejects non-empty files with no HTML structure', () => {
    const garbage = parseNoteHtml('just some words', 'garbage.html');
    assert.equal(garbage.success, false);
    assert.match(garbage.error, /HTML/i);
    assert.equal(parseNoteHtml('   \n  ', 'blank.html').success, false);
    assert.equal(parseNoteHtml('', 'empty-file.html').success, false);
});

test('note metadata escapes attribute-sensitive tag text', () => {
    const note = {
        id: 8,
        title: 'Quoted " title',
        content: '<p>Safe content</p>',
        tags: ['client "quoted"', 'tax & audit']
    };

    const html = createNoteHtml(note);
    const parsed = parseNoteHtml(html, 'Quoted title.html');

    assert.equal(parsed.success, true);
    assert.equal(parsed.note.title, note.title);
    assert.deepEqual(parsed.note.tags, note.tags);
});

test('sanitizeFilename removes Windows-invalid characters', () => {
    assert.equal(sanitizeFilename('A/B:C*D?'), 'A_B_C_D_.html');
    assert.equal(sanitizeFilename(''), 'Untitled.html');
});

test('parseNoteHtml recovers id from filename when metadata is missing', () => {
    const html = createNoteHtml({ id: 0, title: 'Legacy', content: '<p>Old</p>' });
    const withoutMeta = html.replace(/<meta name="note-id"[^>]*>/i, '');
    const parsed = parseNoteHtml(withoutMeta, '1700000000000.html');

    assert.equal(parsed.success, true);
    assert.equal(parsed.note.id, 1700000000000);
});

test('parseNoteHtml extracts deeply nested note-content HTML', () => {
    const note = {
        id: 99,
        title: 'Nested',
        content: '<div><p>Outer</p><div><span>Inner</span></div></div>',
    };
    const parsed = parseNoteHtml(createNoteHtml(note), 'Nested.html');

    assert.equal(parsed.success, true);
    assert.equal(parsed.note.content, note.content);
});

test('extractNoteId returns null for malformed metadata', () => {
    assert.equal(extractNoteId('<meta name="note-id" content="abc">'), null);
    assert.equal(extractNoteId(''), null);
});

test('extractNoteMeta and extractNoteContentDiv stage parsing work independently', () => {
    const html = createNoteHtml({
        id: 55,
        title: 'Staged',
        content: '<p>Body</p>',
        pinned: true,
        tags: ['a'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
    });

    const meta = extractNoteMeta(html);
    assert.equal(meta.id, 55);
    assert.equal(meta.pinned, 'true');
    assert.equal(meta.title, 'Staged');

    const { content, foundWrapper } = extractNoteContentDiv(html);
    assert.equal(foundWrapper, true);
    assert.equal(content, '<p>Body</p>');
});
