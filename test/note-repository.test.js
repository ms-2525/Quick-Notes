const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
    createNoteRepository,
    safeCorruptedBasename,
} = require('../src/main/note-repository.js');
const { createNoteHtml } = require('../src/main/note-format.js');

async function createFixture() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-'));
    const notesDir = path.join(root, 'notes');
    const trashDir = path.join(notesDir, 'Trash');
    const corruptedDir = path.join(notesDir, 'Corrupted');
    await Promise.all([
        fs.mkdir(notesDir, { recursive: true }),
        fs.mkdir(trashDir, { recursive: true }),
        fs.mkdir(corruptedDir, { recursive: true })
    ]);
    const enqueue = work => Promise.resolve().then(work);
    return {
        root,
        notesDir,
        trashDir,
        repository: createNoteRepository({ notesDir, trashDir, corruptedDir, enqueue })
    };
}

test('note repository supports save, rename, trash, restore and permanent delete', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));
    const note = {
        id: 123,
        title: 'First title',
        content: '<p>Content</p>',
        createdAt: '2026-06-26T00:00:00.000Z',
        updatedAt: '2026-06-26T00:00:00.000Z'
    };

    assert.equal((await fixture.repository.saveNote(note)).success, true);
    assert.deepEqual((await fixture.repository.loadNotes()).notes.map(item => item.id), [123]);

    const renamed = await fixture.repository.saveNote({ ...note, title: 'Renamed' });
    assert.equal(renamed.filename, 'Renamed.html');
    assert.deepEqual(await fs.readdir(fixture.notesDir), ['Corrupted', 'Renamed.html', 'Trash']);

    assert.equal((await fixture.repository.deleteNote(123)).success, true);
    assert.deepEqual((await fixture.repository.loadTrash()).map(item => item.id), [123]);

    assert.equal((await fixture.repository.restoreNote(123)).success, true);
    assert.equal((await fixture.repository.deleteNote(123)).success, true);
    assert.equal((await fixture.repository.permanentDelete(123)).success, true);
    assert.deepEqual(await fs.readdir(fixture.trashDir), []);
});

test('emptyTrash removes every trash file and reports the count', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    // Two trash files plus one non-html file that must survive the sweep.
    await fs.writeFile(path.join(fixture.trashDir, 'One.html'), '<p>one</p>');
    await fs.writeFile(path.join(fixture.trashDir, 'Two.html'), '<p>two</p>');
    await fs.writeFile(path.join(fixture.trashDir, 'keep-me.txt'), 'not a note');

    const first = await fixture.repository.emptyTrash();
    assert.equal(first.success, true);
    assert.equal(first.count, 2);
    assert.deepEqual(await fs.readdir(fixture.trashDir), ['keep-me.txt']);

    // Emptying an already-empty trash succeeds with zero deletions.
    const second = await fixture.repository.emptyTrash();
    assert.equal(second.success, true);
    assert.equal(second.count, 0);
});

test('safeCorruptedBasename only accepts plain .html basenames', () => {
    assert.equal(safeCorruptedBasename('broken.html'), 'broken.html');
    assert.equal(safeCorruptedBasename('../secret.html'), 'secret.html');
    assert.equal(safeCorruptedBasename('C:\\Windows\\evil.html'), 'evil.html');
    assert.equal(safeCorruptedBasename(''), null);
    assert.equal(safeCorruptedBasename('..'), null);
    assert.equal(safeCorruptedBasename('nope.txt'), null);
});

test('restoreCorrupted rejects path traversal and restores a basename under Corrupted', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const outside = path.join(fixture.root, 'outside.html');
    await fs.writeFile(
        outside,
        createNoteHtml({
            id: 999,
            title: 'Outside',
            content: '<p>x</p>',
            createdAt: '2026-06-26T00:00:00.000Z',
            updatedAt: '2026-06-26T00:00:00.000Z',
        }),
        'utf8'
    );

    const escaped = await fixture.repository.restoreCorrupted(
        path.join('..', 'outside.html')
    );
    // basename strips to outside.html which is not inside Corrupted → not found
    assert.equal(escaped.success, false);

    const goodName = 'recover-me.html';
    await fs.writeFile(
        path.join(fixture.notesDir, 'Corrupted', goodName),
        createNoteHtml({
            id: 555,
            title: 'Recover me',
            content: '<p>ok</p>',
            createdAt: '2026-06-26T00:00:00.000Z',
            updatedAt: '2026-06-26T00:00:00.000Z',
        }),
        'utf8'
    );

    const restored = await fixture.repository.restoreCorrupted(goodName);
    assert.equal(restored.success, true);
    assert.ok(restored.noteId);
    const active = await fixture.repository.loadNotes();
    assert.equal(active.notes.length, 1);
});

/**
 * Wraps the real fs so the next N writeFile calls fail with a given error
 * code before delegating. Simulates Windows file locks (antivirus, cloud
 * sync, search indexer) that briefly hold the temp/target file open.
 */
function createFlakyFs(baseFs, { failWriteFile = 0, errorCode = 'EPERM' } = {}) {
    let remaining = failWriteFile;
    let writeFileAttempts = 0;
    return {
        writeFileAttempts: () => writeFileAttempts,
        writeFile: async (...args) => {
            writeFileAttempts += 1;
            if (remaining > 0) {
                remaining -= 1;
                const error = new Error(`simulated ${errorCode}`);
                error.code = errorCode;
                throw error;
            }
            return baseFs.writeFile(...args);
        },
        rename: (...args) => baseFs.rename(...args),
        unlink: (...args) => baseFs.unlink(...args),
    };
}

test('saveNote retries transient file locks and still writes the note', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const flakyFs = createFlakyFs(fs, { failWriteFile: 1, errorCode: 'EPERM' });
    const repository = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
        fsPromises: flakyFs,
        saveRetryDelaysMs: [1, 1],
    });

    const result = await repository.saveNote({
        id: 777,
        title: 'Retry',
        content: '<p>survives</p>',
        createdAt: '2026-06-26T00:00:00.000Z',
        updatedAt: '2026-06-26T00:00:00.000Z'
    });

    assert.equal(result.success, true);
    assert.equal(flakyFs.writeFileAttempts(), 2, 'write retried once after the transient failure');
    assert.deepEqual(
        (await fixture.repository.loadNotes()).notes.map(item => item.id),
        [777]
    );
});

test('saveNote does not retry permanent write errors', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const flakyFs = createFlakyFs(fs, { failWriteFile: 10, errorCode: 'ENOSPC' });
    const repository = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
        fsPromises: flakyFs,
        saveRetryDelaysMs: [1, 1],
    });

    const result = await repository.saveNote({
        id: 888,
        title: 'Permanent failure',
        content: '<p>x</p>',
        createdAt: '2026-06-26T00:00:00.000Z',
        updatedAt: '2026-06-26T00:00:00.000Z'
    });

    assert.equal(result.success, false);
    assert.equal(flakyFs.writeFileAttempts(), 1, 'ENOSPC is not retried');
    assert.deepEqual(await fs.readdir(fixture.notesDir), ['Corrupted', 'Trash']);
});
