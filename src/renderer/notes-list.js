/**
 * Notes sidebar list: pure filter helpers + DOM controller.
 * Filter rules stay here; app injects note actions (select/pin/delete/open).
 */

function normalizeSearchQuery(query) {
    return typeof query === 'string' ? query.trim().toLowerCase() : '';
}

function noteMatchesSearch(note, query) {
    const normalized = normalizeSearchQuery(query);
    if (!normalized) {
        return true;
    }

    const title = (note?.title || '').toLowerCase();
    const content = stripHtmlToText(note?.content || '').toLowerCase();
    const tags = Array.isArray(note?.tags) ? note.tags.join(' ').toLowerCase() : '';
    return title.includes(normalized) || content.includes(normalized) || tags.includes(normalized);
}

function noteMatchesTag(note, selectedTag) {
    if (!selectedTag) {
        return true;
    }
    return Array.isArray(note?.tags) && note.tags.includes(selectedTag);
}

function filterNotesForList(notes, { searchQuery = '', selectedTag = null } = {}) {
    return (notes || []).filter(
        note => noteMatchesSearch(note, searchQuery) && noteMatchesTag(note, selectedTag)
    );
}

function stripHtmlToText(html) {
    if (!html) {
        return '';
    }
    return String(html)
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const OPEN_NOTE_ICON_SVG =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M14 3h7v7h-2V6.41l-9.29 9.3-1.42-1.42 9.3-9.29H14V3zM5 13v6h14v-6h2v6c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2v-6h2z"/></svg>';

/**
 * Build one note row element (no listeners — use delegated actions).
 */
function buildNoteListItem(note, {
    currentNoteId,
    escapeHtml,
    formatShortDate,
    formatRelativeTime,
    resolveTags,
}) {
    const item = document.createElement('li');
    item.className = 'note-item';
    item.dataset.noteId = String(note.id);
    item.tabIndex = 0;
    if (note.pinned) {
        item.classList.add('pinned');
    }
    if (note.id === currentNoteId) {
        item.classList.add('active');
    }

    const main = document.createElement('div');
    main.className = 'note-item-main';

    const name = document.createElement('div');
    name.className = 'note-item-name';
    name.textContent = note.title || 'Untitled';

    const charCount = stripHtmlToText(note.content || '').length;
    const createdStr = formatShortDate(note.createdAt);
    const updatedStr = formatRelativeTime(note.updatedAt);
    const tags = Array.isArray(note.tags) && note.tags.length > 0
        ? note.tags
        : (resolveTags ? resolveTags(note) : []);

    const meta = document.createElement('div');
    meta.className = 'note-item-meta';
    meta.innerHTML = `
            <div class="note-meta-row">
                <span title="Created"><span class="note-meta-label">Created:</span>${createdStr}</span>
                <span title="Updated"><span class="note-meta-label">Updated:</span>${updatedStr}</span>
                <span>${charCount} chars</span>
            </div>
            ${tags.length > 0 ? `<div class="note-item-tags">${tags.map(t => `<span class="note-tag" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        `;

    const deleteButton = document.createElement('button');
    deleteButton.className = 'note-delete-btn';
    deleteButton.dataset.noteAction = 'delete';
    deleteButton.innerHTML = '&times;';
    deleteButton.dataset.tooltip = 'Delete note';
    deleteButton.setAttribute('aria-label', 'Delete note');

    const pinButton = document.createElement('button');
    pinButton.className = 'note-pin-btn';
    pinButton.dataset.noteAction = 'pin';
    pinButton.innerHTML = note.pinned ? '★' : '☆';
    pinButton.dataset.tooltip = note.pinned ? 'Unpin note' : 'Pin note';
    pinButton.setAttribute('aria-label', pinButton.dataset.tooltip);

    const openButton = document.createElement('button');
    openButton.className = 'note-export-btn';
    openButton.dataset.noteAction = 'open';
    openButton.innerHTML = OPEN_NOTE_ICON_SVG;
    openButton.dataset.tooltip = 'Open HTML file in browser';
    openButton.setAttribute('aria-label', 'Open HTML file in browser');

    const actions = document.createElement('div');
    actions.className = 'note-item-actions';
    actions.appendChild(pinButton);
    actions.appendChild(openButton);
    actions.appendChild(deleteButton);

    main.appendChild(name);
    main.appendChild(meta);
    item.appendChild(main);
    item.appendChild(actions);
    return item;
}

function createNotesListController({
    getListEl,
    getCountEl,
    getActiveNotes,
    getCurrentNoteId,
    getSearchQuery,
    getSelectedTag,
    resolveTags,
    escapeHtml,
    formatShortDate,
    formatRelativeTime,
    onSelectNote,
    onDeleteNote,
    onTogglePin,
    onOpenNote,
    onSelectTag,
    onAfterRender,
}) {
    /**
     * Id of the active note the list last scrolled to. Re-renders that keep
     * the same active note (relative-time refresh, title keystrokes, saves)
     * must not re-scroll — only a real note switch moves the list.
     */
    let lastScrolledActiveId = null;

    function render() {
        const listEl = getListEl?.();
        if (!listEl) {
            return;
        }

        const fragment = document.createDocumentFragment();
        const activeNotes = getActiveNotes() || [];
        const notesWithTags = activeNotes.map(note => ({
            ...note,
            tags: resolveTags ? resolveTags(note) : (note.tags || []),
        }));
        const searchQuery = getSearchQuery?.() || '';
        const selectedTag = getSelectedTag?.() ?? null;
        const filteredNotes = filterNotesForList(notesWithTags, {
            searchQuery,
            selectedTag,
        });

        if (filteredNotes.length === 0) {
            const emptyState = document.createElement('div');
            emptyState.className = 'notes-empty';
            emptyState.textContent = (searchQuery || selectedTag)
                ? 'No search results'
                : 'No notes - Press Ctrl+N or click + New';
            fragment.appendChild(emptyState);
        }

        const currentNoteId = getCurrentNoteId?.();
        filteredNotes.forEach(note => {
            fragment.appendChild(
                buildNoteListItem(note, {
                    currentNoteId,
                    escapeHtml,
                    formatShortDate,
                    formatRelativeTime,
                    resolveTags,
                })
            );
        });

        listEl.innerHTML = '';
        listEl.appendChild(fragment);

        const countEl = getCountEl?.();
        if (countEl) {
            countEl.textContent = String(activeNotes.length);
        }

        const activeItem = listEl.querySelector('.note-item.active');
        if (activeItem) {
            const activeNoteId = Number(activeItem.dataset.noteId);
            if (activeNoteId !== lastScrolledActiveId) {
                activeItem.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                lastScrolledActiveId = activeNoteId;
            }
        }

        onAfterRender?.();
    }

    function bindEvents(on) {
        const listEl = getListEl?.();
        if (!listEl) {
            return;
        }

        on(listEl, 'click', e => {
            const tagEl = e.target.closest('.note-tag');
            if (tagEl) {
                e.stopPropagation();
                onSelectTag?.(tagEl.dataset.tag);
                return;
            }

            const item = e.target.closest('.note-item');
            if (!item) {
                return;
            }
            const noteId = Number(item.dataset.noteId);
            const action = e.target.closest('[data-note-action]')?.dataset.noteAction;
            if (action === 'delete') {
                void onDeleteNote?.(noteId, e);
            } else if (action === 'pin') {
                void onTogglePin?.(noteId, e);
            } else if (action === 'open') {
                e.stopPropagation();
                void onOpenNote?.(noteId);
            } else {
                void onSelectNote?.(noteId);
            }
        });

        on(listEl, 'keydown', event => {
            if (event.key !== 'Enter') {
                return;
            }
            const item = event.target.closest('.note-item');
            if (item) {
                void onSelectNote?.(Number(item.dataset.noteId));
            }
        });
    }

    return {
        bindEvents,
        render,
    };
}

module.exports = {
    buildNoteListItem,
    createNotesListController,
    filterNotesForList,
    normalizeSearchQuery,
    noteMatchesSearch,
    noteMatchesTag,
    stripHtmlToText,
};
