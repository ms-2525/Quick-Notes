const path = require('path');
const fs = require('fs/promises');
const { isPathInsideDirectory } = require('./image-path-policy.js');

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

function createImageService({ imagesDir, contentDirs, openPath, maxImageBytes }) {
    const sizeLimit = Number.isFinite(Number(maxImageBytes)) && Number(maxImageBytes) > 0
        ? Number(maxImageBytes)
        : null;

    async function save(buffer) {
        try {
            const data = Buffer.from(buffer);
            if (sizeLimit !== null && data.length > sizeLimit) {
                console.error(
                    `Rejected image save: ${data.length} bytes exceeds limit ${sizeLimit}`
                );
                return null;
            }

            await fs.mkdir(imagesDir, { recursive: true });
            const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}.png`;
            const filePath = path.join(imagesDir, filename);
            await fs.writeFile(filePath, data);
            return `file://${filePath.replace(/\\/g, '/')}`;
        } catch (error) {
            console.error('Error saving image:', error);
            return null;
        }
    }

    async function cleanup() {
        try {
            const imageFiles = (await fs.readdir(imagesDir).catch(() => []))
                .filter(filename => IMAGE_EXTENSION_PATTERN.test(filename));
            const noteContents = [];
            for (const directory of contentDirs) {
                const filenames = await fs.readdir(directory).catch(() => []);
                for (const filename of filenames) {
                    if (!filename.toLowerCase().endsWith('.html')) continue;
                    const content = await fs.readFile(path.join(directory, filename), 'utf8').catch(() => '');
                    noteContents.push(content);
                }
            }
            const combinedContent = noteContents.join(' ');
            let deleted = 0;
            for (const filename of imageFiles) {
                if (combinedContent.includes(filename)) continue;
                await fs.unlink(path.join(imagesDir, filename)).catch(error => {
                    console.error('Failed to delete orphaned image:', filename, error);
                });
                deleted += 1;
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

    return { cleanup, openExternal, save };
}

module.exports = { createImageService, filePathFromSource };
