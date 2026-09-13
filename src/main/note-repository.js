const path = require('path');
const fs = require('fs/promises');
const {
    createNoteHtml,
    parseNoteHtml,
    sanitizeFilename
} = require('./note-format.js');
const {
    fileExists,
    findNoteFileById,
    getUniqueFilename
} = require('./file-utils.js');
const { isPathInsideDirectory } = require('./image-path-policy.js');

// "File in use" error family on Windows: antivirus, cloud sync and the search
// indexer can hold a note file briefly while it is being written. Retrying
// these keeps a save from being lost to a lock that clears within moments.
const TRANSIENT_SAVE_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'EDEADLK']);
const DEFAULT_SAVE_RETRY_DELAYS_MS = [150, 400];

function isTransientSaveError(error) {
    return Boolean(error) && TRANSIENT_SAVE_ERROR_CODES.has(error.code);
}

/**
 * Runs one fs step, retrying the transient "file in use" errors with short
 * pauses. Permanent errors (and exhausted retries) propagate immediately.
 */
async function withTransientSaveRetry(operation, delaysMs) {
    for (let attempt = 0; ; attempt += 1) {
        try {
            return await operation();
        } catch (error) {
            if (attempt >= delaysMs.length || !isTransientSaveError(error)) {
                throw error;
            }
            await new Promise(resolve => setTimeout(resolve, delaysMs[attempt]));
        }
    }
}

/**
 * Restrict restore-corrupted to a single basename under the corrupted folder.
 * Rejects absolute paths, parent segments, and empty names.
 */
function safeCorruptedBasename(filename) {
    if (typeof filename !== 'string' || !filename.trim()) {
        return null;
    }
    const base = path.basename(filename.trim());
    if (!base || base === '.' || base === '..') {
        return null;
    }
    // Reject names that still look path-like after basename (defensive).
    if (base.includes('/') || base.includes('\\') || base.includes('..')) {
        return null;
    }
    if (!base.toLowerCase().endsWith('.html')) {
        return null;
    }
    return base;
}

function createNoteRepository({
    notesDir,
    trashDir,
    corruptedDir,
    enqueue,
    // Injectable fs for tests; defaults to the real fs/promises module.
    fsPromises = fs,
    // Pauses (ms) between transient-failure retries. Empty array disables.
    saveRetryDelaysMs = DEFAULT_SAVE_RETRY_DELAYS_MS,
}) {
    async function loadNotes() {
        const notes = [];
        const corrupted = [];
        const failed = [];
        // A readdir failure must propagate: an unreadable notes folder is an
        // error to surface, never a silently empty notebook.
        const files = await fsPromises.readdir(notesDir);

        for (const filename of files) {
            if (!filename.toLowerCase().endsWith('.html') || filename.startsWith('.')) continue;
            const filepath = path.join(notesDir, filename);

            let rawContent;
            try {
                const stats = await fsPromises.stat(filepath);
                if (stats.isDirectory()) continue;
                rawContent = await fsPromises.readFile(filepath, 'utf8');
            } catch (error) {
                // Locked/antivirus/permission failures cannot be moved aside
                // (the move would fail too): report them and retry next load.
                console.error('Failed to read note file:', filename, error);
                failed.push({ filename, error: error.message });
                continue;
            }

            const result = parseNoteHtml(rawContent, filename);
            if (result.success && result.note) {
                notes.push(result.note);
                continue;
            }

            try {
                const uniqueName = await getUniqueFilename(corruptedDir, filename);
                await fsPromises.rename(filepath, path.join(corruptedDir, uniqueName));
                corrupted.push({ originalName: filename, newName: uniqueName, error: result.error });
            } catch (error) {
                console.error('Failed to move corrupt note to recovery:', filename, error);
                failed.push({ filename, error: error.message });
            }
        }
        return { notes, corrupted, failed };
    }

    function saveNote(note) {
        return enqueue(async () => {
            let tempPath = null;
            try {
                if (!note?.id) return { success: false, error: 'Invalid note data' };
                let filename = sanitizeFilename(note.title);
                const existing = await findNoteFileById(notesDir, note.id).catch(() => null);
                const requestedPath = path.join(notesDir, filename);
                if ((existing && existing.filename !== filename && await fileExists(requestedPath))
                    || (!existing && await fileExists(requestedPath))) {
                    filename = await getUniqueFilename(notesDir, filename);
                }

                const finalPath = path.join(notesDir, filename);
                tempPath = `${finalPath}.tmp`;
                await withTransientSaveRetry(
                    () => fsPromises.writeFile(tempPath, createNoteHtml({ ...note, filename }), 'utf8'),
                    saveRetryDelaysMs
                );
                await withTransientSaveRetry(
                    () => fsPromises.rename(tempPath, finalPath),
                    saveRetryDelaysMs
                );
                tempPath = null;

                if (existing && existing.filename !== filename) {
                    await fsPromises.unlink(existing.filepath).catch(error => {
                        console.error('Failed to remove replaced note file:', error);
                    });
                }
                return { success: true, filename };
            } catch (error) {
                if (tempPath) await fsPromises.unlink(tempPath).catch(() => {});
                return { success: false, error: error.message };
            }
        });
    }

    function deleteNote(noteId) {
        return enqueue(async () => {
            try {
                const match = await findNoteFileById(notesDir, noteId);
                if (!match) return { success: false, error: 'Note not found' };
                const trashName = await getUniqueFilename(trashDir, match.filename);
                const trashPath = path.join(trashDir, trashName);
                await fsPromises.rename(match.filepath, trashPath);

                // Retention runs from the deletion moment, not the last edit:
                // the rename keeps the file's old mtime, so stamp "now" on the
                // trash copy. If the stamp fails the note goes back — trashing
                // it with an old timestamp would prune it on the next load.
                const now = new Date();
                try {
                    await fsPromises.utimes(trashPath, now, now);
                } catch (stampError) {
                    try {
                        await fsPromises.rename(trashPath, match.filepath);
                    } catch (revertError) {
                        console.error('Failed to restore note after failed Trash stamp:', revertError);
                    }
                    return { success: false, error: `Could not stamp the Trash file: ${stampError.message}` };
                }
                return { success: true, trashName };
            } catch (error) {
                return { success: false, error: error.message };
            }
        });
    }

    function restoreNote(noteId) {
        return enqueue(async () => {
            try {
                const match = await findNoteFileById(trashDir, noteId);
                if (!match) return { success: false, error: 'Note not found in trash' };
                const restoredName = await getUniqueFilename(notesDir, match.filename);
                await fs.rename(match.filepath, path.join(notesDir, restoredName));
                return { success: true, restoredName };
            } catch (error) {
                return { success: false, error: error.message };
            }
        });
    }

    async function loadCorrupted() {
        const notes = [];
        // An unreadable Corrupted folder is an error to surface, not "none".
        for (const filename of await fsPromises.readdir(corruptedDir)) {
            if (!filename.endsWith('.html')) continue;
            const filepath = path.join(corruptedDir, filename);
            try {
                const stats = await fsPromises.stat(filepath);
                if (stats.isDirectory()) continue;
                const result = parseNoteHtml(await fsPromises.readFile(filepath, 'utf8'), filename, true);
                notes.push({
                    filename,
                    size: stats.size,
                    modified: stats.mtime,
                    recovered: result.success,
                    error: result.success ? null : result.error
                });
            } catch (error) {
                // Still list the file so recovery stays visible; restore will
                // report its own failure if the file cannot be read then.
                console.error('Failed to read corrupted note:', filename, error);
                notes.push({
                    filename,
                    size: null,
                    modified: null,
                    recovered: false,
                    error: 'Could not read file'
                });
            }
        }
        return notes;
    }

    function restoreCorrupted(filename) {
        return enqueue(async () => {
            try {
                const safeName = safeCorruptedBasename(filename);
                if (!safeName) {
                    return { success: false, error: 'Invalid corrupted filename' };
                }

                const corruptedPath = path.join(corruptedDir, safeName);
                if (!isPathInsideDirectory(corruptedPath, corruptedDir)) {
                    return { success: false, error: 'Invalid corrupted filename' };
                }
                if (!await fileExists(corruptedPath)) {
                    return { success: false, error: 'File not found in corrupted folder' };
                }
                const result = parseNoteHtml(await fs.readFile(corruptedPath, 'utf8'), safeName, true);
                if (!result.success) {
                    return { success: false, error: 'Could not parse file even with recovery' };
                }

                const restoredName = await getUniqueFilename(notesDir, safeName);
                const restoredPath = path.join(notesDir, restoredName);
                const noteId = Date.now();
                const tempPath = `${restoredPath}.tmp`;
                await fs.writeFile(tempPath, createNoteHtml({
                    ...result.note,
                    id: noteId,
                    updatedAt: new Date().toISOString()
                }), 'utf8');
                await fs.rename(tempPath, restoredPath);
                await fs.unlink(corruptedPath);
                return { success: true, noteId, filename: restoredName };
            } catch (error) {
                return { success: false, error: error.message };
            }
        });
    }

    async function loadTrash() {
        const notes = [];
        // A readdir failure must propagate: an unreadable Trash folder is an
        // error to surface, never an empty Trash to report.
        for (const filename of await fs.readdir(trashDir)) {
            if (!filename.endsWith('.html')) continue;
            const filepath = path.join(trashDir, filename);
            try {
                const stats = await fs.stat(filepath);
                if (stats.isDirectory()) continue;
                const result = parseNoteHtml(await fs.readFile(filepath, 'utf8'), filename);
                if (result.success && result.note) {
                    // The trash copy's mtime is stamped at deletion time.
                    result.note.deletedAt = stats.mtime.toISOString();
                    notes.push(result.note);
                }
            } catch (error) {
                console.error('Failed to read trash note:', filename, error);
            }
        }
        return notes;
    }

    function permanentDelete(noteId) {
        return enqueue(async () => {
            try {
                const match = await findNoteFileById(trashDir, noteId);
                if (!match) return { success: false, error: 'Note not found' };
                await fs.unlink(match.filepath);
                return { success: true, deletedFile: match.filename };
            } catch (error) {
                return { success: false, error: error.message };
            }
        });
    }

    function emptyTrash() {
        return enqueue(async () => {
            const failed = [];
            let count = 0;
            try {
                for (const filename of await fs.readdir(trashDir)) {
                    if (!filename.endsWith('.html')) continue;
                    try {
                        await fsPromises.unlink(path.join(trashDir, filename));
                        count += 1;
                    } catch (error) {
                        console.error('Failed to delete trash file:', filename, error);
                        failed.push(filename);
                    }
                }
            } catch (error) {
                return { success: false, count, failed, error: error.message };
            }
            if (failed.length > 0) {
                return {
                    success: false,
                    count,
                    failed,
                    error: `Could not delete ${failed.length} of ${failed.length + count} Trash item(s)`,
                };
            }
            return { success: true, count, failed };
        });
    }

    return {
        deleteNote,
        emptyTrash,
        findActiveNote: noteId => findNoteFileById(notesDir, noteId),
        loadCorrupted,
        loadNotes,
        loadTrash,
        permanentDelete,
        restoreCorrupted,
        restoreNote,
        saveNote
    };
}

module.exports = { createNoteRepository, safeCorruptedBasename };
