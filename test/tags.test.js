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

test('resolveNoteTags reads tags off the note, with content fallback', () => {
    // note.tags is the single source of truth — there is no parallel map.
    const note = { id: 1, tags: ['stored'], content: '<p>#content</p>' };
    assert.deepEqual(resolveNoteTags(note, 3), ['stored']);

    // No stored tags: fall back to hashtags in the content.
    assert.deepEqual(resolveNoteTags({ id: 2, tags: [], content: '<p>#content</p>' }, 3), ['content']);
    assert.deepEqual(resolveNoteTags({ id: 3, content: '<p>#content</p>' }, 3), ['content']);
    assert.deepEqual(resolveNoteTags(null, 3), []);
});

test('resolveNoteTags caps oversized stored tags on read', () => {
    // A hand-edited file can carry more than the max; reads converge to the rule.
    assert.deepEqual(
        resolveNoteTags({ id: 4, tags: ['a', 'b', 'c', 'd'], content: '' }, 3),
        ['a', 'b', 'c']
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

test('collectAllTags merges note tags and content tags for active notes only', () => {
    const notes = [
        { id: 1, tags: [], content: '<p>#frombody</p>', deletedAt: null },
        { id: 2, tags: ['stored'], content: '', deletedAt: null },
        { id: 3, tags: ['trashed'], content: '<p>#gone</p>', deletedAt: '2020-01-01' },
    ];
    assert.deepEqual(
        collectAllTags(notes, note => Boolean(note.deletedAt), 3),
        ['frombody', 'stored']
    );
});

test('limitTags dedupes and caps', () => {
    assert.deepEqual(limitTags(['A', 'a', 'b', 'c', 'd'], 3), ['a', 'b', 'c']);
});

test('updateFilterIndicator refreshes the bottom-bar mini display from the current note', () => {
    let currentNote = { id: 1, tags: ['work'], content: '' };
    let selectedTag = null;
    const display = { innerHTML: '' };
    let filterActive = false;
    const button = {
        dataset: {},
        classList: {
            toggle: (name, on) => {
                if (name === 'filter-active') filterActive = !!on;
            },
        },
    };

    const controller = createTagsController({
        maxTags: 3,
        escapeHtml: text => String(text),
        getDom: () => ({ tagSelectorBtn: button, selectedTagsDisplay: display }),
        getSelectedTag: () => selectedTag,
        setSelectedTag: tag => {
            selectedTag = tag;
        },
        getCurrentNote: () => currentNote,
        getNotes: () => [currentNote],
        isNoteDeleted: () => false,
        onNotesListChanged: () => {},
        markDirtyAndFlush: async () => true,
        onPersistError: () => {},
        closeColorPopup: () => {},
    });

    // Startup / note switch: the dots and tooltip describe the current note.
    controller.updateFilterIndicator();
    assert.match(display.innerHTML, /mini-tag/);
    assert.equal(button.dataset.tooltip, 'Tags: #work');

    currentNote = { id: 2, tags: [], content: '' };
    controller.updateFilterIndicator();
    assert.equal(display.innerHTML, '');
    assert.equal(button.dataset.tooltip, 'Add tags (max 3)');

    // A selected tag filter must not freeze the mini display on the old note.
    selectedTag = 'tax';
    currentNote = { id: 3, tags: ['home'], content: '' };
    controller.updateFilterIndicator();
    assert.match(display.innerHTML, /mini-tag/);
    assert.equal(button.dataset.tooltip, 'Filter: #tax (click to manage tags)');
    assert.equal(filterActive, true);
});

test('createTagsController persists tags on the note through markDirtyAndFlush', async () => {
    let selectedTag = null;
    const note = { id: 42, tags: [], content: '', updatedAt: 'old' };
    const flushCalls = [];

    const controller = createTagsController({
        maxTags: 3,
        escapeHtml: text => String(text),
        getDom: () => ({}),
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

    // The tag lands on the note object itself — no parallel map exists.
    assert.deepEqual(note.tags, ['work']);
    assert.deepEqual(controller.resolveTags(note), ['work']);
    assert.deepEqual(flushCalls, [42]);
    assert.notEqual(note.updatedAt, 'old');
});
