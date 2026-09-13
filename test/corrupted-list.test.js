const assert = require('node:assert/strict');
const test = require('node:test');
const {
    buildCorruptedListItem,
    createCorruptedListController,
    describeCorruptedEntry,
    formatByteSize,
    isCorruptedEntryRestorable,
} = require('../src/renderer/corrupted-list.js');

// ---- Minimal DOM stand-in (Node has no document) -------------------------
// Enough for the row builder and the render pipeline: plain objects with
// className/textContent/dataset properties and appendChild bookkeeping.

function makeElement(tag) {
    return {
        tagName: tag,
        className: '',
        textContent: '',
        title: '',
        type: '',
        disabled: false,
        dataset: {},
        children: [],
        appendChild(child) {
            this.children.push(child);
            return child;
        },
    };
}

/** Installs a fake global document; returns an uninstall function. */
function installFakeDocument() {
    globalThis.document = {
        createElement: tag => makeElement(tag),
        createDocumentFragment: () => makeElement('#fragment'),
    };
    return () => {
        delete globalThis.document;
    };
}

/** List element double that records how often its rows were cleared. */
function makeListEl({ containsResult = true } = {}) {
    const el = makeElement('div');
    let clearCount = 0;
    return {
        el,
        get clearCount() {
            return clearCount;
        },
        contains() {
            return containsResult;
        },
        set innerHTML(_) {
            clearCount += 1;
            el.children = [];
        },
        get innerHTML() {
            return '';
        },
        appendChild(node) {
            el.children.push(node);
            return node;
        },
    };
}

test('formatByteSize formats common sizes', () => {
    assert.equal(formatByteSize(500), '500 B');
    assert.equal(formatByteSize(2048), '2.0 KB');
    assert.equal(formatByteSize(2 * 1024 * 1024), '2.0 MB');
    assert.equal(formatByteSize('not-a-number'), '');
    assert.equal(formatByteSize(-5), '');
});

test('describeCorruptedEntry joins size and recoverability', () => {
    assert.equal(describeCorruptedEntry({ size: 2048, recovered: true }), '2.0 KB · Can restore');
    assert.equal(describeCorruptedEntry({ recovered: true }), 'Can restore');
    assert.equal(describeCorruptedEntry({ size: 500, recovered: false, error: 'bad metadata' }), '500 B · bad metadata');
    assert.equal(describeCorruptedEntry({ recovered: false }), 'Cannot restore');
    assert.equal(describeCorruptedEntry(null), '');
});

test('isCorruptedEntryRestorable needs a filename and no recovered:false flag', () => {
    assert.equal(isCorruptedEntryRestorable({ filename: 'a.html', recovered: true }), true);
    assert.equal(isCorruptedEntryRestorable({ filename: 'a.html' }), true);
    assert.equal(isCorruptedEntryRestorable({ filename: '', recovered: true }), false);
    assert.equal(isCorruptedEntryRestorable({ filename: 'a.html', recovered: false }), false);
    assert.equal(isCorruptedEntryRestorable(null), false);
});

test('buildCorruptedListItem keeps the Settings-card chrome and disables unrestorable rows', () => {
    const cleanup = installFakeDocument();
    try {
        const row = buildCorruptedListItem({ filename: 'note.html', size: 2048, recovered: true });
        assert.equal(row.className, 'corrupted-item');
        assert.equal(row.dataset.filename, 'note.html');

        const [meta, button] = row.children;
        assert.equal(meta.className, 'corrupted-item-meta');
        assert.equal(meta.children[0].textContent, 'note.html');
        assert.equal(meta.children[1].textContent, '2.0 KB · Can restore');

        assert.equal(button.className, 'setting-btn');
        assert.equal(button.dataset.corruptedAction, 'restore');
        assert.equal(button.textContent, 'Restore');
        assert.equal(button.disabled, false);
        assert.equal(button.dataset.tooltip, 'Restore this note into your notes list');

        const broken = buildCorruptedListItem({ filename: '', size: 5, recovered: false, error: 'bad meta' });
        assert.equal(broken.dataset.filename, '');
        const brokenButton = broken.children[1];
        assert.equal(brokenButton.disabled, true);
        assert.equal(brokenButton.dataset.tooltip, 'This file cannot be restored automatically');
        assert.equal(broken.children[0].children[1].textContent, '5 B · bad meta');
    } finally {
        cleanup();
    }
});

test('render paints the empty state for an empty recovery folder', async () => {
    const cleanup = installFakeDocument();
    try {
        const listEl = makeListEl();
        const controller = createCorruptedListController({
            getListEl: () => listEl,
            loadCorruptedNotes: async () => [],
            hasLoadCorrupted: () => true,
            restoreCorruptedNote: async () => ({}),
            onRestoreError: () => {
                throw new Error('should not fail an empty load');
            },
            onLoadError: () => {
                throw new Error('should not error an empty load');
            },
        });

        await controller.render();
        const [empty] = listEl.el.children;
        assert.equal(empty.className, 'corrupted-empty');
        assert.equal(empty.textContent, 'No corrupted notes');
    } finally {
        cleanup();
    }
});

test('render without a list element is a safe no-op', async () => {
    let loadCalls = 0;
    const controller = createCorruptedListController({
        getListEl: () => null,
        loadCorruptedNotes: async () => {
            loadCalls += 1;
            return [];
        },
        hasLoadCorrupted: () => true,
        restoreCorruptedNote: async () => ({}),
        onLoadError: () => {
            throw new Error('should not load-error without a list');
        },
    });

    await controller.render();
    assert.equal(loadCalls, 0);
    assert.equal(typeof controller.bindEvents, 'function');
});

test('render shows the bridge-missing message without touching the loader', async () => {
    const cleanup = installFakeDocument();
    try {
        const listEl = makeListEl();
        let loadCalls = 0;
        const controller = createCorruptedListController({
            getListEl: () => listEl,
            loadCorruptedNotes: async () => {
                loadCalls += 1;
                return [];
            },
            hasLoadCorrupted: () => false,
            restoreCorruptedNote: async () => ({}),
            onLoadError: () => {
                throw new Error('bridge-missing is not a load error');
            },
        });

        await controller.render();
        assert.equal(loadCalls, 0);
        assert.equal(listEl.el.children[0].textContent, 'Recovery unavailable (app bridge not loaded)');
    } finally {
        cleanup();
    }
});

test('render reports a failed load with a visible empty state', async () => {
    const cleanup = installFakeDocument();
    try {
        const listEl = makeListEl();
        const reported = [];
        const controller = createCorruptedListController({
            getListEl: () => listEl,
            loadCorruptedNotes: async () => {
                throw new Error('disk gone');
            },
            hasLoadCorrupted: () => true,
            restoreCorruptedNote: async () => ({}),
            onLoadError: error => reported.push(error),
        });

        await controller.render();
        assert.equal(reported.length, 1);
        assert.equal(reported[0].message, 'disk gone');
        assert.equal(listEl.el.children[0].textContent, 'Could not load corrupted notes list');
    } finally {
        cleanup();
    }
});

/** Binds the controller with a recorder and returns the captured click handler. */
function bindClickHandler(controller) {
    const handlers = {};
    controller.bindEvents((el, type, handler) => {
        handlers[type] = handler;
    });
    return handlers.click;
}

/** Fake click event whose target resolves the restore button via closest(). */
function makeRestoreClick(button) {
    return {
        target: {
            closest: selector => (selector === '[data-corrupted-action="restore"]' ? button : null),
        },
    };
}

function makeFakeButton(filename) {
    return {
        dataset: { corruptedAction: 'restore' },
        disabled: false,
        textContent: 'Restore',
        closest: selector => (selector === '.corrupted-item' ? { dataset: { filename } } : null),
    };
}

test('delegated restore click restores, fires onRestored and repaints the list', async () => {
    const cleanup = installFakeDocument();
    try {
        const listEl = makeListEl();
        const restoredFiles = [];
        let restoredHooks = 0;
        const controller = createCorruptedListController({
            getListEl: () => listEl,
            loadCorruptedNotes: async () => [],
            hasLoadCorrupted: () => true,
            restoreCorruptedNote: async filename => {
                restoredFiles.push(filename);
                return { success: true };
            },
            onRestored: () => {
                restoredHooks += 1;
            },
            onRestoreError: () => {
                throw new Error('should not fail a successful restore');
            },
            onLoadError: () => {},
        });
        const click = bindClickHandler(controller);
        const button = makeFakeButton('broken.html');

        await click(makeRestoreClick(button));

        assert.deepEqual(restoredFiles, ['broken.html']);
        assert.equal(restoredHooks, 1);
        // The list is repainted after a successful restore (fresh folder state).
        assert.equal(listEl.clearCount > 0, true);
        // The failure path was not taken: the button was never re-enabled.
        assert.equal(button.textContent, 'Restoring...');
    } finally {
        cleanup();
    }
});

test('failed restore reports through onRestoreError and re-enables the button', async () => {
    const failures = [];
    const controller = createCorruptedListController({
        getListEl: () => makeListEl(),
        loadCorruptedNotes: async () => [],
        hasLoadCorrupted: () => true,
        restoreCorruptedNote: async () => ({ success: false, error: 'disk full' }),
        onRestoreError: error => failures.push(error),
        onLoadError: () => {},
    });
    const click = bindClickHandler(controller);
    const button = makeFakeButton('broken.html');

    await click(makeRestoreClick(button));

    assert.equal(failures.length, 1);
    assert.equal(failures[0].message, 'disk full');
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, 'Restore');
});

test('a thrown restore error takes the same failure path as an API refusal', async () => {
    const failures = [];
    const controller = createCorruptedListController({
        getListEl: () => makeListEl(),
        loadCorruptedNotes: async () => [],
        hasLoadCorrupted: () => true,
        restoreCorruptedNote: async () => {
            throw new Error('write failed');
        },
        onRestoreError: error => failures.push(error),
        onLoadError: () => {},
    });
    const click = bindClickHandler(controller);
    const button = makeFakeButton('broken.html');

    await click(makeRestoreClick(button));

    assert.equal(failures.length, 1);
    assert.equal(failures[0].message, 'write failed');
    assert.equal(button.disabled, false);
    assert.equal(button.textContent, 'Restore');
});

test('a post-restore callback failure is not treated as a restore failure', async () => {
    const cleanup = installFakeDocument();
    try {
        const listEl = makeListEl();
        const failures = [];
        const controller = createCorruptedListController({
            getListEl: () => listEl,
            loadCorruptedNotes: async () => [],
            hasLoadCorrupted: () => true,
            restoreCorruptedNote: async () => ({ success: true }),
            onRestored: () => {
                throw new Error('reload blew up');
            },
            onRestoreError: error => failures.push(error),
            onLoadError: () => {},
        });
        const click = bindClickHandler(controller);
        const button = makeFakeButton('broken.html');

        await click(makeRestoreClick(button));

        // The file is already restored: no failure report, no button reset,
        // and the recovery list still repaints.
        assert.equal(failures.length, 0);
        assert.equal(button.disabled, true);
        assert.equal(button.textContent, 'Restoring...');
        assert.equal(listEl.clearCount > 0, true);
    } finally {
        cleanup();
    }
});

test('clicks outside a restorable row never call the restore API', async () => {
    let restoreCalls = 0;
    const makeController = listEl => createCorruptedListController({
        getListEl: () => listEl,
        loadCorruptedNotes: async () => [],
        hasLoadCorrupted: () => true,
        restoreCorruptedNote: async () => {
            restoreCalls += 1;
            return { success: true };
        },
        onRestoreError: () => {},
        onLoadError: () => {},
    });

    // Not a restore button.
    const click = bindClickHandler(makeController(makeListEl()));
    await click({ target: { closest: () => null } });

    // Restore button outside the list (contains() = false).
    const closedClick = bindClickHandler(makeController(makeListEl({ containsResult: false })));
    await closedClick(makeRestoreClick(makeFakeButton('x.html')));

    // Row without a filename.
    await click(makeRestoreClick(makeFakeButton('')));

    assert.equal(restoreCalls, 0);
});
