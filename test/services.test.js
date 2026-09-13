const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createBackupService } = require('../src/main/backup-service.js');
const { createImageService, filePathFromSource } = require('../src/main/image-service.js');
const { createSettingsStore } = require('../src/main/settings-store.js');

test('backup service creates an atomic dated copy and cleans expired backups', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-backup-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await fs.writeFile(path.join(root, 'Note.html'), '<p>note</p>');
    // Age-based cleanup uses directory name vs now; pin clock so 2020-01-01 is expired.
    const service = createBackupService(root, {
        nowMs: () => Date.parse('2020-01-15T12:00:00'),
    });

    assert.deepEqual(await service.create('2020-01-01'), { success: true, count: 1 });
    assert.equal((await service.exists('2020-01-01')).exists, true);
    assert.equal((await service.cleanup(1)).deleted, 1);
    assert.equal((await service.exists('2020-01-01')).exists, false);
});

test('settings store normalizes both loaded and saved values', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-settings-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const filePath = path.join(root, 'settings.json');
    const normalize = value => ({ width: Math.max(200, Number(value.width) || 200) });
    const store = createSettingsStore(filePath, normalize, { width: 300 });

    assert.deepEqual(store.load(), { width: 300 });
    assert.equal(store.save({ width: 10 }), true);
    assert.deepEqual(store.load(), { width: 200 });
});

test('image file URLs are converted to native Windows paths', () => {
    assert.equal(
        filePathFromSource('file:///C:/Users/Test/image%201.png'),
        'C:/Users/Test/image 1.png'
    );
    assert.equal(filePathFromSource('https://example.com/image.png'), '');
});

test('image service only opens files stored inside the images directory', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-open-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    await fs.mkdir(imagesDir, { recursive: true });

    const allowedPath = path.join(imagesDir, 'allowed.png');
    await fs.writeFile(allowedPath, 'png');
    const outsidePath = path.join(root, 'outside.png');
    await fs.writeFile(outsidePath, 'png');

    let openedPath = '';
    const service = createImageService({
        imagesDir,
        contentDirs: [],
        openPath: filePath => {
            openedPath = filePath;
            return '';
        },
    });

    assert.equal(
        await service.openExternal(`file:///${allowedPath.replace(/\\/g, '/')}`),
        true
    );
    assert.equal(path.normalize(openedPath), path.normalize(allowedPath));

    assert.equal(
        await service.openExternal(`file:///${outsidePath.replace(/\\/g, '/')}`),
        false
    );
});

test('image service rejects saves above maxImageBytes', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-size-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    await fs.mkdir(imagesDir, { recursive: true });

    const service = createImageService({
        imagesDir,
        contentDirs: [],
        openPath: async () => '',
        maxImageBytes: 8,
    });

    assert.equal(await service.save(Buffer.alloc(16)), null);
    assert.equal((await fs.readdir(imagesDir)).length, 0);

    const saved = await service.save(Buffer.alloc(4));
    assert.match(saved, /^file:\/\//);
    assert.equal((await fs.readdir(imagesDir)).length, 1);
});

test('image cleanup counts only images that were actually deleted', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-cleanup-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    await fs.mkdir(imagesDir, { recursive: true });
    await fs.writeFile(path.join(imagesDir, 'bad.png'), 'png');
    await fs.writeFile(path.join(imagesDir, 'good.png'), 'png');

    const exists = async filePath => fs.access(filePath).then(() => true, () => false);
    const service = createImageService({
        imagesDir,
        contentDirs: [],
        openPath: async () => '',
        unlinkFile: async filePath => {
            if (path.basename(filePath) === 'bad.png') {
                throw new Error('simulated unlink failure');
            }
            await fs.unlink(filePath);
        },
    });

    const result = await service.cleanup();
    assert.equal(result.success, true);
    assert.equal(result.total, 2);
    // The failed unlink is logged, never counted as removed.
    assert.equal(result.deleted, 1);
    assert.equal(await exists(path.join(imagesDir, 'bad.png')), true);
    assert.equal(await exists(path.join(imagesDir, 'good.png')), false);
});

test('image cleanup aborts and deletes nothing when a note cannot be read', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-abort-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    const notesDir = path.join(root, 'notes');
    await fs.mkdir(imagesDir, { recursive: true });
    await fs.mkdir(notesDir, { recursive: true });
    await fs.writeFile(path.join(imagesDir, 'orphan.png'), 'png');
    await fs.writeFile(path.join(notesDir, 'locked.html'), '<p>may reference orphan.png</p>');

    const locked = new Error('EBUSY: resource busy or locked');
    locked.code = 'EBUSY';
    const exists = async filePath => fs.access(filePath).then(() => true, () => false);
    const failingFs = {
        readdir: (...args) => fs.readdir(...args),
        readFile: async filePath => {
            if (path.basename(filePath) === 'locked.html') throw locked;
            return fs.readFile(filePath, 'utf8');
        },
    };
    const service = createImageService({
        imagesDir,
        contentDirs: [notesDir],
        openPath: async () => '',
        fsPromises: failingFs,
    });

    const result = await service.cleanup();
    assert.equal(result.success, false);
    assert.match(result.error, /locked\.html/);
    assert.equal(
        await exists(path.join(imagesDir, 'orphan.png')),
        true,
        'an unreadable note aborts the run before any image is deleted'
    );
});

test('image cleanup treats a missing images folder as nothing to clean', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-missing-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));

    const service = createImageService({
        imagesDir: path.join(root, 'images'),
        contentDirs: [path.join(root, 'missing-notes')],
        openPath: async () => '',
    });

    assert.deepEqual(await service.cleanup(), { success: true, deleted: 0, total: 0 });
});

test('legacy image migration is a no-op when the old folder is missing', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-migrate-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    const legacyDir = path.join(root, 'old-images');

    const service = createImageService({
        imagesDir,
        legacyImagesDir: legacyDir,
        contentDirs: [],
        openPath: async () => '',
    });

    // Must not throw and must not create either folder.
    await service.migrateLegacyImages();
    assert.equal(await existsPath(imagesDir), false);
    assert.equal(await existsPath(legacyDir), false);
});

test('legacy image migration skips when the new folder already has images', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-migrate-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    const legacyDir = path.join(root, 'old-images');
    await fs.mkdir(imagesDir, { recursive: true });
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(path.join(imagesDir, 'new.png'), 'new');
    await fs.writeFile(path.join(legacyDir, 'old.png'), 'old');

    const service = createImageService({
        imagesDir,
        legacyImagesDir: legacyDir,
        contentDirs: [],
        openPath: async () => '',
    });

    await service.migrateLegacyImages();
    // Conflict guard: nothing moved, the old folder stays untouched.
    assert.equal(await fs.readFile(path.join(imagesDir, 'new.png'), 'utf8'), 'new');
    assert.equal(await existsPath(path.join(imagesDir, 'old.png')), false);
    assert.equal(await fs.readFile(path.join(legacyDir, 'old.png'), 'utf8'), 'old');
});

test('legacy image migration moves files but keeps subdirectories and the folder', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-migrate-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    const legacyDir = path.join(root, 'old-images');
    await fs.mkdir(imagesDir, { recursive: true });
    await fs.mkdir(path.join(legacyDir, 'subdir'), { recursive: true });
    await fs.writeFile(path.join(legacyDir, 'a.png'), 'image-a-bytes');
    await fs.writeFile(path.join(legacyDir, 'b.png'), 'image-b-bytes');

    const service = createImageService({
        imagesDir,
        legacyImagesDir: legacyDir,
        contentDirs: [],
        openPath: async () => '',
    });

    await service.migrateLegacyImages();
    // Both files moved with their bytes intact; the subdirectory is NOT
    // migrated content, so it and its parent folder must survive — the
    // migration may never delete what it did not move.
    assert.equal(await fs.readFile(path.join(imagesDir, 'a.png'), 'utf8'), 'image-a-bytes');
    assert.equal(await fs.readFile(path.join(imagesDir, 'b.png'), 'utf8'), 'image-b-bytes');
    assert.equal(await existsPath(path.join(legacyDir, 'subdir')), true);
    assert.equal(await existsPath(legacyDir), true, 'a folder with skipped content is kept');
});

test('legacy image migration keeps a locked file and the folder in place', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-migrate-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    const legacyDir = path.join(root, 'old-images');
    await fs.mkdir(imagesDir, { recursive: true });
    await fs.mkdir(legacyDir, { recursive: true });
    await fs.writeFile(path.join(legacyDir, 'good.png'), 'good-bytes');
    await fs.writeFile(path.join(legacyDir, 'locked.png'), 'locked-bytes');

    const locked = new Error('EBUSY: resource busy or locked');
    locked.code = 'EBUSY';
    const guardedFs = {
        readdir: (...args) => fs.readdir(...args),
        stat: (...args) => fs.stat(...args),
        rm: (...args) => fs.rm(...args),
        rename: async (from, to) => {
            if (path.basename(from) === 'locked.png') throw locked;
            return fs.rename(from, to);
        },
    };
    const service = createImageService({
        imagesDir,
        legacyImagesDir: legacyDir,
        contentDirs: [],
        openPath: async () => '',
        fsPromises: guardedFs,
    });

    await service.migrateLegacyImages();
    assert.equal(await fs.readFile(path.join(imagesDir, 'good.png'), 'utf8'), 'good-bytes');
    assert.equal(await existsPath(path.join(imagesDir, 'locked.png')), false);
    // The failed move must not cost the user their file or the folder that
    // still contains it.
    assert.equal(await existsPath(legacyDir), true, 'the folder is kept');
    assert.equal(
        await fs.readFile(path.join(legacyDir, 'locked.png'), 'utf8'),
        'locked-bytes',
        'the locked file survives in place'
    );
});

test('legacy image migration removes an empty old folder', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-image-migrate-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const imagesDir = path.join(root, 'images');
    const legacyDir = path.join(root, 'old-images');
    await fs.mkdir(imagesDir, { recursive: true });
    await fs.mkdir(legacyDir, { recursive: true });

    const service = createImageService({
        imagesDir,
        legacyImagesDir: legacyDir,
        contentDirs: [],
        openPath: async () => '',
    });

    await service.migrateLegacyImages();
    assert.equal(await existsPath(legacyDir), false);
});

async function existsPath(filePath) {
    return fs.access(filePath).then(() => true, () => false);
}

test('backup service reports latest complete status', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'quick-notes-backup-status-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await fs.writeFile(path.join(root, 'Note.html'), '<p>note</p>');
    const service = createBackupService(root, {
        nowMs: () => Date.parse('2020-01-15T12:00:00'),
    });

    assert.deepEqual(await service.getLatestStatus(), {
        success: true,
        hasBackup: false,
    });

    assert.equal((await service.create('2020-01-10')).success, true);
    assert.equal((await service.create('2020-01-14')).success, true);

    const status = await service.getLatestStatus();
    assert.equal(status.success, true);
    assert.equal(status.hasBackup, true);
    assert.equal(status.date, '2020-01-14');
    assert.equal(status.count, 1);
    assert.ok(typeof status.completedAt === 'string');
});
