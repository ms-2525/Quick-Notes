/**
 * Pure keyboard shortcut resolution for the renderer.
 * UI state is passed in so handlers stay testable without DOM access.
 */

const ESCAPE_ACTION_PRIORITY = [
    'tableContextMenu',
    'focusMenu',
    // The find bar is a light overlay on the editor: it closes before the
    // heavy mode switches (focus mode) and after the transient popups that
    // sit on top of it (table menu, quick menus).
    'noteSearch',
    'focusMode',
    'trashPreview',
    'dockSplitDrag',
    'helpPanel',
    'settingsPanel',
    'trashPanel',
    'colorPopup',
    'tagSelector',
    'titlebarOverflowMenu',
];

const CTRL_SHORTCUT_ACTIONS = {
    'shift+r': 'resetWindowSize',
    'shift+t': 'toggleFloatingAlwaysOnTop',
    d: 'toggleSidebar',
    n: 'newNote',
    s: 'saveNow',
    b: 'bold',
    i: 'italic',
    u: 'underline',
    f: 'focusSearch',
    'shift+f': 'findInNote',
    ';': 'insertDateTime',
};

function resolveEscapeAction(uiState) {
    if (!uiState || typeof uiState !== 'object') {
        return null;
    }

    for (const action of ESCAPE_ACTION_PRIORITY) {
        if (uiState[action] === true) {
            return action;
        }
    }

    return null;
}

function buildCtrlCombo(event) {
    if (!event?.ctrlKey) {
        return null;
    }

    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
    if (!key) {
        return null;
    }

    return event.shiftKey ? `shift+${key}` : key;
}

function resolveKeyboardIntent(event, uiState = {}) {
    if (!event || typeof event !== 'object') {
        return null;
    }

    if (event.key === 'F11') {
        return { kind: 'toggleFocusMode' };
    }

    if (event.key === 'Escape') {
        const escapeAction = resolveEscapeAction(uiState);
        if (!escapeAction) {
            return null;
        }
        return { kind: 'escape', action: escapeAction };
    }

    const combo = buildCtrlCombo(event);
    if (!combo) {
        return null;
    }

    const action = CTRL_SHORTCUT_ACTIONS[combo];
    if (!action) {
        return null;
    }

    if (action === 'toggleFloatingAlwaysOnTop' && uiState.isDocked === true) {
        return null;
    }

    return { kind: 'shortcut', action, combo };
}

module.exports = {
    CTRL_SHORTCUT_ACTIONS,
    ESCAPE_ACTION_PRIORITY,
    buildCtrlCombo,
    resolveEscapeAction,
    resolveKeyboardIntent,
};