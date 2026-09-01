const assert = require('node:assert/strict');
const test = require('node:test');
const {
    addTagToList,
    collectAllTags,
    createTagsController,
    extractTagsFromContent,
    limitTags,
    resolveNoteTags,
    sanitizeTagName,
    seedNoteTagsMap,
    toggleTagMembership,
} = require('../src/renderer/tags.js');

test('sanitizeTagName lowercases and strips invalid characters', () => {
    assert.equal(sanitizeTagName('  Tax_Return!  '), 'tax_return');
    assert.equal(sanitizeTagName('Work-2024'), 'work-2024');
    assert.equal(sanitizeTagName('###'), '');
    assert.equal(sanitizeTagName(null), '');
});

test('extractTagsFromContent finds hashtags and caps at max', () => {
    assert.deepEqual(
        extractTagsFromContent('<p>See #Tax and #work and #tax again</p>', 3),
        ['tax', 'work']
    );
    assert.deepEqual(
        extractTagsFromContent('<p>#a #b #c #d</p>', 3),
        ['a', 'b', 'c']
    );
    assert.deepEqual(extractTagsFromContent('', 3), []);
});

test('resolveNoteTags prefers stored tags over content', () => {
    const noteTags = { 1: ['stored'] };
    assert.deepEqual(
        resolveNoteTags(noteTags, 1, '<p>#content</p>', 3),
        ['stored']
    );
    assert.deepEqual(
        resolveNoteTags(noteTags, 2, '<p>#content</p>', 3),
        ['content']
    );
});

test('toggleTagMembership respects max of three', () => {
    assert.deepEqual(toggleTagMembership(['a', 'b'], 'c', 3), {
        tags: ['a', 'b', 'c'],
        changed: true,
    });
    assert.deepEqual(toggleTagMembership(['a', 'b', 'c'], 'd', 3), {
        tags: ['a', 'b', 'c'],
        changed: false,
    });
    assert.deepEqual(toggleTagMembership(['a', 'b', 'c'], 'b', 3), {
        tags: ['a', 'c'],
        changed: true,
    });
});

test('addTagToList sanitises and reports reasons', () => {
    assert.equal(addTagToList(['a'], '  New!  ', 3).changed, true);
    assert.deepEqual(addTagToList(['a'], '  New!  ', 3).tags, ['a', 'new']);
    assert.equal(addTagToList(['a', 'b', 'c'], 'd', 3).reason, 'at-limit');
    assert.equal(addTagToList(['a'], 'a', 3).reason, 'duplicate');
    assert.equal(addTagToList(['a'], '!!!', 3).reason, 'empty');
});

test('collectAllTags merges stored and content tags for active notes only', () => {
    const notes = [
        { id: 1, content: '<p>#frombody</p>', deletedAt: null },
        { id: 2, content: '', deletedAt: null },
        { id: 3, content: '<p>#gone</p>', deletedAt: '2020-01-01' },
    ];
    const noteTags = {
        2: ['stored'],
        3: ['trashed'],
    };
    assert.deepEqual(
        collectAllTags(notes, noteTags, note => Boolean(note.deletedAt), 3),
        ['frombody', 'stored']
    );
});

test('seedNoteTagsMap limits to max tags', () => {
    assert.deepEqual(
        seedNoteTagsMap([{ id: 9, tags: ['a', 'b', 'c', 'd'] }], 3),
        { 9: ['a', 'b', 'c'] }
    );
});

test('limitTags dedupes and caps', () => {
    assert.deepEqual(limitTags(['A', 'a', 'b', 'c', 'd'], 3), ['a', 'b', 'c']);
});

test('createTagsController persists through markDirtyAndFlush not a side path', async () => {
    const noteTags = {};
    let selectedTag = null;
    const note = { id: 42, tags: [], content: '', updatedAt: 'old' };
    const flushCalls = [];

    const controller = createTagsController({
        maxTags: 3,
        escapeHtml: text => String(text),
        getDom: () => ({}),
        getNoteTags: () => noteTags,
        setNoteTagList: (id, tags) => {
            noteTags[id] = tags;
        },
        getSelectedTag: () => selectedTag,
        setSelectedTag: tag => {
            selectedTag = tag;
        },
        getCurrentNote: () => note,
        getNotes: () => [note],
        isNoteDeleted: () => false,
        onNotesListChanged: () => {},
        markDirtyAndFlush: async noteId => {
            flushCalls.push(noteId);
            return true;
        },
        onPersistError: () => {
            throw new Error('should not error');
        },
        closeColorPopup: () => {},
    });

    await controller.toggleTagForCurrentNote('work');
    assert.deepEqual(noteTags[42], ['work']);
    assert.deepEqual(note.tags, ['work']);
    assert.deepEqual(flushCalls, [42]);
    assert.notEqual(note.updatedAt, 'old');
});
