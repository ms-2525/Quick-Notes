const path = require('path');
const fs = require('fs/promises');
const { extractNoteId } = require('./note-format.js');

async function fileExists(filepath) {
    try {
        await fs.stat(filepath);
        return true;
    } catch {
        return false;
    }
}

async function getUniqueFilename(directory, baseFilename) {
    let filename = baseFilename;
    let counter = 1;
    const baseName = baseFilename.replace(/\.html$/i, '');

    while (await fileExists(path.join(directory, filename))) {
        filename = `${baseName} (${counter}).html`;
        counter += 1;
    }
    return filename;
}

async function findNoteFileById(directory, noteId) {
    const targetId = Number(noteId);
    if (!Number.isFinite(targetId)) return null;

    const files = await fs.readdir(directory);
    for (const filename of files) {
        if (!filename.toLowerCase().endsWith('.html')) continue;
        const filepath = path.join(directory, filename);
        try {
            const content = await fs.readFile(filepath, 'utf8');
            if (extractNoteId(content) === targetId) {
                return { filename, filepath, content };
            }
        } catch (error) {
            console.error('Error checking note file:', filename, error);
        }
    }
    return null;
}

module.exports = { fileExists, findNoteFileById, getUniqueFilename };
