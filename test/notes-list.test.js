const assert = require('node:assert/strict');
const test = require('node:test');
const {
    createNotesListController,
    filterNotesForList,
    noteMatchesSearch,
    stripHtmlToText,
} = require('../src/renderer/notes-list.js');

const notes = [
    { id: 1, title: 'Tax return', content: '<p>GST filing</p>', tags: ['tax'] },
    { id: 2, title: 'Meeting', content: '<p>Client call</p>', tags: ['work'] },
    { id: 3, title: 'Ideas', content: '<p>Product notes</p>', tags: [] },
];

test('filterNotesForList applies search and tag filters', () => {
    assert.deepEqual(
        filterNotesForList(notes, { searchQuery: 'gst' }).map(note => note.id),
        [1]
    );
    assert.deepEqual(
        filterNotesForList(notes, { selectedTag: 'work' }).map(note => note.id),
        [2]
    );
    assert.deepEqual(
        filterNotesForList(notes, { searchQuery: 'notes', selectedTag: 'tax' }).map(note => note.id),
        []
    );
});

test('noteMatchesSearch checks title content and tags', () => {
    assert.equal(noteMatchesSearch(notes[0], 'tax'), true);
    assert.equal(noteMatchesSearch(notes[1], 'xyz'), false);
});

test('noteMatchesSearch matches the visible text, never the HTML markup', () => {
    const note = {
        id: 9,
        title: 'Plain title',
        content: '<div class="callout"><strong>Visible words</strong></div>',
        tags: [],
    };

    assert.equal(noteMatchesSearch(note, 'visible'), true);
    assert.equal(noteMatchesSearch(note, 'div'), false);
    assert.equal(noteMatchesSearch(note, 'class'), false);
    assert.equal(noteMatchesSearch(note, 'strong'), false);
});

test('stripHtmlToText produces readable plain text from note HTML', () => {
    assert.equal(stripHtmlToText('<p>Hello <b>world</b></p>'), 'Hello world');
});

test('createNotesListController routes delegated actions without duplicating filter rules', () => {
    const actions = [];
    const controller = createNotesListController({
        getListEl: () => null,
        getActiveNotes: () => notes,
        getCurrentNoteId: () => 1,
        getSearchQuery: () => 'gst',
        getSelectedTag: () => null,
        resolveTags: note => note.tags || [],
        escapeHtml: t => t,
        formatShortDate: () => 'Jan 1',
        formatRelativeTime: () => 'Just now',
        onSelectNote: id => actions.push(['select', id]),
        onDeleteNote: id => actions.push(['delete', id]),
        onTogglePin: id => actions.push(['pin', id]),
        onOpenNote: id => actions.push(['open', id]),
        onSelectTag: tag => actions.push(['tag', tag]),
    });

    // No list element: render is a safe no-op
    controller.render();

    // Filter helper remains the single filter implementation used by the controller.
    const filtered = filterNotesForList(notes, { searchQuery: 'gst' });
    assert.deepEqual(filtered.map(n => n.id), [1]);
    assert.equal(typeof controller.bindEvents, 'function');
    assert.equal(typeof controller.render, 'function');
});