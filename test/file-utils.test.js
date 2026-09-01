const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
    fileExists,
    findNoteFileById,
    getUniqueFilename,
} = require('../src/main/file-utils.js');
const { createNoteHtml } = require('../src/main/note-format.js');

test('getUniqueFilename appends numeric suffixes for collisions', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-file-utils-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));

    await fs.writeFile(path.join(root, 'Report.html'), '<p>a</p>');
    await fs.writeFile(path.join(root, 'Report (1).html'), '<p>b</p>');

    assert.equal(await getUniqueFilename(root, 'Report.html'), 'Report (2).html');
});

test('findNoteFileById locates a note by embedded metadata id', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-find-note-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));

    const html = createNoteHtml({
        id: 909,
        title: 'Lookup',
        content: '<p>Find me</p>',
    });
    await fs.writeFile(path.join(root, 'Lookup.html'), html);

    const match = await findNoteFileById(root, 909);
    assert.equal(match?.filename, 'Lookup.html');
    assert.match(match?.content, /note-id/);
});

test('fileExists returns false for missing paths', async () => {
    assert.equal(await fileExists('C:/definitely/not/a/real/file.html'), false);
});