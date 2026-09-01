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
