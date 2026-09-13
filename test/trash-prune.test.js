const assert = require('node:assert/strict');
const test = require('node:test');
const { pruneExpiredTrashNotes } = require('../src/renderer/trash-prune.js');

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_MS = 35 * DAY_MS;

test('pruneExpiredTrashNotes deletes only entries past the retention window', async () => {
    const now = Date.now();
    const deleted = [];
    const result = await pruneExpiredTrashNotes({
        loadTrashNotes: async () => [
            { id: 1, deletedAt: new Date(now - 36 * DAY_MS).toISOString() },
            { id: 2, deletedAt: new Date(now - 34 * DAY_MS).toISOString() },
            { id: 3, deletedAt: 'not-a-date' },
            { id: 4, deletedAt: null },
        ],
        permanentDelete: async id => {
            deleted.push(id);
            return { success: true };
        },
        retentionMs: RETENTION_MS,
        now,
    });

    assert.deepEqual(deleted, [1]);
    assert.deepEqual(result.pruned, [1]);
    assert.deepEqual(result.failures, []);
});

test('pruneExpiredTrashNotes collects entries it could not delete', async () => {
    const now = Date.now();
    const result = await pruneExpiredTrashNotes({
        loadTrashNotes: async () => [
            { id: 7, deletedAt: new Date(now - 40 * DAY_MS).toISOString() },
            { id: 8, deletedAt: new Date(now - 41 * DAY_MS).toISOString() },
        ],
        permanentDelete: async id => (
            id === 7 ? { success: true } : { success: false, error: 'EPERM' }
        ),
        retentionMs: RETENTION_MS,
        now,
    });

    assert.deepEqual(result.pruned, [7]);
    assert.deepEqual(result.failures, [{ id: 8, error: 'EPERM' }]);
});

test('pruneExpiredTrashNotes propagates listing failures instead of treating them as empty', async () => {
    await assert.rejects(
        pruneExpiredTrashNotes({
            loadTrashNotes: async () => { throw new Error('EACCES: unreadable trash'); },
            permanentDelete: async () => ({ success: true }),
            retentionMs: RETENTION_MS,
        }),
        /EACCES/
    );
});

test('pruneExpiredTrashNotes rejects an invalid retention window', async () => {
    await assert.rejects(
        pruneExpiredTrashNotes({
            loadTrashNotes: async () => [],
            permanentDelete: async () => ({ success: true }),
            retentionMs: 0,
        }),
        /retentionMs/
    );
});
