const assert = require('node:assert/strict');
const test = require('node:test');
const {
    ESCAPE_ACTION_PRIORITY,
    buildCtrlCombo,
    resolveEscapeAction,
    resolveKeyboardIntent,
} = require('../src/renderer/keyboard-shortcuts.js');

function makeEvent(overrides) {
    return {
        key: '',
        ctrlKey: false,
        shiftKey: false,
        ...overrides,
    };
}

test('escape handlers follow a fixed priority order', () => {
    assert.deepEqual(ESCAPE_ACTION_PRIORITY.slice(0, 5), [
        'tableContextMenu',
        'focusMenu',
        // The find bar is a light editor overlay: it closes before the heavy
        // mode switches and after the transient popups that sit above it.
        'noteSearch',
        'focusMode',
        'trashPreview',
    ]);
});

test('resolveEscapeAction returns the highest-priority active panel', () => {
    const uiState = {
        focusMode: true,
        trashPreview: true,
        helpPanel: true,
    };

    assert.equal(resolveEscapeAction(uiState), 'focusMode');
});

test('resolveEscapeAction returns null when nothing is dismissible', () => {
    assert.equal(resolveEscapeAction({}), null);
    assert.equal(resolveEscapeAction(null), null);
});

test('buildCtrlCombo normalizes shift and lowercase keys', () => {
    assert.equal(buildCtrlCombo(makeEvent({ ctrlKey: true, key: 'N' })), 'n');
    assert.equal(buildCtrlCombo(makeEvent({ ctrlKey: true, shiftKey: true, key: 'R' })), 'shift+r');
    assert.equal(buildCtrlCombo(makeEvent({ key: 'n' })), null);
});

test('resolveKeyboardIntent maps F11 to focus mode toggle', () => {
    assert.deepEqual(resolveKeyboardIntent(makeEvent({ key: 'F11' })), {
        kind: 'toggleFocusMode',
    });
});

test('resolveKeyboardIntent maps Escape to the active dismiss target', () => {
    assert.deepEqual(
        resolveKeyboardIntent(makeEvent({ key: 'Escape' }), { settingsPanel: true }),
        { kind: 'escape', action: 'settingsPanel' }
    );
});

test('resolveKeyboardIntent ignores Escape when nothing is open', () => {
    assert.equal(resolveKeyboardIntent(makeEvent({ key: 'Escape' }), {}), null);
});

test('resolveKeyboardIntent maps Ctrl shortcuts to named actions', () => {
    assert.deepEqual(
        resolveKeyboardIntent(makeEvent({ ctrlKey: true, key: 'n' })),
        { kind: 'shortcut', action: 'newNote', combo: 'n' }
    );
    assert.deepEqual(
        resolveKeyboardIntent(makeEvent({ ctrlKey: true, shiftKey: true, key: 'r' })),
        { kind: 'shortcut', action: 'resetWindowSize', combo: 'shift+r' }
    );
    assert.deepEqual(
        resolveKeyboardIntent(makeEvent({ ctrlKey: true, key: ';' })),
        { kind: 'shortcut', action: 'insertDateTime', combo: ';' }
    );
});

test('resolveKeyboardIntent maps Ctrl+Shift+F to find-in-note', () => {
    assert.deepEqual(
        resolveKeyboardIntent(makeEvent({ ctrlKey: true, shiftKey: true, key: 'F' })),
        { kind: 'shortcut', action: 'findInNote', combo: 'shift+f' }
    );
    // Plain Ctrl+F stays the notes-list search.
    assert.deepEqual(
        resolveKeyboardIntent(makeEvent({ ctrlKey: true, key: 'f' })),
        { kind: 'shortcut', action: 'focusSearch', combo: 'f' }
    );
});

test('toggleFloatingAlwaysOnTop is blocked while docked', () => {
    assert.equal(
        resolveKeyboardIntent(
            makeEvent({ ctrlKey: true, shiftKey: true, key: 't' }),
            { isDocked: true }
        ),
        null
    );
    assert.deepEqual(
        resolveKeyboardIntent(
            makeEvent({ ctrlKey: true, shiftKey: true, key: 't' }),
            { isDocked: false }
        ),
        { kind: 'shortcut', action: 'toggleFloatingAlwaysOnTop', combo: 'shift+t' }
    );
});