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
        corruptedDir,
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

/** Pass-through fs double with targeted failure injection for trash operations. */
function createFsDouble(baseFs, overrides = {}) {
    return {
        writeFile: (...args) => baseFs.writeFile(...args),
        rename: (...args) => baseFs.rename(...args),
        unlink: (...args) => baseFs.unlink(...args),
        utimes: (...args) => baseFs.utimes(...args),
        ...overrides,
    };
}

test('deleteNote stamps the deletion time so retention starts at deletion, not last edit', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const note = {
        id: 4242,
        title: 'Old but freshly trashed',
        content: '<p>old</p>',
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z'
    };
    assert.equal((await fixture.repository.saveNote(note)).success, true);

    // 40 days since the last edit: the mtime the rename into Trash preserves.
    const oldTime = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    await fs.utimes(path.join(fixture.notesDir, 'Old but freshly trashed.html'), oldTime, oldTime);

    assert.equal((await fixture.repository.deleteNote(note.id)).success, true);

    const trashed = await fixture.repository.loadTrash();
    assert.equal(trashed.length, 1);
    assert.ok(
        Date.now() - new Date(trashed[0].deletedAt).getTime() < 10_000,
        'deletedAt must be the deletion moment, not the 40-day-old edit time'
    );
});

test('deleteNote returns the note to the notes folder when the deletion stamp fails', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const note = {
        id: 5151,
        title: 'Stamp fails',
        content: '<p>must stay active</p>',
        createdAt: '2026-06-26T00:00:00.000Z',
        updatedAt: '2026-06-26T00:00:00.000Z'
    };
    assert.equal((await fixture.repository.saveNote(note)).success, true);

    const failingFs = createFsDouble(fs, {
        utimes: async () => { throw new Error('simulated utimes failure'); },
    });
    const guarded = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
        fsPromises: failingFs,
    });

    const result = await guarded.deleteNote(note.id);
    assert.equal(result.success, false);
    assert.match(result.error, /stamp/i);
    assert.deepEqual((await fixture.repository.loadNotes()).notes.map(item => item.id), [note.id]);
    assert.deepEqual(await fixture.repository.loadTrash(), []);
});

test('emptyTrash reports failure and the removed count when a file cannot be deleted', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    await fs.writeFile(path.join(fixture.trashDir, 'One.html'), '<p>one</p>');
    await fs.writeFile(path.join(fixture.trashDir, 'Two.html'), '<p>two</p>');

    const failingFs = createFsDouble(fs, {
        unlink: async filePath => {
            if (String(filePath).endsWith('Two.html')) {
                const error = new Error('simulated locked file');
                error.code = 'EBUSY';
                throw error;
            }
            return fs.unlink(filePath);
        },
    });
    const guarded = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
        fsPromises: failingFs,
    });

    const result = await guarded.emptyTrash();
    assert.equal(result.success, false);
    assert.equal(result.count, 1, 'the one file that could be removed is counted');
    assert.deepEqual(result.failed, ['Two.html']);
    assert.deepEqual(await fs.readdir(fixture.trashDir), ['Two.html']);

    // The retry (a later Empty Trash) removes the leftover file.
    const retried = await fixture.repository.emptyTrash();
    assert.equal(retried.success, true);
    assert.equal(retried.count, 1);
    assert.deepEqual(await fs.readdir(fixture.trashDir), []);
});

test('loadTrash surfaces an unreadable Trash folder instead of reporting it empty', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const repository = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: path.join(fixture.root, 'missing-trash'),
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
    });

    await assert.rejects(repository.loadTrash(), /ENOENT/);
});

test('loadNotes moves a garbage .html file into the Corrupted folder and reports it', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    await fs.writeFile(path.join(fixture.notesDir, 'good.html'), createNoteHtml({
        id: 111,
        title: 'Good',
        content: '<p>fine</p>',
        createdAt: '2026-06-26T00:00:00.000Z',
        updatedAt: '2026-06-26T00:00:00.000Z',
    }));
    await fs.writeFile(path.join(fixture.notesDir, 'garbage.html'), 'plain text, no tags at all');

    const result = await fixture.repository.loadNotes();
    assert.deepEqual(result.notes.map(item => item.filename), ['good.html']);
    assert.equal(result.corrupted.length, 1);
    assert.equal(result.corrupted[0].originalName, 'garbage.html');
    assert.deepEqual(result.failed, []);
    assert.deepEqual(await fs.readdir(fixture.corruptedDir), [result.corrupted[0].newName]);
    assert.deepEqual(
        (await fs.readdir(fixture.notesDir)).sort(),
        ['Corrupted', 'Trash', 'good.html']
    );
});

test('loadNotes reports an unreadable file and does not move it to recovery', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    await fs.writeFile(path.join(fixture.notesDir, 'locked.html'), '<p>locked</p>');
    const locked = new Error('EBUSY: resource busy or locked');
    locked.code = 'EBUSY';
    const failingFs = {
        readdir: (...args) => fs.readdir(...args),
        stat: (...args) => fs.stat(...args),
        readFile: async filePath => {
            if (String(filePath).endsWith('locked.html')) throw locked;
            return fs.readFile(filePath, 'utf8');
        },
        rename: (...args) => fs.rename(...args),
    };
    const repository = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
        fsPromises: failingFs,
    });

    const result = await repository.loadNotes();
    assert.deepEqual(result.notes, []);
    assert.deepEqual(result.corrupted, []);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0].filename, 'locked.html');
    assert.match(result.failed[0].error, /EBUSY/);
    assert.deepEqual(await fs.readdir(fixture.corruptedDir), []);
    assert.ok(await fs.stat(path.join(fixture.notesDir, 'locked.html')), 'file stays for the next load');
});

test('loadNotes surfaces an unreadable notes folder instead of an empty notebook', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    const repository = createNoteRepository({
        notesDir: path.join(fixture.root, 'missing-notes'),
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
    });

    await assert.rejects(repository.loadNotes(), /ENOENT/);
});

test('loadCorrupted lists an unreadable file as not recoverable and surfaces a bad folder', async t => {
    const fixture = await createFixture();
    t.after(() => fs.rm(fixture.root, { recursive: true, force: true }));

    await fs.writeFile(path.join(fixture.corruptedDir, 'stuck.html'), '<p>later</p>');
    const failingFs = {
        readdir: (...args) => fs.readdir(...args),
        stat: (...args) => fs.stat(...args),
        readFile: async () => { throw new Error('EACCES: denied'); },
        rename: (...args) => fs.rename(...args),
    };
    const repository = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: fixture.corruptedDir,
        enqueue: work => Promise.resolve().then(work),
        fsPromises: failingFs,
    });

    const entries = await repository.loadCorrupted();
    assert.equal(entries.length, 1);
    assert.equal(entries[0].filename, 'stuck.html');
    assert.equal(entries[0].recovered, false);
    assert.equal(entries[0].error, 'Could not read file');

    const missing = createNoteRepository({
        notesDir: fixture.notesDir,
        trashDir: fixture.trashDir,
        corruptedDir: path.join(fixture.root, 'missing-corrupted'),
        enqueue: work => Promise.resolve().then(work),
    });
    await assert.rejects(missing.loadCorrupted(), /ENOENT/);
});
