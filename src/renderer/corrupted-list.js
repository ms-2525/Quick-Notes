/**
 * Corrupted-notes recovery list (Settings → Note recovery): DOM rendering +
 * delegated restore. Loading and restoring are injected so this module stays
 * free of IPC — same shape as the trash list controller.
 *
 * Chrome: the rows keep the Settings-card skin (`.corrupted-item`,
 * `.setting-btn`) — they must NOT be restyled into the notes/trash list skin.
 * A load failure still paints a visible empty state instead of leaving a
 * stale or blank list (unlike trash, where the old rows simply stay).
 */

/**
 * Human-readable file size for corrupted recovery rows.
 */
function formatByteSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size < 0) {
        return '';
    }
    if (size < 1024) {
        return `${size} B`;
    }
    if (size < 1024 * 1024) {
        return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * One-line summary under the filename: "size · recoverability". A file the
 * repository could not salvage names the reason instead of "Can restore".
 */
function describeCorruptedEntry(entry) {
    if (!entry || typeof entry !== 'object') {
        return '';
    }
    const sizeText = formatByteSize(entry.size);
    const recoverable = entry?.recovered !== false;
    return [
        sizeText,
        recoverable ? 'Can restore' : (entry?.error || 'Cannot restore'),
    ].filter(Boolean).join(' · ');
}

/** A row offers its Restore button only for files that can come back. */
function isCorruptedEntryRestorable(entry) {
    return entry?.recovered !== false && Boolean(entry?.filename);
}

function buildCorruptedListItem(entry) {
    const row = document.createElement('div');
    row.className = 'corrupted-item';
    row.dataset.filename = entry.filename || '';

    const meta = document.createElement('div');
    meta.className = 'corrupted-item-meta';

    const name = document.createElement('div');
    name.className = 'corrupted-item-name';
    name.textContent = entry.filename || 'Unknown file';
    name.title = entry.filename || '';

    const detail = document.createElement('div');
    detail.className = 'corrupted-item-detail';
    detail.textContent = describeCorruptedEntry(entry);

    const recoverable = entry.recovered !== false;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'setting-btn';
    button.dataset.corruptedAction = 'restore';
    button.textContent = 'Restore';
    button.disabled = !isCorruptedEntryRestorable(entry);
    button.dataset.tooltip = recoverable
        ? 'Restore this note into your notes list'
        : 'This file cannot be restored automatically';

    meta.appendChild(name);
    meta.appendChild(detail);

    row.appendChild(meta);
    row.appendChild(button);
    return row;
}

function createCorruptedListController({
    getListEl,
    loadCorruptedNotes,
    hasLoadCorrupted,
    restoreCorruptedNote,
    onRestored,
    onRestoreError,
    onLoadError,
}) {
    function paintEmptyState(listEl, text) {
        listEl.innerHTML = '';
        const empty = document.createElement('div');
        empty.className = 'corrupted-empty';
        empty.textContent = text;
        listEl.appendChild(empty);
    }

    async function render() {
        const listEl = getListEl?.();
        if (!listEl) {
            return;
        }

        try {
            if (!hasLoadCorrupted?.()) {
                paintEmptyState(listEl, 'Recovery unavailable (app bridge not loaded)');
                return;
            }

            const entries = await loadCorruptedNotes();
            const list = Array.isArray(entries) ? entries : [];

            if (list.length === 0) {
                paintEmptyState(listEl, 'No corrupted notes');
                return;
            }

            const fragment = document.createDocumentFragment();
            list.forEach(entry => {
                fragment.appendChild(buildCorruptedListItem(entry));
            });
            listEl.innerHTML = '';
            listEl.appendChild(fragment);
        } catch (error) {
            onLoadError?.(error);
            paintEmptyState(listEl, 'Could not load corrupted notes list');
        }
    }

    /** Re-enable the row's Restore button after a genuine restore failure. */
    function resetRestoreButton(button) {
        if (button) {
            button.disabled = false;
            button.textContent = 'Restore';
        }
    }

    async function restore(filename, button) {
        if (!filename || !restoreCorruptedNote) {
            return;
        }
        if (button) {
            button.disabled = true;
            button.textContent = 'Restoring...';
        }

        let result;
        try {
            result = await restoreCorruptedNote(filename);
        } catch (error) {
            onRestoreError?.(error);
            resetRestoreButton(button);
            return;
        }
        if (!result?.success) {
            onRestoreError?.(new Error(result?.error || 'Restore failed'));
            resetRestoreButton(button);
            return;
        }

        // The file is already restored. Anything that fails from here on is a
        // UI refresh problem, never a restore failure: the button stays
        // disabled (the row is gone) and the list still repaints.
        try {
            // Same order as before the extraction: reload the notes (and
            // toast the success) first, then refresh the recovery list.
            await onRestored?.(result);
        } catch (error) {
            console.warn('Note restored, but the post-restore refresh failed:', error);
        }
        await render();
    }

    function bindEvents(on) {
        const listEl = getListEl?.();
        if (!listEl) {
            return;
        }

        on(listEl, 'click', event => {
            const button = event.target.closest('[data-corrupted-action="restore"]');
            if (!button || !listEl.contains(button)) {
                return;
            }
            const filename = button.closest('.corrupted-item')?.dataset?.filename;
            if (!filename) {
                return;
            }
            // Returned (not void) so the flow is awaitable; the DOM ignores
            // event-handler return values. restore() never rejects — failures
            // are reported through onRestoreError.
            return restore(filename, button);
        });
    }

    return {
        bindEvents,
        render,
    };
}

module.exports = {
    buildCorruptedListItem,
    createCorruptedListController,
    describeCorruptedEntry,
    formatByteSize,
    isCorruptedEntryRestorable,
};
