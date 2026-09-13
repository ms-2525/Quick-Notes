const path = require('path');
const fs = require('fs/promises');
const { isPathInsideDirectory } = require('./image-path-policy.js');
const { fileExists } = require('./file-utils.js');

const IMAGE_EXTENSION_PATTERN = /\.(png|jpe?g|gif)$/i;

function filePathFromSource(source) {
    if (typeof source !== 'string' || !source) return '';
    if (/^[A-Za-z]:[\\/]/.test(source)) return source;
    if (!source.startsWith('file://')) return '';
    try {
        const url = new URL(source);
        const pathname = decodeURIComponent(url.pathname);
        return /^\/[A-Za-z]:/.test(pathname) ? pathname.slice(1) : pathname;
    } catch {
        return '';
    }
}

function createImageService({ imagesDir, legacyImagesDir, contentDirs, openPath, maxImageBytes, unlinkFile, fsPromises = fs }) {
    const sizeLimit = Number.isFinite(Number(maxImageBytes)) && Number(maxImageBytes) > 0
        ? Number(maxImageBytes)
        : null;
    // Injectable file remover for tests (same pattern as backup-service's
    // copyFile option); production uses fs.unlink. The injectable fsPromises
    // covers listing/reading for the same purpose.
    const removeFile = unlinkFile || (filePath => fsPromises.unlink(filePath));

    async function save(buffer) {
        try {
            const data = Buffer.from(buffer);
            if (sizeLimit !== null && data.length > sizeLimit) {
                console.error(
                    `Rejected image save: ${data.length} bytes exceeds limit ${sizeLimit}`
                );
                return null;
            }

            await fsPromises.mkdir(imagesDir, { recursive: true });
            const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.png`;
            const filePath = path.join(imagesDir, filename);
            await fsPromises.writeFile(filePath, data);
            return `file://${filePath.replace(/\\/g, '/')}`;
        } catch (error) {
            console.error('Error saving image:', error);
            return null;
        }
    }

    /** Directory listing where a missing folder means "nothing here". */
    async function listDirectory(directory) {
        try {
            return await fsPromises.readdir(directory);
        } catch (error) {
            if (error.code === 'ENOENT') return [];
            throw error;
        }
    }

    async function cleanup() {
        try {
            const imageFiles = (await listDirectory(imagesDir))
                .filter(filename => IMAGE_EXTENSION_PATTERN.test(filename));
            const noteContents = [];
            for (const directory of contentDirs) {
                for (const filename of await listDirectory(directory)) {
                    if (!filename.toLowerCase().endsWith('.html')) continue;
                    let content;
                    try {
                        content = await fsPromises.readFile(path.join(directory, filename), 'utf8');
                    } catch (error) {
                        // The note may still reference images: abort the whole
                        // run and delete nothing rather than treat it as empty.
                        throw new Error(`Could not read note "${filename}": ${error.message}`);
                    }
                    noteContents.push(content);
                }
            }
            const combinedContent = noteContents.join(' ');
            let deleted = 0;
            for (const filename of imageFiles) {
                if (combinedContent.includes(filename)) continue;
                // Count only files that were actually removed — a failed unlink
                // is logged, not counted, so the Settings report stays honest.
                try {
                    await removeFile(path.join(imagesDir, filename));
                    deleted += 1;
                } catch (error) {
                    console.error('Failed to delete orphaned image:', filename, error);
                }
            }
            return { success: true, deleted, total: imageFiles.length };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async function openExternal(source) {
        const filePath = filePathFromSource(source);
        if (!filePath || !isPathInsideDirectory(filePath, imagesDir)) {
            return false;
        }
        try {
            return await openPath(filePath) === '';
        } catch {
            return false;
        }
    }

    // One-time startup migration from the pre-campaign image location
    // (userData/images) into the notes folder. Skips silently when there is
    // nothing to do, never throws (a failed migration must not block boot),
    // and logs each file it could not move so problems stay visible. The old
    // folder is removed ONLY once it is provably empty — anything left
    // behind (a subdirectory, a locked file) is data the migration did not
    // move and therefore must not delete.
    async function migrateLegacyImages() {
        if (!legacyImagesDir) return;
        try {
            const oldExists = await fileExists(legacyImagesDir);
            const newExists = await fileExists(imagesDir);

            if (!oldExists) return; // Nothing to migrate
            if (newExists) {
                // New folder exists and already has files — don't migrate
                // to avoid overwriting anything.
                const newFiles = await fsPromises.readdir(imagesDir);
                if (newFiles.length > 0) {
                    return;
                }
            }

            console.log('Migrating images from old location to notes/images...');
            const files = await fsPromises.readdir(legacyImagesDir);
            let movedCount = 0;

            for (const filename of files) {
                const oldPath = path.join(legacyImagesDir, filename);
                const newPath = path.join(imagesDir, filename);

                try {
                    const stats = await fsPromises.stat(oldPath);
                    if (stats.isDirectory()) {
                        // Never touch content the migration does not move.
                        console.warn('Skipping legacy images subdirectory:', filename);
                        continue;
                    }

                    await fsPromises.rename(oldPath, newPath);
                    movedCount++;
                } catch (error) {
                    console.error('Failed to migrate image:', filename, error);
                }
            }

            console.log(`Migrated ${movedCount} images to notes/images folder`);

            // Confirm the folder is empty before removing it. A failed
            // listing also keeps it: removal must never be a guess.
            let remaining;
            try {
                remaining = await fsPromises.readdir(legacyImagesDir);
            } catch (error) {
                console.warn(
                    'Could not verify the legacy images folder is empty — keeping it:',
                    error.message
                );
                return;
            }
            if (remaining.length > 0) {
                console.warn(
                    `Legacy images folder kept: ${remaining.length} item(s) still inside (${remaining.join(', ')})`
                );
                return;
            }

            try {
                await fsPromises.rm(legacyImagesDir, { recursive: true, force: true });
            } catch (error) {
                console.warn('Could not remove the empty legacy images folder:', error.message);
            }
        } catch (error) {
            console.error('Failed to migrate images folder:', error);
        }
    }

    return { cleanup, openExternal, save, migrateLegacyImages };
}

module.exports = { createImageService, filePathFromSource };
