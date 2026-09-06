const assert = require('node:assert/strict');
const test = require('node:test');
const {
    escapeHtml,
    formatDateTimeStamp,
    formatRelativeTime,
    isNoteDeleted,
    normalizeNoteRecord,
    sortActiveNotes,
} = require('../src/renderer/utils.js');

test('relative time uses stable short buckets', () => {
    const now = new Date('2026-06-26T10:00:50.000Z');
    assert.equal(formatRelativeTime('2026-06-26T10:00:49.000Z', now), 'Just now');
    assert.equal(formatRelativeTime('2026-06-26T10:00:21.000Z', now), '20 sec ago');
    assert.equal(formatRelativeTime('2026-06-26T09:55:00.000Z', now), '5 min ago');
});

test('active notes are filtered, pinned first, then newest first', () => {
    const notes = [
        { id: 1, updatedAt: '2026-06-20T00:00:00Z' },
        { id: 2, pinned: true, updatedAt: '2026-06-19T00:00:00Z' },
        { id: 3, deletedAt: '2026-06-21T00:00:00Z' },
        { id: 4, updatedAt: '2026-06-22T00:00:00Z' }
    ];
    assert.deepEqual(sortActiveNotes(notes).map(note => note.id), [2, 4, 1]);
    assert.equal(isNoteDeleted(notes[2]), true);
});

test('formatDateTimeStamp uses a stable month-day-year clock format', () => {
    const stamp = formatDateTimeStamp(new Date(2026, 5, 26, 15, 4, 0));
    assert.equal(stamp, '26 Jun 26, 3:04 pm');
});

test('escapeHtml neutralizes attribute-sensitive characters', () => {
    assert.equal(escapeHtml('A & "B" <C>'), 'A &amp; &quot;B&quot; &lt;C&gt;');
    assert.equal(escapeHtml(''), '');
});

test('loaded note normalization preserves stored tags', () => {
    const normalized = normalizeNoteRecord({
        id: '12',
        title: 'Tagged',
        content: '<p>Hello</p>',
        createdAt: '2026-06-26T00:00:00.000Z',
        updatedAt: '2026-06-26T01:00:00.000Z',
        tags: ['tax', ' audit ', '', 42, 'extra', 'fourth']
    }, 0, '2026-06-26T02:00:00.000Z');

    assert.equal(normalized.id, 12);
    // Normalisation is hygiene only — the max-3 RULE is enforced at the
    // tags boundary (limitTags) and when writing the file, not here.
    assert.deepEqual(normalized.tags, ['tax', 'audit', 'extra', 'fourth']);
});
