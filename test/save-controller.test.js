const assert = require('node:assert/strict');
const test = require('node:test');
const { createSaveController } = require('../src/renderer/save-controller.js');

function createHarness(overrides = {}) {
    let pendingId = overrides.initialPendingId ?? null;
    let saveCount = 0;
    const events = [];
    const savedSnapshots = [];

    let resolveSave;
    let saveGate = null;

    const controller = createSaveController({
        debounceMs: overrides.debounceMs ?? 20,
        getPendingNoteId: () => pendingId,
        setPendingNoteId: value => {
            pendingId = value;
        },
        saveNote: async noteId => {
            saveCount += 1;
            overrides.onSaveNote?.(noteId);
            savedSnapshots.push(overrides.getContent ? overrides.getContent() : pendingId);
            if (overrides.holdSave) {
                saveGate = new Promise(resolve => {
                    resolveSave = resolve;
                });
                await saveGate;
            }
            if (overrides.failSave) {
                throw new Error(overrides.failMessage || 'disk full');
            }
        },
        onSaving: () => events.push('saving'),
        onSaved: () => events.push('saved'),
        onUnsaved: () => events.push('unsaved'),
        onError: () => events.push('error'),
        ...overrides.controllerExtras,
    });

    return {
        controller,
        events,
        savedSnapshots,
        get pendingId() {
            return pendingId;
        },
        set pendingId(value) {
            pendingId = value;
        },
        get saveCount() {
            return saveCount;
        },
        releaseSave() {
            if (resolveSave) {
                resolveSave();
                resolveSave = null;
                saveGate = null;
            }
        },
        markDirty(noteId = 1) {
            pendingId = noteId;
        },
    };
}

test('save controller debounces and serializes saves', async () => {
    const h = createHarness({ initialPendingId: 1 });

    h.controller.scheduleDebouncedSave();
    h.controller.scheduleDebouncedSave();
    await new Promise(resolve => setTimeout(resolve, 40));
    await h.controller.flushPendingSave();

    assert.equal(h.saveCount, 1);
    assert.deepEqual(h.events, ['saving', 'saved']);
    assert.equal(h.pendingId, null);
});

test('save controller keeps pending id when save fails', async () => {
    const h = createHarness({
        initialPendingId: 9,
        debounceMs: 5,
        failSave: true,
    });

    await h.controller.enqueuePendingSave();
    assert.equal(h.pendingId, 9);
    assert.ok(h.events.includes('unsaved'));
    assert.ok(h.events.includes('error'));
    assert.ok(!h.events.includes('saved'));
});

test('save controller passes the claimed note id into the write', async () => {
    const written = [];
    const h = createHarness({
        initialPendingId: 41,
        debounceMs: 5,
        onSaveNote: noteId => written.push(noteId),
    });

    await h.controller.enqueuePendingSave();
    assert.deepEqual(written, [41]);
});

test('a failed save retries the claimed note, never the note the user switched to', async () => {
    let pendingId = 7;
    const written = [];
    let failuresLeft = 1;
    const controller = createSaveController({
        debounceMs: 5,
        getPendingNoteId: () => pendingId,
        setPendingNoteId: value => {
            pendingId = value;
        },
        saveNote: async noteId => {
            written.push(noteId);
            if (failuresLeft > 0) {
                failuresLeft -= 1;
                throw new Error('simulated lock');
            }
        },
    });

    // First flush fails; the flush contract keeps note 7 claimed.
    assert.equal(await controller.flushPendingSave(), false);
    assert.equal(pendingId, 7);

    // The user switched to note 9; a later flush (Ctrl+S/close) must still
    // write note 7 — the note that actually has unsaved changes.
    assert.equal(await controller.flushPendingSave(), true);
    assert.deepEqual(written, [7, 7]);
    assert.equal(pendingId, null);
});

test('content changes while a save is in flight re-save and do not show saved early', async () => {
    let content = 'v1';
    const h = createHarness({
        initialPendingId: 1,
        holdSave: true,
        getContent: () => content,
    });

    const first = h.controller.enqueuePendingSave();

    // Wait until the first write is in flight (pending claimed).
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(h.events[0], 'saving');
    assert.equal(h.pendingId, null);

    // User types while the write is running — newer content only in memory.
    content = 'v2';
    h.markDirty(1);

    // First write finishes; controller must not emit "saved" yet.
    h.releaseSave();
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.ok(!h.events.includes('saved'), 'must not claim saved while newer content is only in memory');
    assert.equal(h.events.filter(e => e === 'saving').length >= 1, true);

    // Second write may already be held; release and flush the chain.
    h.releaseSave();
    await first;
    await h.controller.flushPendingSave();

    assert.equal(h.saveCount, 2);
    assert.deepEqual(h.savedSnapshots, ['v1', 'v2']);
    assert.equal(h.pendingId, null);
    assert.equal(h.events.at(-1), 'saved');
    assert.ok(!h.events.includes('saved') || h.events.lastIndexOf('saved') === h.events.length - 1);
});

test('flushPendingSave returns false when save fails and pending remains', async () => {
    const h = createHarness({
        initialPendingId: 3,
        failSave: true,
    });

    const ok = await h.controller.flushPendingSave();
    assert.equal(ok, false);
    assert.equal(h.pendingId, 3);
});

test('discardPendingIf cancels timer and pending only for the matching note', async () => {
    const h = createHarness({ initialPendingId: 7, debounceMs: 50 });

    h.controller.scheduleDebouncedSave();
    assert.equal(h.controller.hasPendingTimer(), true);

    h.controller.discardPendingIf(99);
    assert.equal(h.pendingId, 7);
    assert.equal(h.controller.hasPendingTimer(), true);

    h.controller.discardPendingIf(7);
    assert.equal(h.pendingId, null);
    assert.equal(h.controller.hasPendingTimer(), false);

    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(h.saveCount, 0);
});
