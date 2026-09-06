/**
 * Trash panel list: DOM rendering + delegated restore/delete/preview actions.
 * Loading trash notes from disk is injected so this module stays free of IPC.
 */

function sortDeletedNotes(notes, isNoteDeleted) {
    return (notes || [])
        .filter(note => isNoteDeleted(note))
        .sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
}

/**
 * Merge trash folder records into the in-memory notes array (mutates notes).
 * Returns the notes array for convenience.
 */
function mergeTrashNotesIntoState(notes, trashNotes) {
    const list = notes || [];
    (trashNotes || []).forEach(trashNote => {
        const existing = list.find(n => n.id === trashNote.id);
        if (existing) {
            existing.deletedAt = trashNote.deletedAt;
        } else {
            list.push(trashNote);
        }
    });
    return list;
}

function buildTrashListItem(note) {
    const item = document.createElement('div');
    item.className = 'trash-item';
    item.dataset.noteId = String(note.id);

    const title = document.createElement('div');
    title.className = 'trash-item-title';
    title.textContent = note.title || 'Untitled';

    const buttons = document.createElement('div');
    buttons.className = 'trash-item-actions';

    const restoreButton = document.createElement('button');
    restoreButton.className = 'trash-restore-btn';
    restoreButton.dataset.trashAction = 'restore';
    restoreButton.textContent = 'Restore';
    restoreButton.dataset.tooltip = 'Restore note';

    const deleteButton = document.createElement('button');
    deleteButton.className = 'trash-delete-btn';
    deleteButton.dataset.trashAction = 'delete';
    deleteButton.innerHTML = '&times;';
    deleteButton.dataset.tooltip = 'Permanently delete';
    deleteButton.setAttribute('aria-label', 'Permanently delete');

    buttons.appendChild(restoreButton);
    buttons.appendChild(deleteButton);
    item.appendChild(title);
    item.appendChild(buttons);
    return item;
}

function createTrashListController({
    getListEl,
    getNotes,
    isNoteDeleted,
    loadTrashNotes,
    onRestore,
    onPermanentDelete,
    onPreview,
    onLoadError,
}) {
    async function render() {
        const listEl = getListEl?.();
        if (!listEl) {
            return;
        }

        try {
            const trashNotes = await loadTrashNotes();
            mergeTrashNotesIntoState(getNotes(), trashNotes);

            const fragment = document.createDocumentFragment();
            const deletedNotes = sortDeletedNotes(getNotes(), isNoteDeleted);

            if (deletedNotes.length === 0) {
                const empty = document.createElement('div');
                empty.className = 'trash-empty';
                empty.textContent = 'Trash is empty';
                fragment.appendChild(empty);
            } else {
                deletedNotes.forEach(note => {
                    fragment.appendChild(buildTrashListItem(note));
                });
            }

            listEl.innerHTML = '';
            listEl.appendChild(fragment);
        } catch (error) {
            onLoadError?.(error);
        }
    }

    function bindEvents(on) {
        const listEl = getListEl?.();
        if (!listEl) {
            return;
        }

        on(listEl, 'click', event => {
            const item = event.target.closest('.trash-item');
            if (!item) {
                return;
            }
            const noteId = Number(item.dataset.noteId);
            const action = event.target.closest('[data-trash-action]')?.dataset.trashAction;
            if (action === 'restore') {
                void onRestore?.(noteId, event);
            } else if (action === 'delete') {
                void onPermanentDelete?.(noteId, event);
            } else {
                onPreview?.(noteId);
            }
        });
    }

    return {
        bindEvents,
        render,
    };
}

module.exports = {
    buildTrashListItem,
    createTrashListController,
    mergeTrashNotesIntoState,
    sortDeletedNotes,
};
