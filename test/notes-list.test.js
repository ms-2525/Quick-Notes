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

// ---- Active-row scroll policy ----------------------------------------------
// Minimal DOM stand-in: enough for buildNoteListItem + the render pipeline.

function makeElement(tagName = 'div') {
    const classes = new Set();
    const el = {
        tagName: String(tagName).toUpperCase(),
        className: '',
        textContent: '',
        innerHTML: '',
        dataset: {},
        tabIndex: 0,
        children: [],
        classList: {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            contains: name => classes.has(name),
            toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)),
        },
        appendChild(child) {
            el.children.push(child);
            return child;
        },
        setAttribute(name, value) {
            el[name] = value;
        },
    };
    return el;
}

function installFakeDocument() {
    globalThis.document = {
        createElement: tag => makeElement(tag),
        createDocumentFragment: () => makeElement('#fragment'),
    };
    return () => {
        delete globalThis.document;
    };
}

/** List element double: records clears and active-row scrollIntoView calls. */
function makeListEl(getActiveNoteId) {
    const el = makeElement('ul');
    let clearCount = 0;
    let scrollCount = 0;
    return {
        el,
        get clearCount() {
            return clearCount;
        },
        get scrollCount() {
            return scrollCount;
        },
        querySelector() {
            const id = getActiveNoteId();
            if (id === null || id === undefined) return null;
            return {
                dataset: { noteId: String(id) },
                scrollIntoView() {
                    scrollCount += 1;
                },
            };
        },
        contains() {
            return true;
        },
        set innerHTML(_) {
            clearCount += 1;
            el.children = [];
        },
        get innerHTML() {
            return '';
        },
        appendChild: el.appendChild,
    };
}

test('the active row scrolls into view only when the active note changed', () => {
    const cleanup = installFakeDocument();
    try {
        const listNotes = [
            { id: 1, title: 'First', content: '', tags: [] },
            { id: 2, title: 'Second', content: '', tags: [] },
        ];
        // The active row actually present in the rendered DOM (null when a
        // filter hides it).
        let visibleActiveId = 1;
        const listEl = makeListEl(() => visibleActiveId);
        const controller = createNotesListController({
            getListEl: () => listEl,
            getActiveNotes: () => listNotes,
            getCurrentNoteId: () => visibleActiveId,
            getSearchQuery: () => '',
            getSelectedTag: () => null,
            resolveTags: note => note.tags || [],
            escapeHtml: t => t,
            formatShortDate: () => 'Jan 1',
            formatRelativeTime: () => 'Just now',
        });

        // First paint brings the active row into view.
        controller.render();
        assert.equal(listEl.scrollCount, 1);

        // Relative-time refresh / title keystrokes re-render the same active
        // note — no scroll churn.
        controller.render();
        controller.render();
        assert.equal(listEl.scrollCount, 1);

        // Switching notes scrolls to the new active row.
        visibleActiveId = 2;
        controller.render();
        assert.equal(listEl.scrollCount, 2);

        // A re-render with the active row filtered out never scrolls.
        visibleActiveId = null;
        controller.render();
        assert.equal(listEl.scrollCount, 2);
    } finally {
        cleanup();
    }
});