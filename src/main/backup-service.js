const path = require('path');
const fs = require('fs/promises');

/** Written only after every active note HTML file for that day was copied. */
const COMPLETE_MARKER = '.complete';

function createBackupService(notesDir, options = {}) {
    const backupRoot = path.join(notesDir, '.backup');
    const copyFile = options.copyFile || ((source, target) => fs.copyFile(source, target));
    const nowMs = options.nowMs || (() => Date.now());
    // Injectable fs for tests; defaults to the real fs/promises module.
    const fsPromises = options.fsPromises || fs;

    function resolveBackupDir(backupDir) {
        if (typeof backupDir !== 'string' || !backupDir) return null;
        return path.isAbsolute(backupDir)
            ? backupDir
            : path.join(backupRoot, backupDir);
    }

    async function listActiveNoteHtmlFiles() {
        // A readdir failure must propagate: an unreadable notes folder is a
        // failed backup, never a complete zero-note day.
        const names = await fsPromises.readdir(notesDir);
        const htmlFiles = [];
        for (const filename of names) {
            if (!filename.toLowerCase().endsWith('.html')) continue;
            const source = path.join(notesDir, filename);
            try {
                const info = await fsPromises.stat(source);
                if (info.isFile()) {
                    htmlFiles.push(filename);
                }
            } catch {
                // Skip unreadable entries; create() will report failure if missing mid-run.
            }
        }
        return htmlFiles;
    }

    async function isCompleteDir(resolvedDir) {
        try {
            await fsPromises.stat(path.join(resolvedDir, COMPLETE_MARKER));
            return true;
        } catch {
            return false;
        }
    }

    /** Backup-root listing shared by cleanup and status reads. */
    async function readBackupRoot() {
        try {
            return await fsPromises.readdir(backupRoot, { withFileTypes: true });
        } catch (error) {
            // No backup root yet is "nothing to do", anything else is a real error.
            if (error.code === 'ENOENT') return [];
            throw error;
        }
    }

    /**
     * True only when that day's backup finished completely (marker present).
     * A partial or empty failed run leaves the day eligible for retry.
     */
    async function exists(backupDir) {
        const resolved = resolveBackupDir(backupDir);
        if (!resolved) return { exists: false };
        try {
            const info = await fsPromises.stat(resolved);
            if (!info.isDirectory()) return { exists: false };
            return { exists: await isCompleteDir(resolved) };
        } catch {
            return { exists: false };
        }
    }

    async function writeCompleteMarker(destination, payload) {
        const markerPath = path.join(destination, COMPLETE_MARKER);
        const temporaryMarker = `${markerPath}.tmp`;
        const body = JSON.stringify({
            count: payload.count,
            completedAt: new Date(nowMs()).toISOString(),
        });
        try {
            await fsPromises.writeFile(temporaryMarker, body, 'utf8');
            await fsPromises.rename(temporaryMarker, markerPath);
        } catch (error) {
            await fsPromises.unlink(temporaryMarker).catch(() => {});
            throw error;
        }
    }

    /**
     * Remove a previous completion marker before re-running a day. A missing
     * marker is fine; any other failure aborts the run, so a stale "complete"
     * claim can never survive while this attempt rewrites the folder.
     */
    async function removeCompleteMarker(destination) {
        try {
            await fsPromises.unlink(path.join(destination, COMPLETE_MARKER));
        } catch (error) {
            if (error.code === 'ENOENT') return;
            throw error;
        }
    }

    /**
     * Copy every active note HTML file into notes/.backup/<dateStr>/.
     * Marks the day complete only when all copies succeed (including zero notes).
     * Partial failure leaves no complete marker so the next launch can retry.
     */
    async function create(dateStr) {
        if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
            return { success: false, error: 'Invalid backup date', count: 0 };
        }

        try {
            const destination = path.join(backupRoot, dateStr);
            await fsPromises.mkdir(destination, { recursive: true });

            // Never treat a re-run as complete until this attempt finishes cleanly.
            await removeCompleteMarker(destination);

            const htmlFiles = await listActiveNoteHtmlFiles();
            const failed = [];
            let count = 0;

            for (const filename of htmlFiles) {
                const source = path.join(notesDir, filename);
                const target = path.join(destination, filename);
                const temporaryTarget = `${target}.tmp`;
                try {
                    await copyFile(source, temporaryTarget);
                    await fsPromises.rename(temporaryTarget, target);
                    count += 1;
                } catch (error) {
                    await fsPromises.unlink(temporaryTarget).catch(() => {});
                    failed.push(filename);
                    console.error('Failed to backup file:', filename, error);
                }
            }

            if (failed.length > 0) {
                return {
                    success: false,
                    count,
                    failed,
                    error: `Backup incomplete: ${failed.length} of ${htmlFiles.length} file(s) failed`,
                };
            }

            await writeCompleteMarker(destination, { count });
            return { success: true, count };
        } catch (error) {
            return { success: false, error: error.message, count: 0 };
        }
    }

    /**
     * Remove backup day folders older than keepDays (complete and incomplete).
     * Incomplete recent folders are kept so the same day can still be retried.
     */
    async function cleanup(keepDays) {
        try {
            const entries = await readBackupRoot();
            const retentionDays = Math.max(0, Number(keepDays) || 0);
            const now = nowMs();
            let deleted = 0;
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const timestamp = Date.parse(`${entry.name}T00:00:00`);
                if (!Number.isFinite(timestamp)) continue;
                const ageDays = (now - timestamp) / 86400000;
                if (ageDays <= retentionDays) continue;
                await fsPromises.rm(path.join(backupRoot, entry.name), { recursive: true, force: true });
                deleted += 1;
            }
            return { success: true, deleted };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    /**
     * Latest complete daily backup (marker present), if any.
     * Used by Settings so the user can see backup health without opening the folder.
     */
    async function getLatestStatus() {
        try {
            const entries = await readBackupRoot();
            let best = null;

            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;

                const dayDir = path.join(backupRoot, entry.name);
                if (!(await isCompleteDir(dayDir))) continue;

                const timestamp = Date.parse(`${entry.name}T00:00:00`);
                if (!Number.isFinite(timestamp)) continue;

                let count = null;
                let completedAt = null;
                try {
                    const raw = await fsPromises.readFile(path.join(dayDir, COMPLETE_MARKER), 'utf8');
                    const parsed = JSON.parse(raw);
                    if (Number.isFinite(Number(parsed.count))) {
                        count = Number(parsed.count);
                    }
                    if (typeof parsed.completedAt === 'string') {
                        completedAt = parsed.completedAt;
                    }
                } catch {
                    // Marker may be empty on older backups; date alone is still useful.
                }

                if (!best || timestamp > best.timestamp) {
                    best = {
                        timestamp,
                        date: entry.name,
                        count,
                        completedAt,
                    };
                }
            }

            if (!best) {
                return { success: true, hasBackup: false };
            }

            return {
                success: true,
                hasBackup: true,
                date: best.date,
                count: best.count,
                completedAt: best.completedAt,
            };
        } catch (error) {
            return { success: false, hasBackup: false, error: error.message };
        }
    }

    return { cleanup, create, exists, getLatestStatus, COMPLETE_MARKER };
}

module.exports = { createBackupService, COMPLETE_MARKER };
