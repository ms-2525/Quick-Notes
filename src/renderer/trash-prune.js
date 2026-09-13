/**
 * Trash upkeep: permanently delete Trash entries past the retention window.
 * Listing and deletion are injected so this module stays free of IPC and fs.
 */

async function pruneExpiredTrashNotes({
    loadTrashNotes,
    permanentDelete,
    retentionMs,
    now = Date.now(),
}) {
    if (!Number.isFinite(retentionMs) || retentionMs <= 0) {
        throw new Error('retentionMs must be a positive number');
    }

    const trashNotes = await loadTrashNotes();
    const pruned = [];
    const failures = [];

    for (const note of trashNotes || []) {
        // Missing/blank stamps are kept: never delete on an unusable date.
        const deletedTime = note.deletedAt ? new Date(note.deletedAt).getTime() : NaN;
        if (Number.isNaN(deletedTime) || now - deletedTime <= retentionMs) continue;
        const result = await permanentDelete(note.id);
        if (result?.success) {
            pruned.push(note.id);
        } else {
            failures.push({ id: note.id, error: result?.error || 'Unknown error' });
        }
    }

    return { pruned, failures };
}

module.exports = { pruneExpiredTrashNotes };
