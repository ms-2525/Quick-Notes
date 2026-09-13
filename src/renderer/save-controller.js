/**
 * Debounced, serialized note save queue.
 * Callers inject side-effect callbacks so this module stays free of DOM access.
 *
 * Dirty-during-save contract:
 * - Pending is claimed (cleared) before each write so concurrent edits re-mark dirty.
 * - The claimed id is passed to saveNote, so the write persists that exact note —
 *   never "whatever note is current" after a switch or a failed flush.
 * - After a write, if pending was re-set, another write runs before "saved".
 * - "saved" is only emitted when nothing is pending after the write(s).
 */

function createSaveController({
    debounceMs,
    getPendingNoteId,
    setPendingNoteId,
    saveNote,
    onSaving,
    onSaved,
    onUnsaved,
    onError,
}) {
    let saveTimer = null;
    let savePromise = Promise.resolve();

    function clearSaveTimer() {
        if (saveTimer) {
            clearTimeout(saveTimer);
            saveTimer = null;
        }
    }

    function enqueuePendingSave() {
        savePromise = savePromise
            .then(async () => {
                if (!getPendingNoteId()) {
                    return;
                }

                let wrote = false;
                while (getPendingNoteId()) {
                    const claimedId = getPendingNoteId();
                    // Claim dirty so edits during the write re-set pending.
                    setPendingNoteId(null);
                    onSaving?.();
                    try {
                        await saveNote(claimedId);
                        wrote = true;
                    } catch (error) {
                        // Restore only if the caller did not re-mark dirty meanwhile.
                        if (!getPendingNoteId()) {
                            setPendingNoteId(claimedId);
                        }
                        throw error;
                    }
                    // If getPendingNoteId() is set again, loop and write the newer content.
                }

                if (wrote) {
                    onSaved?.();
                }
            })
            .catch(error => {
                onUnsaved?.();
                onError?.(error);
            });
        return savePromise;
    }

    function scheduleDebouncedSave() {
        clearSaveTimer();
        saveTimer = setTimeout(() => {
            saveTimer = null;
            enqueuePendingSave();
        }, debounceMs);
    }

    async function flushPendingSave() {
        clearSaveTimer();

        if (getPendingNoteId()) {
            enqueuePendingSave();
        }

        await savePromise;
        return !getPendingNoteId();
    }

    /**
     * Drop timer + pending for a note without writing.
     * Used after delete coordination so a later queue tick cannot recreate the file.
     */
    function discardPendingIf(noteId) {
        if (getPendingNoteId() !== noteId) {
            return;
        }
        clearSaveTimer();
        setPendingNoteId(null);
    }

    function hasPendingTimer() {
        return saveTimer !== null;
    }

    return {
        discardPendingIf,
        enqueuePendingSave,
        flushPendingSave,
        hasPendingTimer,
        scheduleDebouncedSave,
    };
}

module.exports = { createSaveController };
