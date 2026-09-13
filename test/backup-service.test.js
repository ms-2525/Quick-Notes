const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createBackupService, COMPLETE_MARKER } = require('../src/main/backup-service.js');

async function writeNote(root, name, body = '<p>n</p>') {
    await fs.writeFile(path.join(root, name), body);
}

test('successful backup copies every active note and marks the day complete', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-ok-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'A.html', '<p>a</p>');
    await writeNote(root, 'B.html', '<p>b</p>');
    // Non-notes must not block completeness.
    await fs.mkdir(path.join(root, 'Trash'), { recursive: true });
    await writeNote(path.join(root, 'Trash'), 'gone.html', '<p>trash</p>');

    const service = createBackupService(root);
    const result = await service.create('2026-03-01');

    assert.deepEqual(result, { success: true, count: 2 });
    assert.equal((await service.exists('2026-03-01')).exists, true);

    const dayDir = path.join(root, '.backup', '2026-03-01');
    assert.equal(await fs.readFile(path.join(dayDir, 'A.html'), 'utf8'), '<p>a</p>');
    assert.equal(await fs.readFile(path.join(dayDir, 'B.html'), 'utf8'), '<p>b</p>');
    await fs.stat(path.join(dayDir, COMPLETE_MARKER));
});

test('partial failure is not treated as a complete backup day and can be retried', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-partial-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'ok.html', '<p>ok</p>');
    await writeNote(root, 'bad.html', '<p>bad</p>');

    let failBadOnce = true;
    const service = createBackupService(root, {
        copyFile: async (source, target) => {
            if (path.basename(source) === 'bad.html' && failBadOnce) {
                failBadOnce = false;
                throw new Error('simulated copy failure');
            }
            return fs.copyFile(source, target);
        },
    });

    const first = await service.create('2026-03-02');
    assert.equal(first.success, false);
    assert.equal(first.count, 1);
    assert.deepEqual(first.failed, ['bad.html']);
    assert.equal((await service.exists('2026-03-02')).exists, false);

    const dayDir = path.join(root, '.backup', '2026-03-02');
    await assert.rejects(() => fs.stat(path.join(dayDir, COMPLETE_MARKER)));
    // Partial copy of the good file may still be present for retry.
    assert.equal(await fs.readFile(path.join(dayDir, 'ok.html'), 'utf8'), '<p>ok</p>');

    const second = await service.create('2026-03-02');
    assert.deepEqual(second, { success: true, count: 2 });
    assert.equal((await service.exists('2026-03-02')).exists, true);
    assert.equal(await fs.readFile(path.join(dayDir, 'bad.html'), 'utf8'), '<p>bad</p>');
});

test('empty notes folder still produces a complete zero-count backup day', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-empty-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));

    const service = createBackupService(root);
    assert.deepEqual(await service.create('2026-03-03'), { success: true, count: 0 });
    assert.equal((await service.exists('2026-03-03')).exists, true);
});

test('directory-only existence without marker is not a complete day', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-legacy-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const dayDir = path.join(root, '.backup', '2026-03-04');
    await fs.mkdir(dayDir, { recursive: true });
    await fs.writeFile(path.join(dayDir, 'orphan.html'), '<p>x</p>');

    const service = createBackupService(root);
    assert.equal((await service.exists('2026-03-04')).exists, false);
});

test('cleanup removes expired complete and incomplete days; keeps recent ones', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-clean-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'n.html');

    // Fixed "now" = 2026-03-20 local parse baseline via injected clock.
    const now = Date.parse('2026-03-20T12:00:00');
    const service = createBackupService(root, { nowMs: () => now });

    assert.equal((await service.create('2026-03-19')).success, true);
    // Incomplete old day (no marker)
    const incompleteOld = path.join(root, '.backup', '2026-03-01');
    await fs.mkdir(incompleteOld, { recursive: true });
    await fs.writeFile(path.join(incompleteOld, 'stale.html'), '<p>s</p>');
    // Complete older day
    assert.equal((await service.create('2026-03-05')).success, true);

    const cleaned = await service.cleanup(10);
    assert.equal(cleaned.success, true);
    // 2026-03-01 is 19 days old → deleted; 2026-03-05 is 15 days → deleted; 2026-03-19 is 1 day → kept
    assert.equal(cleaned.deleted, 2);
    assert.equal((await service.exists('2026-03-19')).exists, true);
    assert.equal((await service.exists('2026-03-05')).exists, false);
    await assert.rejects(() => fs.stat(incompleteOld));
});

test('create rejects invalid date strings', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-date-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const service = createBackupService(root);
    const result = await service.create('../evil');
    assert.equal(result.success, false);
    assert.equal((await service.exists('../evil')).exists, false);
});

/** Pass-through fs double with targeted failure injection. */
function createFsDouble(baseFs, overrides = {}) {
    return {
        readdir: (...args) => baseFs.readdir(...args),
        stat: (...args) => baseFs.stat(...args),
        mkdir: (...args) => baseFs.mkdir(...args),
        unlink: (...args) => baseFs.unlink(...args),
        writeFile: (...args) => baseFs.writeFile(...args),
        rename: (...args) => baseFs.rename(...args),
        readFile: (...args) => baseFs.readFile(...args),
        rm: (...args) => baseFs.rm(...args),
        copyFile: (...args) => baseFs.copyFile(...args),
        ...overrides,
    };
}

test('an unreadable notes folder fails the backup and writes no completion marker', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-readdir-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'A.html');

    const denied = new Error('EACCES: permission denied, scandir');
    denied.code = 'EACCES';
    const service = createBackupService(root, {
        fsPromises: createFsDouble(fs, {
            readdir: async (dir, options) => {
                if (dir === root) throw denied;
                return fs.readdir(dir, options);
            },
        }),
    });

    const result = await service.create('2026-03-10');
    assert.equal(result.success, false);
    assert.equal(result.count, 0);
    assert.match(result.error, /EACCES/);
    assert.equal((await service.exists('2026-03-10')).exists, false);
});

test('a failed completion-marker removal fails the run before any copy', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-marker-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'A.html');

    let copyCalls = 0;
    const locked = new Error('EBUSY: marker locked');
    locked.code = 'EBUSY';
    const service = createBackupService(root, {
        fsPromises: createFsDouble(fs, {
            unlink: async filePath => {
                if (String(filePath).endsWith('.complete')) throw locked;
                return fs.unlink(filePath);
            },
        }),
        copyFile: async (source, target) => {
            copyCalls += 1;
            return fs.copyFile(source, target);
        },
    });

    const result = await service.create('2026-03-11');
    assert.equal(result.success, false);
    assert.equal(result.count, 0);
    assert.match(result.error, /EBUSY/);
    assert.equal(copyCalls, 0, 'no note is copied when the completion marker cannot be cleared');
    assert.equal((await service.exists('2026-03-11')).exists, false);
});

test('an unreadable backup root fails cleanup and status instead of reading as empty', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-root-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'A.html');
    // A file where the backup root should be: every listing attempt fails.
    await fs.writeFile(path.join(root, '.backup'), 'not a folder');

    const service = createBackupService(root);
    const cleaned = await service.cleanup(10);
    assert.equal(cleaned.success, false);
    assert.ok(cleaned.error);

    const status = await service.getLatestStatus();
    assert.equal(status.success, false);
    assert.equal(status.hasBackup, false);
    assert.ok(status.error);
});

test('a missing backup root is empty, not an error', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'qn-backup-missing-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    await writeNote(root, 'A.html');

    const service = createBackupService(root);
    assert.deepEqual(await service.cleanup(10), { success: true, deleted: 0 });
    assert.deepEqual(await service.getLatestStatus(), { success: true, hasBackup: false });
});
