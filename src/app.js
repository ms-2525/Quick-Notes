(() => {
/* ========================================
   Quick Notes App - Renderer Logic
   ======================================== */

// ========================================
// CONSTANTS + HELPERS
// ========================================
const { CONSTANTS, SETTINGS_LIMITS, clampNumber, normalizeSettings } = window.AppConstants;
const {
    escapeHtml,
    formatDateTimeStamp,
    formatRelativeTime,
    formatShortDate,
    isNoteDeleted,
    normalizeNoteRecord,
    safeArray,
    safeBoolean,
    sortActiveNotes
} = require('./renderer/utils.js');
const { resolveKeyboardIntent } = require('./renderer/keyboard-shortcuts.js');
const { fitTitleInput, resetTitleFit } = require('./renderer/title-fit.js');
const { computeTitlebarOverflow } = require('./renderer/titlebar-overflow.js');
const { computeAnchoredPopupPosition } = require('./renderer/popup-position.js');
const { createSaveController } = require('./renderer/save-controller.js');
const { createNotesListController } = require('./renderer/notes-list.js');
const { createTrashListController } = require('./renderer/trash-list.js');
const { createSettingsController } = require('./renderer/settings-helpers.js');
const { createTagsController } = require('./renderer/tags.js');
const { resolveResetSizePress } = require('./renderer/reset-size.js');
const { scrollHorizontalOnWheel } = require('./renderer/wheel-scroll.js');
const { createTooltipController } = require('./renderer/tooltip.js');

const DEFAULT_SETTINGS = { ...CONSTANTS.DEFAULT_SETTINGS };

const SAVE_DEBOUNCE_MS = CONSTANTS.TIMING.SAVE_DEBOUNCE_MS;
const RELATIVE_TIME_REFRESH_MS = CONSTANTS.TIMING.RELATIVE_TIME_REFRESH_MS;
const NOTE_TITLE_MAX_LENGTH = CONSTANTS.MAX_NOTE_TITLE_LENGTH;
const TRASH_RETENTION_MS = CONSTANTS.TRASH_RETENTION_MS;

// ========================================
// SAVE INDICATOR
// ========================================
function updateSaveIndicator(saveState) {
    if (!dom.saveDot) return;
    dom.saveDot.className = 'save-dot';
    
    let tooltipText = 'All changes saved';
    
    if (saveState === 'unsaved') {
        dom.saveDot.classList.add('unsaved');
        tooltipText = 'Unsaved changes — press Ctrl+S or wait for auto-save';
    } else if (saveState === 'saving') {
        dom.saveDot.classList.add('saving');
        tooltipText = 'Saving...';
    } else if (saveState === 'saved') {
        dom.saveDot.classList.add('saved');
        tooltipText = 'All changes saved';
    }
    
    // Update tooltip on both the dot and the container for better coverage
    dom.saveDot.title = tooltipText;
    if (dom.saveIndicator) {
        dom.saveIndicator.title = tooltipText;
    }
}

function getNoteById(noteId) {
    return state.notes.find((note) => note.id === noteId) || null;
}

function getActiveNotes() {
    return state.notes.filter((note) => !isNoteDeleted(note));
}

function getSortedActiveNotes(notes = getActiveNotes()) {
    return sortActiveNotes(notes);
}

async function pruneTrashFiles() {
    // Check trash folder for files older than retention period and delete them
    const now = Date.now();
    try {
        const trashNotes = await callApi('loadTrash');
        for (const note of trashNotes) {
            const deletedTime = new Date(note.deletedAt).getTime();
            if (!Number.isNaN(deletedTime) && now - deletedTime > TRASH_RETENTION_MS) {
                await callApi('permanentDelete', note.id);
            }
        }
    } catch (error) {
        console.error('Failed to prune trash:', error);
    }
}

// ========================================
// API BRIDGE
// ========================================
const api = window.electronAPI || {};

function hasApiMethod(name) {
    return typeof api[name] === 'function';
}

async function callApi(name, ...args) {
    if (!hasApiMethod(name)) {
        throw new Error(`Missing electron API method: ${name}`);
    }
    try {
        return await api[name](...args);
    } catch (error) {
        console.error(`API call failed: ${name}`, error);
        throw error;
    }
}

// ========================================
// DOM REFERENCES
// ========================================
const dom = {
    app: document.getElementById('app'),
    sidebarToggleBtn: document.getElementById('sidebar-toggle-btn'),
    notesViewBtn: document.getElementById('notes-view-btn'),
    floatingTopToggleBtn: document.getElementById('floating-top-toggle-btn'),
    helpBtn: document.getElementById('help-btn'),
    settingsBtn: document.getElementById('settings-btn'),
    minimizeBtn: document.getElementById('minimize-btn'),
    maximizeBtn: document.getElementById('maximize-btn'),
    closeBtn: document.getElementById('close-btn'),
    mainLayout: document.querySelector('.main-layout'),
    notesPanel: document.getElementById('notes-panel'),
    notesList: document.getElementById('notes-list'),
    notesCount: document.getElementById('notes-count'),
    searchInput: document.getElementById('search-input'),
    newNoteBtn: document.getElementById('new-note-btn'),
    trashBtn: document.getElementById('trash-btn'),
    trashPanel: document.getElementById('trash-panel'),
    trashList: document.getElementById('trash-list'),
    closeTrashBtn: document.getElementById('close-trash-btn'),
    editor: document.getElementById('editor'),
    tableContextMenu: document.getElementById('table-context-menu'),
    dockSplitter: document.getElementById('dock-splitter'),
    settingsPanel: document.getElementById('settings-panel'),
    transparencyInput: document.getElementById('transparency-input'),
    dockWidthInput: document.getElementById('dock-width-input'),
    dockSideSelect: document.getElementById('dock-side-select'),
    hideDockedFromScreenShareToggle: document.getElementById('hide-docked-from-screen-share-toggle'),
        
        defaultFontSizeInput: document.getElementById('default-font-size-input'),
        defaultFontSizeStepUp: document.getElementById('default-font-size-step-up'),
        defaultFontSizeStepDown: document.getElementById('default-font-size-step-down'),

        helpPanel: document.getElementById('help-panel'),
    closeHelpBtn: document.getElementById('close-help-btn'),
    transparencyStepUp: document.getElementById('transparency-step-up'),
    transparencyStepDown: document.getElementById('transparency-step-down'),
    dockWidthStepUp: document.getElementById('dock-width-step-up'),
    dockWidthStepDown: document.getElementById('dock-width-step-down'),
    defaultWidthInput: document.getElementById('default-width-input'),
    defaultWidthStepUp: document.getElementById('default-width-step-up'),
    defaultWidthStepDown: document.getElementById('default-width-step-down'),
    defaultHeightInput: document.getElementById('default-height-input'),
    defaultHeightStepUp: document.getElementById('default-height-step-up'),
    defaultHeightStepDown: document.getElementById('default-height-step-down'),
    dataLocationPath: document.getElementById('data-location-path'),
    backupStatus: document.getElementById('backup-status'),
    corruptedList: document.getElementById('corrupted-list'),
    openDataFolderBtn: document.getElementById('open-data-folder-btn'),
    cleanupImagesBtn: document.getElementById('cleanup-images-btn'),
    cleanupResult: document.getElementById('cleanup-result'),
    saveDot: document.getElementById('save-dot'),
    saveIndicator: document.getElementById('save-indicator'),
    tagFilterBtn: document.getElementById('tag-filter-btn'),
    tagFilterDropdown: document.getElementById('tag-filter-dropdown'),
    resetSizeBtnTitlebar: document.getElementById('reset-size-btn-titlebar'),
    resetSizeBtnBottom: document.getElementById('reset-size-btn-bottom'),
    newNoteBottomBtn: document.getElementById('new-note-bottom-btn'),
    noteTitleInput: document.getElementById('note-title-input'),
    titleCharCounter: document.getElementById('title-char-counter'),
    colorPalette: document.querySelectorAll('.color-btn'),
    fontColorToggleBtn: document.getElementById('font-color-toggle-btn'),
    colorPalettePopup: document.getElementById('color-palette-popup'),
    colorIndicator: document.getElementById('current-color-indicator'),
    fontSizeUpBtn: document.getElementById('font-size-up-btn'),
    fontSizeDownBtn: document.getElementById('font-size-down-btn'),
    fontSizeDisplay: document.getElementById('font-size-display'),
    insertTableBtn: document.getElementById('insert-table-btn'),
    tagSelectorBtn: document.getElementById('tag-selector-btn'),
    tagSelectorDropdown: document.getElementById('tag-selector-dropdown'),
    selectedTagsDisplay: document.getElementById('selected-tags-display'),
    tagCount: document.getElementById('tag-count'),
    tagSelectorList: document.getElementById('tag-selector-list'),
    newTagInput: document.getElementById('new-tag-input'),
    addNewTagBtn: document.getElementById('add-new-tag-btn'),
    prevNoteBtn: document.getElementById('prev-note-btn'),
    nextNoteBtn: document.getElementById('next-note-btn'),
    collapseNotesBtn: document.getElementById('collapse-notes-btn'),
    bottomBar: document.querySelector('.bottom-bar'),
    metaChars: document.getElementById('meta-chars'),
    metaCreated: document.getElementById('meta-created'),
    metaUpdated: document.getElementById('meta-updated'),
    metaCharsDot: document.getElementById('meta-chars-dot'),
    metaCreatedDot: document.getElementById('meta-created-dot'),
    metaUpdatedDot: document.getElementById('meta-updated-dot'),
    metadataDisplay: document.getElementById('metadata-display'),
    typewriterModeToggle: document.getElementById('typewriter-mode-toggle'),
    typewriterToggleBtn: document.getElementById('typewriter-toggle-btn'),
    focusToggleBtn: document.getElementById('focus-toggle-btn'),
    peekToggleBtn: document.getElementById('peek-toggle-btn'),
    peekStyleSelect: document.getElementById('peek-style-select'),
    focusModeExitBtn: document.getElementById('focus-mode-exit-btn'),
    focusMenuBtn: document.getElementById('focus-menu-btn'),
    focusMenuPopup: document.getElementById('focus-menu-popup'),
    titlebar: document.getElementById('titlebar'),
    titlebarOverflowBtn: document.getElementById('titlebar-overflow-btn'),
    titlebarOverflowPopup: document.getElementById('titlebar-overflow-popup'),
};

function on(element, eventName, handler, options) {
    if (!element) return;
    element.addEventListener(eventName, handler, options);
}

// ========================================
// HOVER TOOLTIPS
// One shared tooltip for the titlebar buttons and the ⋮ menus: after ~0.8s
// of hover (or keyboard focus) it shows the control's name and — when the
// action has one — its keyboard shortcut as key chips. Controls opt in via
// data-tooltip / data-shortcut in index.html; ⋮ menu items inherit the
// label and shortcut of the real button they forward to (see
// renderer/tooltip.js).
// ========================================
const tooltipController = createTooltipController({
    delayMs: CONSTANTS.TIMING.TOOLTIP_SHOW_DELAY_MS,
});

// ========================================
// APP STATE
// ========================================
const state = {
    notes: [],
    currentNoteId: null,
    noteTags: {},  // Map of noteId -> array of tags (max 3 per note)
    searchQuery: '',
    selectedTag: null,  // For tag filtering
    isDocked: false,
    dockSide: DEFAULT_SETTINGS.dockSide,
    showNotesOnlyMode: false,
    isDockToggleInFlight: false,
    settings: { ...DEFAULT_SETTINGS },
    dockSplitRatio: CONSTANTS.DOCK_SPLIT.DEFAULT_RATIO,
    isDockSplitDragging: false,
    resizeRafId: null,
    pendingResizeEvent: null,
    notesSlideTimer: null,
    resetSnapIndex: 0,
    lastResetTime: 0,
    isNotesCollapsed: false,
    isTrashPreviewing: false,
    trashPreviewNoteId: null,
    lastActiveNoteId: null,
    // Single source of truth for dirty notes; timer/queue live in saveController only.
    pendingSaveNoteId: null,
    relativeTimeRefreshTimer: null,
    isFocusMode: false,  // Focus mode (F11) - distraction-free writing
    isPeekCollapsed: false,  // Peek mode strip state (reported by main process)
    richEditor: null
};

const saveController = createSaveController({
    debounceMs: SAVE_DEBOUNCE_MS,
    getPendingNoteId: () => state.pendingSaveNoteId,
    setPendingNoteId: noteId => {
        state.pendingSaveNoteId = noteId;
    },
    saveNote: () => saveCurrentNote(),
    onSaving: () => updateSaveIndicator('saving'),
    onSaved: () => {
        updateSaveIndicator('saved');
        renderNotesList();
    },
    onUnsaved: () => updateSaveIndicator('unsaved'),
    onError: error => console.error('Failed to save note:', error),
});

/** Tag UI + mutations; persists through the unified pending-save path. */
const tagsController = createTagsController({
    maxTags: CONSTANTS.MAX_TAGS_PER_NOTE,
    escapeHtml,
    getDom: () => ({
        tagFilterBtn: dom.tagFilterBtn,
        tagFilterDropdown: dom.tagFilterDropdown,
        tagSelectorBtn: dom.tagSelectorBtn,
        tagSelectorDropdown: dom.tagSelectorDropdown,
        selectedTagsDisplay: dom.selectedTagsDisplay,
        tagCount: dom.tagCount,
        tagSelectorList: dom.tagSelectorList,
        newTagInput: dom.newTagInput,
        addNewTagBtn: dom.addNewTagBtn,
    }),
    getNoteTags: () => state.noteTags,
    setNoteTagList: (noteId, tags) => {
        state.noteTags[noteId] = tags;
    },
    getSelectedTag: () => state.selectedTag,
    setSelectedTag: tag => {
        state.selectedTag = tag;
    },
    getCurrentNote: () => getCurrentNote(),
    getNotes: () => state.notes,
    isNoteDeleted,
    onNotesListChanged: () => renderNotesList(),
    markDirtyAndFlush: async noteId => {
        state.pendingSaveNoteId = noteId;
        updateSaveIndicator('unsaved');
        return flushPendingSave();
    },
    onPersistError: () => showNotification('Could not save tags.', 'error'),
    closeColorPopup: () => toggleColorPopup(false),
});

/** Sidebar notes list: filter + render + delegated pin/delete/open/select/tag. */
const notesListController = createNotesListController({
    getListEl: () => dom.notesList,
    getCountEl: () => dom.notesCount,
    getActiveNotes: () => getSortedActiveNotes(),
    getCurrentNoteId: () => state.currentNoteId,
    getSearchQuery: () => state.searchQuery,
    getSelectedTag: () => state.selectedTag,
    resolveTags: note => tagsController.resolveTags(note),
    escapeHtml,
    formatShortDate,
    formatRelativeTime,
    onSelectNote: noteId => selectNote(noteId, { scrollToBottom: true }),
    onDeleteNote: (noteId, event) => deleteNote(noteId, event),
    onTogglePin: (noteId, event) => togglePin(noteId, event),
    onOpenNote: noteId => callApi('openNoteFile', noteId),
    onSelectTag: tag => tagsController.selectTag(tag),
    onAfterRender: () => updateNavigationButtonsState(),
});

/** Trash panel list: load + render + restore/permanent-delete/preview. */
const trashListController = createTrashListController({
    getListEl: () => dom.trashList,
    getNotes: () => state.notes,
    isNoteDeleted,
    loadTrashNotes: () => callApi('loadTrash'),
    onRestore: (noteId, event) => restoreNote(noteId, event),
    onPermanentDelete: (noteId, event) => permanentlyDeleteNote(noteId, event),
    onPreview: noteId => showTrashPreview(noteId),
    onLoadError: error => console.error('Failed to load trash:', error),
});

/** Settings panel bindings + live apply (transparency, dock, fonts, cleanup, etc.). */
const settingsController = createSettingsController({
    getDom: () => ({
        transparencyInput: dom.transparencyInput,
        dockWidthInput: dom.dockWidthInput,
        dockSideSelect: dom.dockSideSelect,
        hideDockedFromScreenShareToggle: dom.hideDockedFromScreenShareToggle,
        defaultFontSizeInput: dom.defaultFontSizeInput,
        defaultFontSizeStepUp: dom.defaultFontSizeStepUp,
        defaultFontSizeStepDown: dom.defaultFontSizeStepDown,
        defaultWidthInput: dom.defaultWidthInput,
        defaultWidthStepUp: dom.defaultWidthStepUp,
        defaultWidthStepDown: dom.defaultWidthStepDown,
        defaultHeightInput: dom.defaultHeightInput,
        defaultHeightStepUp: dom.defaultHeightStepUp,
        defaultHeightStepDown: dom.defaultHeightStepDown,
        typewriterModeToggle: dom.typewriterModeToggle,
        typewriterToggleBtn: dom.typewriterToggleBtn,
        transparencyStepUp: dom.transparencyStepUp,
        transparencyStepDown: dom.transparencyStepDown,
        dockWidthStepUp: dom.dockWidthStepUp,
        dockWidthStepDown: dom.dockWidthStepDown,
        openDataFolderBtn: dom.openDataFolderBtn,
        cleanupImagesBtn: dom.cleanupImagesBtn,
        cleanupResult: dom.cleanupResult,
        dataLocationPath: dom.dataLocationPath,
        backupStatus: dom.backupStatus,
        corruptedList: dom.corruptedList,
        editor: dom.editor,
        noteTitleInput: dom.noteTitleInput,
        fontSizeDisplay: dom.fontSizeDisplay,
        colorIndicator: dom.colorIndicator,
        colorPalette: dom.colorPalette,
        floatingTopToggleBtn: dom.floatingTopToggleBtn,
        peekToggleBtn: dom.peekToggleBtn,
        peekStyleSelect: dom.peekStyleSelect,
        app: dom.app,
    }),
    getSettings: () => state.settings,
    setSettings: next => {
        state.settings = next;
    },
    isDocked: () => state.isDocked,
    normalizeSettings,
    clampNumber,
    transparencyLimits: SETTINGS_LIMITS.transparency,
    minFloatingWidth: CONSTANTS.MIN_FLOATING_WIDTH,
    minFloatingHeight: CONSTANTS.MIN_FLOATING_HEIGHT,
    updateSettingsRemote: partial => callApi('updateSettings', partial),
    applyDockState: dockState => applyDockStateObject(dockState),
    applyDockLayout: () => applyDockLayout(),
    getCurrentNote: () => getCurrentNote(),
    saveCurrentNote: () => saveCurrentNote(),
    openDataFolder: () => callApi('openDataFolder'),
    cleanupImages: () => callApi('cleanupImages'),
    getDataPath: () => callApi('getDataPath'),
    hasGetDataPath: () => hasApiMethod('getDataPath'),
    getBackupStatus: () => callApi('getBackupStatus'),
    hasGetBackupStatus: () => hasApiMethod('getBackupStatus'),
    loadCorruptedNotes: () => callApi('loadCorrupted'),
    hasLoadCorrupted: () => hasApiMethod('loadCorrupted'),
    restoreCorruptedNote: filename => callApi('restoreCorrupted', filename),
    onCorruptedRestored: async () => {
        await loadNotesFromMain({ skipCorruptedToast: true });
        renderNotesList();
        selectInitialNote();
        showNotification('Note restored from Corrupted folder.', 'info');
    },
    onUpdateError: error => {
        console.error('Failed to update settings via main process:', error);
        showNotification(
            error?.message || 'Could not save settings. Check free disk space and folder permissions.',
            'error'
        );
    },
    onOpenDataFolderError: error => console.error('Failed to open data folder:', error),
    onCleanupError: error => console.error('Failed to cleanup images:', error),
    onLoadDataPathError: error => console.error('Failed to load data path:', error),
    onLoadBackupStatusError: error => console.error('Failed to load backup status:', error),
    onLoadCorruptedError: error => console.error('Failed to load corrupted notes:', error),
    onRestoreCorruptedError: error => {
        console.error('Failed to restore corrupted note:', error);
        showNotification(
            error?.message || 'Could not restore that note.',
            'error'
        );
    },
});

// ========================================
// FOCUS MODE QUICK MENU
// The real titlebar is hidden in Focus Mode, so a small ⋮ button in the
// title row opens this popup instead. Items forward clicks to the original
// (hidden) titlebar buttons — one implementation of every action.
// ========================================
function setFocusMenuVisible(visible) {
    if (!dom.focusMenuPopup) return;
    // Re-derive item visibility from the current mode before showing, so a
    // dock/focus change since the last open can never leave stale entries.
    if (visible) renderQuickMenuItems(dom.focusMenuPopup);
    dom.focusMenuPopup.hidden = !visible;
    // A tooltip parked on a now-hidden item must never outlive its menu.
    if (!visible) tooltipController.hide();
    if (visible) syncFocusMenuState();
}

function isFocusMenuVisible() {
    return Boolean(dom.focusMenuPopup && !dom.focusMenuPopup.hidden);
}

/** Reflect each toggle's current on/off state as a dot in the quick menu. */
/**
 * Reflect each toggle's current on/off state as a dot in a quick menu.
 * Both quick menus (Focus Mode + titlebar ⋮) mirror the real buttons via
 * `data-toggle-target`, so their dots stay in sync with one implementation.
 */
function syncFocusMenuState(root = dom.focusMenuPopup) {
    if (!root) return;
    root.querySelectorAll('[data-toggle-target]').forEach((item) => {
        const target = document.querySelector(item.dataset.toggleTarget);
        item.classList.toggle('is-on', Boolean(target?.classList.contains('active')));
    });
}

// --- Quick-menu item availability -------------------------------------------
// Both quick menus (Focus Mode ⋮ + titlebar ⋮) forward clicks to the real
// titlebar buttons. An item must only be offered when its action can still
// show something in the CURRENT mode — otherwise the click "works" invisibly:
// Settings opened a panel Focus Mode hides, Show All Notes hid the editor
// along with the notes panel (a blank window), and while docked Resize
// Window / Pin on Top / Show All Notes are silent no-ops.

/**
 * Actions that are silent no-ops while docked: the AppBar owns the window
 * geometry and z-order there, and the notes list is always visible.
 * (Their real handlers early-return on `state.isDocked`.)
 */
const DOCKED_NOOP_ACTION_IDS = new Set([
    'reset-size-btn-titlebar',
    'floating-top-toggle-btn',
    'notes-view-btn',
]);

/**
 * Actions whose destination panels Focus Mode hides by design
 * (`.app.focus-mode .settings-panel` / `.notes-panel` are display:none
 * in layout.css). Reached via the titlebar ⋮ menu's mirrored items.
 */
const FOCUS_MODE_UNREACHABLE_ACTION_IDS = new Set([
    'settings-btn',
    'notes-view-btn',
]);

/** Can the mirrored action actually show something right now? */
function isQuickMenuActionAvailable(button) {
    if (!button) return false;
    if (state.isDocked && DOCKED_NOOP_ACTION_IDS.has(button.id)) return false;
    if (state.isFocusMode && FOCUS_MODE_UNREACHABLE_ACTION_IDS.has(button.id)) return false;
    return true;
}

/**
 * Sync one quick menu's items with reality. A forwarded item stays visible
 * only when the action is available in the current mode AND — for the
 * titlebar ⋮ overflow menu only (`collapsedIds` given) — its button was
 * actually collapsed into the menu. A divider survives only while the item
 * groups on BOTH of its sides kept a visible item, so whole groups
 * disappearing never leave a dangling separator.
 */
function renderQuickMenuItems(root, collapsedIds = null) {
    if (!root) return;
    const collapsed = collapsedIds ? new Set(collapsedIds) : null;
    root.querySelectorAll('[data-forward-target]').forEach((item) => {
        const targetId = (item.dataset.forwardTarget || '').slice(1);
        const collapsedAway = collapsed !== null && !collapsed.has(targetId);
        item.hidden = collapsedAway || !isQuickMenuActionAvailable(document.getElementById(targetId));
    });

    // Split the popup into sections at the dividers, then keep a divider
    // only when both of its neighboring sections still show an item.
    const sections = [[]];
    for (const child of root.children) {
        if (child.classList.contains('focus-menu-divider')) {
            sections.push([]);
        } else {
            sections[sections.length - 1].push(child);
        }
    }
    const sectionHasVisibleItem = sections.map((section) =>
        section.some((el) => el.matches('[data-forward-target]') && !el.hidden));
    let dividerIndex = 0;
    for (const child of root.children) {
        if (!child.classList.contains('focus-menu-divider')) continue;
        const before = sectionHasVisibleItem[dividerIndex] ?? false;
        const after = sectionHasVisibleItem[dividerIndex + 1] ?? false;
        child.hidden = !(before && after);
        dividerIndex += 1;
    }
}

/** Land the editor viewport at the end of the document — used when the notes
 *  view closes or a note is picked, so long running notes open at the end. */
function scrollEditorToBottom() {
    if (!dom.editor) return;
    requestAnimationFrame(() => {
        if (!dom.editor) return;
        dom.editor.scrollTop = dom.editor.scrollHeight;
    });
}

// ---- Note title fit (Focus Mode title row + peeked strip) ----
// The title always renders at its normal-mode font (settings-driven) and
// stays left aligned in both places. A long title must never push the row
// apart: the title row clips its tail with an ellipsis, while the strip
// widens the input so its container can scroll horizontally.
const TITLE_FIT_FOCUS_ROW = { scrollAtMin: false };
const TITLE_FIT_PEEK_STRIP = { scrollAtMin: true };

function refreshTitleFit() {
    const input = dom.noteTitleInput;
    if (!input) return;
    if (state.isPeekCollapsed) {
        fitTitleInput(input, TITLE_FIT_PEEK_STRIP);
    } else if (state.isFocusMode) {
        fitTitleInput(input, TITLE_FIT_FOCUS_ROW);
    } else {
        // Normal mode: no fit adjustments — also clears any leftovers from a
        // previous focus-row / strip fit.
        resetTitleFit(input);
    }
}

let titleFitFrame = 0;
function scheduleTitleFit() {
    if (titleFitFrame) return;
    titleFitFrame = requestAnimationFrame(() => {
        titleFitFrame = 0;
        refreshTitleFit();
    });
}

/* ============================================================
   TITLEBAR OVERFLOW (⋮) — buttons keep their default size
   ============================================================ */

/** Right-most buttons collapse first (order mirrors the titlebar layout). */
const TITLEBAR_COLLAPSE_ORDER = [
    'reset-size-btn-titlebar',
    'settings-btn',
    'peek-toggle-btn',
    'focus-toggle-btn',
    'typewriter-toggle-btn',
    'floating-top-toggle-btn',
    'notes-view-btn',
    'sidebar-toggle-btn',
];

let titlebarOverflowFrame = null;

/**
 * Measure the titlebar and collapse the buttons that no longer fit into the
 * ⋮ overflow menu. Runs on every window/dock resize (via ResizeObserver —
 * applied synchronously, in the same frame as the resize), focus-mode
 * enter/exit and dock enter/exit.
 */
function updateTitlebarOverflow() {
    const bar = dom.titlebar;
    if (!bar || !dom.titlebarOverflowBtn || !dom.titlebarOverflowPopup) return;

    // Never run inside Focus Mode: the real titlebar is display:none there,
    // so measurements would be meaningless and classes would leak.
    if (dom.app?.classList.contains('focus-mode')) {
        applyTitlebarOverflow([]);
        return;
    }

    const buttons = TITLEBAR_COLLAPSE_ORDER
        .map(id => document.getElementById(id))
        .filter(Boolean);
    // The drag strip's id and class are both `titlebar-drag` (index.html).
    // (A previous `.drag-area` selector here matched nothing, which silently
    // dropped the strip — and its two flex-gap slots — from the fit budget.)
    const dragStrip = document.getElementById('titlebar-drag');
    const winControls = bar.querySelector('.win-controls');
    const saveIndicator = document.getElementById('save-indicator');

    // Buttons collapsed by THIS feature (`.is-collapsed`) and the not-yet
    // revealed ⋮ affordance are display:none at measure time, but the budget
    // needs their NATURAL width. Probe them in one batch: reveal → measure →
    // restore all happen inside this single synchronous turn, so nothing is
    // painted mid-probe (no flicker) and the widths are never stale — the
    // ≤240px compact breakpoint resizes every button, and a width remembered
    // from the other regime would under-reserve the row on the way back up
    // and let the window controls clip before the next measure reacts.
    const revealedButtons = [];
    buttons.forEach((el) => {
        if (el.classList.contains('is-collapsed')) {
            el.classList.remove('is-collapsed');
            revealedButtons.push(el);
        }
    });
    const overflowBtnWasHidden = !dom.titlebarOverflowBtn.classList.contains('is-visible');
    if (overflowBtnWasHidden) {
        // Inline `flex` beats the base `display: none` (no !important there;
        // the probe is undone right after measuring).
        dom.titlebarOverflowBtn.style.display = 'flex';
    }

    /**
     * Outer width = border-box width + horizontal margins, measured
     * fractionally — offsetWidth rounds to whole pixels, which under-reserves
     * the row on fractional display scales (Windows 125% / 150%).
     */
    const measureItems = (elements) => elements.map((el) => {
        const style = getComputedStyle(el);
        // `.is-hidden` marks items hidden by OTHER features (docked mode);
        // any other display:none element is genuinely out of the row. Own-
        // collapsed buttons were revealed above, so they measure here.
        if (el.classList.contains('is-hidden') || style.display === 'none') {
            return { id: el.id, hidden: true, outerWidth: 0 };
        }
        const rect = el.getBoundingClientRect();
        return {
            id: el.id,
            hidden: false,
            outerWidth: rect.width
                + (parseFloat(style.marginLeft) || 0)
                + (parseFloat(style.marginRight) || 0),
        };
    });

    const collapsible = measureItems(buttons);
    const winControlsItem = winControls ? measureItems([winControls])[0] : null;
    const overflowItem = measureItems([dom.titlebarOverflowBtn])[0];
    const fixedItems = [
        // The drag strip is a pure spacer whose guaranteed floor is 0 width
        // (flex: 1, min-width: 0, no horizontal padding — see .titlebar-drag
        // in layout.css). It never leaves the row, so it still costs its
        // flex-gap slots; listing it at width 0 keeps those slots in the
        // budget without reserving any strip space.
        dragStrip ? { id: dragStrip.id, hidden: false, outerWidth: 0 } : null,
        saveIndicator ? measureItems([saveIndicator])[0] : null,
        overflowItem,
        winControlsItem,
    ].filter(Boolean);

    // Undo the probe — still inside the same turn, before any paint.
    // applyTitlebarOverflow below re-establishes the final collapsed set.
    revealedButtons.forEach(el => el.classList.add('is-collapsed'));
    if (overflowBtnWasHidden) dom.titlebarOverflowBtn.style.display = '';

    // Decide from the FULL order on every measure: every button is budgeted
    // at its freshly probed natural width, so the desired collapse set is
    // re-derivable from scratch and the outcome is stable — re-running the
    // measure never flips buttons in and out of the menu.
    const collapseOrder = TITLEBAR_COLLAPSE_ORDER;

    // Two passes over the same measured widths:
    //  - pass 1 models the row with every button visible and the ⋮ NOT in
    //    flow (hidden → no width, no flex-gap slot). If that row fits,
    //    nothing needs to collapse and the ⋮ stays hidden.
    //  - pass 2 models the row with the ⋮ revealed at its natural width, so
    //    the decision already reserves room (width + one extra flex-gap
    //    slot) for the affordance it is about to show. (The old pass 1 kept
    //    the hidden ⋮ in flow at 0px, which over-reserved its gap slots.)
    const barStyle = getComputedStyle(bar);
    const gap = parseFloat(barStyle.columnGap || barStyle.gap || '0');
    const available = bar.clientWidth
        - parseFloat(barStyle.paddingLeft || '0')
        - parseFloat(barStyle.paddingRight || '0');

    const measure = overflowBtnInFlow => computeTitlebarOverflow({
        availableWidth: available,
        gap,
        collapsible,
        fixed: fixedItems.map(item => item.id === overflowItem.id
            ? { ...item, hidden: !overflowBtnInFlow }
            : item),
        collapseOrder,
    });

    const collapsedIds = measure(false).length > 0 ? measure(true) : [];
    applyTitlebarOverflow(collapsedIds);
}

/**
 * Apply a collapse decision: add `.is-collapsed` to the real buttons, show
 * their menu items in the ⋮ popup, and reveal the ⋮ button only when at
 * least one button actually collapsed.
 */
function applyTitlebarOverflow(collapsedIds) {
    const collapsed = new Set(collapsedIds);
    TITLEBAR_COLLAPSE_ORDER.forEach((id) => {
        document.getElementById(id)?.classList.toggle('is-collapsed', collapsed.has(id));
    });

    // Items mirror the collapsed buttons AND the current mode's availability
    // (see renderQuickMenuItems) — a docked window must not offer Resize.
    renderQuickMenuItems(dom.titlebarOverflowPopup, collapsedIds);

    // The ⋮ button is the affordance for collapsed buttons: it shows whenever
    // at least one button is collapsed, even while its popup is closed.
    dom.titlebarOverflowBtn?.classList.toggle('is-visible', collapsed.size > 0);
    // The popup itself only opens by click; a re-measure keeps it open only
    // while something is still collapsed (widening past the fit budget
    // closes it, because its items would all be hidden).
    setTitlebarOverflowMenuVisible(collapsed.size > 0 && isTitlebarOverflowMenuVisible());
}

/**
 * Open/close the ⋮ overflow POPUP. Owns the popup's visibility and the
 * button's aria-expanded state only — the ⋮ button itself is shown by
 * applyTitlebarOverflow (it stays visible while buttons are collapsed, even
 * when this popup is closed).
 */
function setTitlebarOverflowMenuVisible(visible) {
    dom.titlebarOverflowBtn?.setAttribute('aria-expanded', visible ? 'true' : 'false');
    if (dom.titlebarOverflowPopup) {
        dom.titlebarOverflowPopup.hidden = !visible;
        if (visible) {
            syncFocusMenuState(dom.titlebarOverflowPopup);
        } else {
            // A tooltip parked on a now-hidden item must never outlive its menu.
            tooltipController.hide();
        }
    }
}

const isTitlebarOverflowMenuVisible = () => Boolean(dom.titlebarOverflowPopup && !dom.titlebarOverflowPopup.hidden);

/** Coalesce out-of-band re-measures (focus/dock toggles) into one per frame. */
function scheduleTitlebarOverflowUpdate() {
    if (titlebarOverflowFrame) {
        cancelAnimationFrame(titlebarOverflowFrame);
    }
    titlebarOverflowFrame = requestAnimationFrame(() => {
        titlebarOverflowFrame = null;
        updateTitlebarOverflow();
    });
}

/**
 * Watch the titlebar's own width — covers window resizes and dock drags
 * without listening to two separate event sources.
 */
function setupTitlebarOverflow() {
    if (dom.titlebar && typeof ResizeObserver !== 'undefined') {
        // Apply the decision SYNCHRONOUSLY in the observer callback:
        // ResizeObserver fires after layout but before paint, so the collapse
        // classes land in the same frame as the resize. A rAF hop here would
        // paint one full frame of the overflowed row on every resize step —
        // the window controls visibly stick out before the ⋮ reaction lands.
        // (Out-of-band callers keep the rAF scheduler above.)
        new ResizeObserver(() => updateTitlebarOverflow()).observe(dom.titlebar);
    }
    scheduleTitlebarOverflowUpdate();
}

function renderNotesList() {
    notesListController.render();
}

function renderTrashList() {
    return trashListController.render();
}

function updateSettings(partialSettings) {
    return settingsController.update(partialSettings);
}

function applySettingsToUi() {
    settingsController.applyToUi();
    // Settings updates include the peek toggle — re-decide the peek-strip
    // title drag-handle state with the fresh settings.
    applyPeekTitleHandle();
}

function loadDataLocation() {
    return settingsController.loadDataLocation();
}

function loadBackupStatus() {
    return settingsController.loadBackupStatus();
}

function loadCorruptedList() {
    return settingsController.loadCorruptedList();
}

// ========================================
// INIT
// ========================================
async function init() {
    initializeRichEditor();
    bindEventListeners();
    setupTitlebarOverflow();
    applyPeekTokens();
    
    // Listen for window maximize/restore events from main process
    if (hasApiMethod('onWindowStateChanged')) {
        api.onWindowStateChanged((data) => {
            updateMaximizeButtonIcon(data.isMaximized);
        });
    }

    await loadInitialData();
    await Promise.all([
        loadDataLocation(),
        loadBackupStatus(),
        loadCorruptedList(),
    ]);

    // No auto-create: with zero notes the list shows an empty state and the
    // editor waits for Ctrl+N or the + New button.
    renderNotesList();
    selectInitialNote();
    applyAllUiState();
    startRelativeTimeRefresh();

    // Daily backup runs in the background AFTER the app is usable. It used to
    // be awaited before the first note was shown, which delayed a usable
    // editor by the full backup duration (scales with the notebook size and
    // is worst on a cold start) — and opened a window where typing into the
    // empty editor would be wiped when the initial note loaded.
    // runAutoBackup() surfaces its own errors/notifications and refreshes the
    // backup-status UI when it finishes.
    void runAutoBackup();
}

function initializeRichEditor() {
    if (!dom.editor) return;

    if (!window.QuickNotesRichEditor?.create) {
        console.error('Tiptap editor bundle was not loaded.');
        showNotification('Editor failed to load. Restart the app after rebuilding.', 'error');
        return;
    }

    const placeholder = dom.editor.getAttribute('placeholder') || '';
    state.richEditor = window.QuickNotesRichEditor.create(dom.editor, {
        placeholder,
        // The editor tells us WHY it updated: task-checkbox toggles arrive
        // with skipScroll=true, so handleEditorInput saves them like any
        // edit but skips its scroll-to-cursor (the caret usually sits at
        // the end of the note — ticking a box at the top must not jump
        // the view there).
        onUpdate: (_editor, event) => {
            void handleEditorInput({
                type: 'tiptap-update',
                skipScroll: event?.skipScroll === true,
            });
        },
    });
}

async function loadInitialData() {
    await Promise.all([
        loadNotesFromMain(),
        loadSettingsFromMain(),
        loadDockStateFromMain()
    ]);
}

async function loadNotesFromMain({ skipCorruptedToast = false } = {}) {
    try {
        const result = await callApi('loadNotes');

        // Handle new response format { notes, corrupted }
        const loaded = result?.notes || result || [];
        const corrupted = result?.corrupted || [];

        if (corrupted.length > 0 && !skipCorruptedToast) {
            console.warn(`Found ${corrupted.length} corrupted notes moved to recovery`);
            const count = corrupted.length;
            showNotification(
                `${count} note file(s) could not be loaded. Open Settings → Note recovery to restore them.`,
                'warning'
            );
            void loadCorruptedList();
        }

        state.notes = normalizeLoadedNotes(safeArray(loaded));

        tagsController.hydrateFromNotes(state.notes);

        // Prune old deleted notes from trash (files older than retention)
        await pruneTrashFiles();
    } catch (error) {
        console.error('Failed to load notes from main process:', error);
        state.notes = [];
    }
}

/**
 * Show a temporary notification toast.
 *
 * All chrome (layout, colors, keyframes) lives in styles/chrome.css under
 * `.notification` — including the entry/leave animations, whose duration is
 * fed from CONSTANTS.TIMING.NOTIFICATION_FADE_MS below. This function owns
 * only the message, the state class, and the timing.
 */
function showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    // Screen readers announce errors assertively, everything else politely
    notification.setAttribute('role', type === 'error' ? 'alert' : 'status');
    notification.style.animationDuration = `${CONSTANTS.TIMING.NOTIFICATION_FADE_MS}ms`;

    document.body.appendChild(notification);

    // Remove after the notification lifetime, then fade, then drop the node.
    setTimeout(() => {
        notification.classList.add('is-leaving');
        setTimeout(() => notification.remove(), CONSTANTS.TIMING.NOTIFICATION_FADE_MS);
    }, CONSTANTS.TIMING.NOTIFICATION_LIFETIME_MS);
}

async function loadSettingsFromMain() {
    try {
        const loaded = await callApi('getSettings');
        state.settings = normalizeSettings(loaded);
    } catch (error) {
        console.error('Failed to load settings from main process:', error);
        state.settings = { ...DEFAULT_SETTINGS };
    }
}

async function loadDockStateFromMain() {
    try {
        const dockState = await callApi('getSidebarMode');
        applyDockStateObject(dockState);
    } catch (error) {
        console.error('Failed to load dock state from main process:', error);
        state.isDocked = false;
        state.dockSide = state.settings.dockSide;
    }
}

function selectInitialNote() {
    const activeNotes = getSortedActiveNotes();
    if (activeNotes.length === 0) {
        // No notes - show empty state in editor
        clearEditorContent();
        if (dom.noteTitleInput) dom.noteTitleInput.value = '';
        if (dom.noteTitleInput) dom.noteTitleInput.placeholder = 'No notes - Press Ctrl+N to create';
        state.currentNoteId = null;
        updateMetadataDisplay(null);
        return;
    }
    selectNote(activeNotes[0].id);
}

function applyAllUiState() {
    applySettingsToUi();
    applyDockLayout();
    setDockSplitRatio(state.dockSplitRatio);
}

// ========================================
// EVENTS
// ========================================
function initDynamicTooltips() {
    document.body.addEventListener('mouseover', (e) => {
        const target = e.target;
        if (!target || target.nodeType !== Node.ELEMENT_NODE) return;

        // Skip buttons or elements inside buttons to avoid overriding functional tooltips
        if (target.tagName === 'BUTTON' || target.closest('button')) return;

        // Check if element is a text container that might truncate
        const isTarget = target.matches('.note-item, .note-item *, .metadata-display span, .note-title-input, h1, h2, h3, h4, h5, h6, p, li, .setting-row span, .bottom-bar-left span');
        
        if (isTarget) {
            // Check for truncation
            if (target.offsetWidth > 0 && target.scrollWidth > target.clientWidth) {
                const text = target.textContent.trim();
                // Only set title if it's not already set to something else (unless we set it)
                if (text && (!target.hasAttribute('title') || target.dataset.dynamicTooltip === 'true')) {
                    if (target.getAttribute('title') !== text) {
                         target.setAttribute('title', text);
                         target.dataset.dynamicTooltip = 'true';
                    }
                }
            } else if (target.dataset.dynamicTooltip === 'true') {
                target.removeAttribute('title');
                delete target.dataset.dynamicTooltip;
            }
        }
    });
}

function bindEventListeners() {
    initDynamicTooltips();
    bindShellEvents();
    bindSettingsEvents();
    bindShellUtilityEvents();
    bindEditorAndToolbarEvents();
    bindTagAndMetadataEvents();
}

function bindShellEvents() {
    on(dom.sidebarToggleBtn, 'click', () => {
        void toggleSidebarMode();
    });

    on(dom.notesViewBtn, 'click', () => {
        toggleUndockedNotesView();
    });

    on(dom.floatingTopToggleBtn, 'click', (event) => {
        event.stopPropagation();
        if (state.isDocked) return;
        void updateSettings({ floatingAlwaysOnTop: !state.settings.floatingAlwaysOnTop });
    });

    on(dom.typewriterToggleBtn, 'click', (event) => {
        event.stopPropagation();
        void updateSettings({ typewriterMode: !state.settings.typewriterMode });
    });

    // Peek Mode toggle (persisted setting; main process owns collapse/expand).
    on(dom.peekToggleBtn, 'click', (event) => {
        event.stopPropagation();
        void updateSettings({ peekMode: !state.settings.peekMode });
    });

    // Peek: main reports collapsed/expanded; drive the collapsed strip CSS.
    // handlePeekStateChange (bottom of the PEEK MODE section) adds the
    // icon-style deferred reveal on top of the plain class flip.
    if (window.electronAPI?.onPeekStateChanged) {
        window.electronAPI.onPeekStateChanged((payload) => {
            handlePeekStateChange(payload?.collapsed === true);
        });
    }

    // Peek hover routing. DOM mouse events are the first feed, but Electron
    // drag regions (the titlebar's draggable middle) swallow real mouse
    // events — the main process supplements this feed with OS-cursor polling.
    // mousemove re-arms the signal: crossing a drag region fires a bogus
    // mouseleave, and the next mousemove proves the pointer is still inside.
    let peekPointerInDom = false;
    const peekHoverStart = () => {
        if (peekPointerInDom) return;
        peekPointerInDom = true;
        if (state.settings.peekMode) window.electronAPI?.notifyPeekHoverStart?.();
    };
    const peekHoverEnd = () => {
        if (!peekPointerInDom) return;
        peekPointerInDom = false;
        if (state.settings.peekMode) window.electronAPI?.notifyPeekHoverEnd?.();
    };
    on(dom.app, 'mouseenter', peekHoverStart);
    on(dom.app, 'mousemove', peekHoverStart);
    on(dom.app, 'mouseleave', peekHoverEnd);

    on(dom.settingsBtn, 'click', (event) => {
        event.stopPropagation();
        const willShow = !isPanelVisible(dom.settingsPanel);
        setSettingsPanelVisible(willShow);
        if (willShow) setHelpPanelVisible(false);
    });

    on(dom.helpBtn, 'click', (event) => {
        event.stopPropagation();
        const willShow = !isPanelVisible(dom.helpPanel);
        setHelpPanelVisible(willShow);
        if (willShow) setSettingsPanelVisible(false);
    });

    on(dom.closeHelpBtn, 'click', () => {
        setHelpPanelVisible(false);
    });

    on(dom.minimizeBtn, 'click', () => {
        void minimizeWindow();
    });

    on(dom.closeBtn, 'click', () => {
        void closeWindow();
    });

    on(dom.maximizeBtn, 'click', () => {
        void toggleMaximize();
    });

    // Focus mode exit button
    on(dom.focusModeExitBtn, 'click', () => {
        toggleFocusMode();
    });

    // Focus Mode quick menu: mirrors every titlebar control while the real
    // titlebar is hidden. Item clicks are forwarded to the original buttons.
    on(dom.focusMenuBtn, 'click', (event) => {
        event.stopPropagation();
        setFocusMenuVisible(!isFocusMenuVisible());
    });

    on(dom.focusMenuPopup, 'click', (event) => {
        const item = event.target.closest('[data-forward-target]');
        if (!item) return;
        event.stopPropagation();
        setFocusMenuVisible(false);
        document.querySelector(item.dataset.forwardTarget)?.click();
    });

    // Titlebar ⋮ overflow menu: same forwarding pattern as the focus menu.
    on(dom.titlebarOverflowBtn, 'click', (event) => {
        event.stopPropagation();
        setTitlebarOverflowMenuVisible(!isTitlebarOverflowMenuVisible());
    });

    on(dom.titlebarOverflowPopup, 'click', (event) => {
        const item = event.target.closest('[data-forward-target]');
        if (!item) return;
        event.stopPropagation();
        setTitlebarOverflowMenuVisible(false);
        document.querySelector(item.dataset.forwardTarget)?.click();
    });

    // Click anywhere else → close either quick menu (mousedown so it lands
    // before focus jumps).
    document.addEventListener('mousedown', (event) => {
        if (isFocusMenuVisible() &&
            !event.target.closest('#focus-menu-popup') &&
            !event.target.closest('#focus-menu-btn')) {
            setFocusMenuVisible(false);
        }
        if (isTitlebarOverflowMenuVisible() &&
            !event.target.closest('#titlebar-overflow-popup') &&
            !event.target.closest('#titlebar-overflow-btn')) {
            setTitlebarOverflowMenuVisible(false);
        }
    });

    // Focus mode titlebar toggle — routes through the same function as F11,
    // so the button, the shortcut and the exit button can never disagree.
    on(dom.focusToggleBtn, 'click', (event) => {
        event.stopPropagation();
        toggleFocusMode();
    });

    on(dom.newNoteBtn, 'click', () => {
        createNewNote();
    });

    on(dom.trashBtn, 'click', (event) => {
        event.stopPropagation();
        toggleTrashPanel();
    });

    on(dom.closeTrashBtn, 'click', (event) => {
        event.stopPropagation();
        setTrashPanelVisible(false);
    });

    notesListController.bindEvents(on);
    trashListController.bindEvents(on);

    if (dom.searchInput) {
        let searchDebounceTimer = null;
        on(dom.searchInput, 'input', (event) => {
            state.searchQuery = (event.target.value || '').toLowerCase();
            // Debounce search for performance with many notes
            if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
            searchDebounceTimer = setTimeout(() => {
                renderNotesList();
            }, CONSTANTS.TIMING.SEARCH_DEBOUNCE_MS);
        });
    }

    if (dom.editor) {
        on(dom.editor, 'click', (event) => {
            handleLinkClicks(event);
        });
        on(dom.editor, 'dblclick', (event) => {
            const target = event.target;
            if (!(target instanceof Element)) return;
            const img = target.closest('img');
            if (img && dom.editor.contains(img)) {
                const src = img.getAttribute('src');
                if (src && hasApiMethod('openImageExternal')) {
                    void callApi('openImageExternal', src);
                }
            }
        });
        on(dom.editor, 'paste', async (event) => {
            await handleEditorImagePaste(event);
        });
        on(dom.editor, 'contextmenu', (event) => {
            handleTableContextMenu(event);
        });
    }

    on(dom.tableContextMenu, 'click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const button = target.closest('[data-table-action]');
        if (!button) return;

        const command = button.getAttribute('data-table-action');
        hideTableContextMenu();
        if (!command) return;

        const completed = state.richEditor?.runTableCommand(command);
        if (!completed) {
            showNotification('That table operation is not available here.', 'warning');
        }
    });

    on(document, 'keydown', (event) => {
        handleKeyboardShortcuts(event);
    });

    on(document, 'click', (event) => {
        handleOutsidePanelClick(event);
    });
}

function bindSettingsEvents() {
    settingsController.bindEvents(on);
}

function bindShellUtilityEvents() {
    if (dom.resetSizeBtnTitlebar) {
        on(dom.resetSizeBtnTitlebar, 'click', () => {
            triggerResetWindowSize();
        });
    }

    if (dom.resetSizeBtnBottom) {
        on(dom.resetSizeBtnBottom, 'click', () => {
            triggerResetWindowSize();
        });
    }

    if (dom.newNoteBottomBtn) {
        on(dom.newNoteBottomBtn, 'click', () => {
            createNewNote();
        });
    }

    on(dom.dockSplitter, 'pointerdown', (event) => {
        beginDockSplitResize(event);
    });

    on(window, 'pointermove', (event) => {
        handleDockSplitResize(event);
    });

    on(window, 'pointerup', () => {
        endDockSplitResize();
    });

    on(window, 'pointercancel', () => {
        endDockSplitResize();
    });

    // Safe-close handshake: main process sends 'prepare-for-close',
    // we flush saves, then confirm — main process then actually closes.
    // On flush failure, cancel so the force-close timer does not kill the session.
    // (Main still force-closes on timeout / second close if the renderer hangs.)
    if (window.electronAPI?.onPrepareForClose) {
        window.electronAPI.onPrepareForClose(async () => {
            const saved = await flushPendingSave();
            if (!saved) {
                showNotification('Could not save your latest changes. Close cancelled.', 'error');
                window.electronAPI.cancelClose?.();
                return;
            }
            window.electronAPI.confirmCloseReady();
        });
    }
}

function bindEditorAndToolbarEvents() {
    // Window focus/blur for border color
    on(window, 'focus', () => {
        dom.app?.classList.add('window-focused');
    });
    
    on(window, 'blur', () => {
        dom.app?.classList.remove('window-focused');
        // A popup left open while the app is in the background is stale UI —
        // close it. The ⋮ button itself stays visible while buttons are
        // collapsed, so collapsed controls remain reachable on re-focus.
        setTitlebarOverflowMenuVisible(false);
    });

    // Window resizes change the title row / strip width — re-fit the title.
    on(window, 'resize', () => {
        scheduleTitleFit();
    });
    
    // Set initial focus state
    if (document.hasFocus()) {
        dom.app?.classList.add('window-focused');
    }

    on(dom.noteTitleInput, 'input', () => {
        handleTitleInput();
        scheduleTitleFit();
    });

    // On blur, flush through the same pending-save path as body edits (no dual path).
    // Filename collision sync happens inside saveCurrentNote after a successful write.
    on(dom.noteTitleInput, 'blur', async () => {
        if (state.isTrashPreviewing) return;
        const current = getCurrentNote();
        if (!current || !dom.noteTitleInput) return;

        const nextTitle = dom.noteTitleInput.value;
        if (current.title !== nextTitle) {
            current.title = nextTitle;
            current.updatedAt = new Date().toISOString();
            state.pendingSaveNoteId = current.id;
            updateSaveIndicator('unsaved');
        }

        await flushPendingSave();
    });

    on(dom.fontSizeUpBtn, 'click', () => {
        adjustFontSize(1);
    });

    on(dom.fontSizeDownBtn, 'click', () => {
        adjustFontSize(-1);
    });

    on(dom.insertTableBtn, 'click', () => {
        insertTableAtCursor();
    });

    on(dom.fontColorToggleBtn, 'click', (event) => {
        event.stopPropagation();
        event.preventDefault();
        const isOpen = dom.colorPalettePopup && !dom.colorPalettePopup.hidden;
        // Close tag selector first if open
        if (tagsController.isSelectorOpen()) {
            tagsController.setSelectorVisible(false);
        }
        // Toggle color popup
        toggleColorPopup(!isOpen);
    });

    if (dom.colorPalette) {
        dom.colorPalette.forEach(btn => {
            on(btn, 'click', () => {
                const color = btn.getAttribute('data-color');
                if (color) {
                    updateFontColor(color);
                    toggleColorPopup(false);
                }
            });
        });
    }
    
    on(dom.fontSizeDisplay, 'click', () => {
        void updateSettings({ fontSize: state.settings.defaultFontSize || CONSTANTS.DEFAULT_SETTINGS.defaultFontSize });
    });

    on(dom.prevNoteBtn, 'click', () => {
        navigateNote(-1);
    });
    
    on(dom.nextNoteBtn, 'click', () => {
        navigateNote(1);
    });

    on(dom.collapseNotesBtn, 'click', () => {
        toggleNotesCollapse();
    });
}

function bindTagAndMetadataEvents() {
    tagsController.bindEvents(on);

    // Status bar metadata click-to-toggle handlers
    if (dom.metaCreated && dom.metaCreatedDot) {
        on(dom.metaCreated, 'click', () => dom.metadataDisplay?.classList.toggle('show-created-dot'));
        on(dom.metaCreatedDot, 'click', () => dom.metadataDisplay?.classList.remove('show-created-dot'));
    }
    if (dom.metaChars && dom.metaCharsDot) {
        on(dom.metaChars, 'click', () => dom.metadataDisplay?.classList.toggle('show-chars-dot'));
        on(dom.metaCharsDot, 'click', () => dom.metadataDisplay?.classList.remove('show-chars-dot'));
    }
    if (dom.metaUpdated && dom.metaUpdatedDot) {
        on(dom.metaUpdated, 'click', () => dom.metadataDisplay?.classList.toggle('show-updated-dot'));
        on(dom.metaUpdatedDot, 'click', () => dom.metadataDisplay?.classList.remove('show-updated-dot'));
    }

    // The metadata row scrolls sideways when it is wider than the bar and its
    // scrollbar is hidden — map a plain vertical mouse wheel onto that scroll
    // (decision logic lives in renderer/wheel-scroll.js and is unit-tested).
    on(dom.metadataDisplay, 'wheel', (event) => {
        scrollHorizontalOnWheel(dom.metadataDisplay, event);
    });
}

function toggleNotesCollapse() {
    state.isNotesCollapsed = !state.isNotesCollapsed;
    applyDockLayout();
}

function navigateNote(direction) {
    const activeNotes = getSortedActiveNotes();
    if (!activeNotes.length) return;
    
    const currentIndex = activeNotes.findIndex(n => n.id === state.currentNoteId);
    
    if (currentIndex === -1) {
        selectNote(activeNotes[0].id);
        return;
    }
    
    let newIndex = currentIndex + direction;
    
    if (newIndex < 0) newIndex = 0;
    if (newIndex >= activeNotes.length) newIndex = activeNotes.length - 1;
    
    if (newIndex !== currentIndex) {
        selectNote(activeNotes[newIndex].id);
    }
}

// Color palette popup geometry. The chrome (background/border/shadow) lives
// in styles/chrome.css under .color-palette-popup; only the size is set here
// because the popup is positioned in JS (shared helper, see popup-position.js).
const COLOR_POPUP_WIDTH_PX = 140;
const COLOR_POPUP_HEIGHT_PX = 36;

function toggleColorPopup(forceState) {
    if (!dom.colorPalettePopup || !dom.fontColorToggleBtn) return;
    const isHidden = dom.colorPalettePopup.hidden;
    const shouldShow = forceState !== undefined ? forceState : isHidden;

    if (shouldShow) {
        const rect = dom.fontColorToggleBtn.getBoundingClientRect();
        // Anchored above the button (flips below when out of headroom) and
        // clamped inside the window — same rule as every other popup.
        const { left, top } = computeAnchoredPopupPosition({
            anchorTop: rect.top,
            anchorBottom: rect.bottom,
            anchorLeft: rect.left,
            popupWidth: COLOR_POPUP_WIDTH_PX,
            popupHeight: COLOR_POPUP_HEIGHT_PX,
            viewportWidth: window.innerWidth,
        });
        dom.colorPalettePopup.style.cssText =
            `position:absolute;left:${left}px;top:${top}px;width:${COLOR_POPUP_WIDTH_PX}px;height:${COLOR_POPUP_HEIGHT_PX}px;z-index:99999;`;
        dom.colorPalettePopup.hidden = false;
    } else {
        dom.colorPalettePopup.hidden = true;
    }

    if (dom.fontColorToggleBtn) {
        dom.fontColorToggleBtn.classList.toggle('active', shouldShow);
    }
}

async function minimizeWindow() {
    try {
        await callApi('minimizeWindow');
    } catch (error) {
        console.error('Failed to minimize window:', error);
    }
}

async function closeWindow() {
    try {
        await callApi('closeWindow');
    } catch (error) {
        console.error('Failed to close window:', error);
    }
}

async function toggleMaximize() {
    try {
        const result = await callApi('toggleMaximize');
        updateMaximizeButtonIcon(result?.isMaximized);
    } catch (error) {
        console.error('Failed to toggle maximize:', error);
    }
}

function updateMaximizeButtonIcon(isMaximized) {
    const maximizeIcon = document.getElementById('maximize-icon');
    const restoreIcon = document.getElementById('restore-icon');
    if (maximizeIcon && restoreIcon) {
        maximizeIcon.style.display = isMaximized ? 'none' : 'block';
        restoreIcon.style.display = isMaximized ? 'block' : 'none';
    }
}

function handleOutsidePanelClick(event) {
    const target = event.target;
    if (!(target instanceof Node)) return;

    if (dom.tableContextMenu && !dom.tableContextMenu.hidden && !dom.tableContextMenu.contains(target)) {
        hideTableContextMenu();
    }

    if (dom.settingsPanel && dom.settingsBtn) {
        const clickedSettings = dom.settingsPanel.contains(target) || dom.settingsBtn.contains(target);
        if (!clickedSettings) {
            setSettingsPanelVisible(false);
        }
    }

    if (dom.helpPanel && dom.helpBtn) {
        const clickedHelp = dom.helpPanel.contains(target) || dom.helpBtn.contains(target);
        if (!clickedHelp) {
            setHelpPanelVisible(false);
        }
    }

    // Close color popup when clicking outside
    if (!dom.colorPalettePopup?.hidden && dom.fontColorToggleBtn) {
        const clickedColor = dom.colorPalettePopup.contains(target) || dom.fontColorToggleBtn.contains(target);
        if (!clickedColor) {
            toggleColorPopup(false);
        }
    }

    tagsController.handleOutsideClick(target);

    if (dom.trashPanel && dom.trashBtn) {
        const clickedTrash = dom.trashPanel.contains(target) || dom.trashBtn.contains(target);
        if (!clickedTrash) {
            setTrashPanelVisible(false);
        }
    }
}

function buildKeyboardUiState() {
    return {
        tableContextMenu: Boolean(dom.tableContextMenu && !dom.tableContextMenu.hidden),
        focusMenu: isFocusMenuVisible(),
        titlebarOverflowMenu: isTitlebarOverflowMenuVisible(),
        focusMode: state.isFocusMode,
        trashPreview: state.isTrashPreviewing,
        dockSplitDrag: state.isDockSplitDragging,
        helpPanel: isPanelVisible(dom.helpPanel),
        settingsPanel: isPanelVisible(dom.settingsPanel),
        trashPanel: isPanelVisible(dom.trashPanel),
        colorPopup: !dom.colorPalettePopup?.hidden,
        tagSelector: tagsController.isSelectorOpen(),
        isDocked: state.isDocked,
    };
}

function runKeyboardShortcutAction(action) {
    switch (action) {
        case 'resetWindowSize':
            triggerResetWindowSize();
            return;
        case 'toggleFloatingAlwaysOnTop':
            void updateSettings({ floatingAlwaysOnTop: !state.settings.floatingAlwaysOnTop });
            return;
        case 'toggleSidebar':
            void toggleSidebarMode();
            return;
        case 'newNote':
            createNewNote();
            return;
        case 'saveNow':
            void saveNow();
            return;
        case 'bold':
            wrapSelection('bold');
            return;
        case 'italic':
            wrapSelection('italic');
            return;
        case 'underline':
            wrapSelection('underline');
            return;
        case 'focusSearch':
            // Focus Mode hides the notes panel and the search input —
            // switching views there would blank the window, so the shortcut
            // stays a no-op until Focus Mode is left.
            if (state.isFocusMode) return;
            if (!state.isDocked && !state.showNotesOnlyMode) {
                state.showNotesOnlyMode = true;
                applyDockLayout();
            }
            if (dom.searchInput) {
                dom.searchInput.focus();
                dom.searchInput.select();
            }
            return;
        case 'insertDateTime':
            insertDateTimeStamp();
            return;
        default:
            return;
    }
}

function runEscapeShortcutAction(action) {
    switch (action) {
        case 'tableContextMenu':
            hideTableContextMenu();
            return;
        case 'focusMenu':
            setFocusMenuVisible(false);
            return;
        case 'focusMode':
            toggleFocusMode();
            return;
        case 'trashPreview':
            restoreEditorAfterTrashPreview();
            return;
        case 'dockSplitDrag':
            endDockSplitResize();
            return;
        case 'helpPanel':
            setHelpPanelVisible(false);
            return;
        case 'settingsPanel':
            setSettingsPanelVisible(false);
            return;
        case 'trashPanel':
            setTrashPanelVisible(false);
            return;
        case 'titlebarOverflowMenu':
            setTitlebarOverflowMenuVisible(false);
            return;
        case 'colorPopup':
            toggleColorPopup(false);
            return;
        case 'tagSelector':
            tagsController.setSelectorVisible(false);
            return;
        default:
            return;
    }
}

function handleKeyboardShortcuts(event) {
    // The rich editor (ProseMirror) owns its own Mod+B / Mod+I / Mod+U keymaps
    // and calls preventDefault() when it handles a key. Without this guard the
    // same Ctrl+B keypress toggled bold twice (editor first, then this
    // handler) — net zero — so the shortcut appeared to do nothing while
    // typing in the editor. Skip anything another handler already consumed.
    //
    // Escape is exempt: ProseMirror's key capture preventDefaults Esc (and
    // Enter) unconditionally (captureKeyDown returns true for keyCode 27 just
    // to block native behaviour) without consuming it semantically. Honoring
    // that flag here would make the app's escape priority chain unreachable
    // whenever the editor is focused — the table context menu could never be
    // closed with Escape. Escape actions are idempotent "close one layer"
    // steps, so running the chain is always safe.
    if (event.defaultPrevented && event.key !== 'Escape') {
        return;
    }
    const intent = resolveKeyboardIntent(event, buildKeyboardUiState());
    if (!intent) {
        return;
    }

    event.preventDefault();

    if (intent.kind === 'toggleFocusMode') {
        toggleFocusMode();
        return;
    }

    if (intent.kind === 'escape') {
        runEscapeShortcutAction(intent.action);
        return;
    }

    runKeyboardShortcutAction(intent.action);
}

function insertDateTimeStamp() {
    const stamp = formatDateTimeStamp();
    state.richEditor?.insertText(stamp);
}

function handleLinkClicks(event) {
    if (event.target.tagName === 'A') {
        event.preventDefault();
        const href = event.target.href;
        if (href) {
            callApi('openExternal', href);
        }
    }
}

function handleTableContextMenu(event) {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest('td, th')) {
        hideTableContextMenu();
        return;
    }

    if (state.isTrashPreviewing || !state.richEditor?.selectTableCellAtPoint(event.clientX, event.clientY)) {
        hideTableContextMenu();
        return;
    }

    event.preventDefault();
    // Electron still emits webContents 'context-menu' after the DOM event; suppress
    // that native popup so only the table menu is visible.
    if (hasApiMethod('suppressNativeContextMenu')) {
        api.suppressNativeContextMenu();
    }
    showTableContextMenu(event.clientX, event.clientY);
}

function showTableContextMenu(left, top) {
    const menu = dom.tableContextMenu;
    if (!menu) return;

    menu.hidden = false;
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';

    const padding = 8;
    const maxLeft = Math.max(padding, window.innerWidth - menu.offsetWidth - padding);
    const maxTop = Math.max(padding, window.innerHeight - menu.offsetHeight - padding);
    menu.style.left = `${Math.min(Math.max(left, padding), maxLeft)}px`;
    menu.style.top = `${Math.min(Math.max(top, padding), maxTop)}px`;
    menu.style.visibility = 'visible';
}

function hideTableContextMenu() {
    if (dom.tableContextMenu) dom.tableContextMenu.hidden = true;
}

async function handleEditorImagePaste(event) {
    // Table paste (Excel/Sheets) already handled in TipTap and calls preventDefault.
    // Excel also puts a bitmap screenshot of the range on the clipboard — ignore it.
    if (event.defaultPrevented) return;

    const html = event.clipboardData?.getData('text/html')
        || event.originalEvent?.clipboardData?.getData('text/html')
        || '';
    if (/<table\b/i.test(html)) return;

    const items = event.clipboardData?.items || event.originalEvent?.clipboardData?.items;
    if (!items) return;

    let blob = null;
    for (const item of items) {
        if (item.type.indexOf('image') === 0) {
            blob = item.getAsFile();
            break;
        }
    }

    if (!blob) return;
    event.preventDefault();

    if (blob.size > CONSTANTS.MAX_IMAGE_BYTES) {
        const maxImageMb = Math.round(CONSTANTS.MAX_IMAGE_BYTES / (1024 * 1024));
        showNotification(`Image exceeds the maximum size limit of ${maxImageMb} MB.`, 'error');
        return;
    }

    const arrayBuffer = await blob.arrayBuffer();
    const buffer = new Uint8Array(arrayBuffer);

    if (!hasApiMethod('saveImage')) return;
    try {
        const filePath = await callApi('saveImage', buffer);
        if (filePath) state.richEditor?.insertImage(filePath);
    } catch (error) {
        console.error('Failed to save pasted image:', error);
    }
}

function setEditorContent(html) {
    state.richEditor?.setContent(html || '');
}

function clearEditorContent() {
    state.richEditor?.clear();
}

function getEditorHTML() {
    return state.richEditor?.getHTML() || '';
}

function focusEditor(position = 'end') {
    state.richEditor?.focus(position);
}

// ========================================
// PANEL VISIBILITY
// ========================================
function isPanelVisible(panel) {
    return Boolean(panel && panel.classList.contains('visible'));
}

function setPanelVisible(panel, isVisible, { onOpen, onChange } = {}) {
    if (!panel) return;
    panel.classList.toggle('visible', isVisible);
    panel.setAttribute('aria-hidden', isVisible ? 'false' : 'true');
    onChange?.(isVisible);
    if (isVisible) onOpen?.();
}

function setSettingsPanelVisible(isVisible) {
    setPanelVisible(dom.settingsPanel, isVisible, {
        onOpen: () => {
            dom.settingsPanel.scrollTop = 0;
            void loadBackupStatus();
            void loadCorruptedList();
        }
    });
}

function setHelpPanelVisible(isVisible) {
    setPanelVisible(dom.helpPanel, isVisible);
}

function setTrashPanelVisible(isVisible) {
    setPanelVisible(dom.trashPanel, isVisible, {
        onChange: (visible) => {
            dom.app?.classList.toggle('trash-panel-open', visible);
            dom.trashBtn?.classList.toggle('active', visible);
            // Closing the panel must also leave trash preview so the active note returns.
            if (!visible && state.isTrashPreviewing) {
                restoreEditorAfterTrashPreview();
            }
        },
        onOpen: () => {
            void renderTrashList();
        }
    });
}

function toggleTrashPanel() {
    if (!dom.trashPanel) return;
    const willShow = !isPanelVisible(dom.trashPanel);
    setTrashPanelVisible(willShow);
    if (willShow) {
        setHelpPanelVisible(false);
        setSettingsPanelVisible(false);
    }
}

// ========================================
// DOCK + LAYOUT
// ========================================
function applyDockStateObject(dockState) {
    if (typeof dockState === 'boolean') {
        state.isDocked = dockState;
        state.dockSide = state.settings.dockSide;
        if (state.isDocked) state.isNotesCollapsed = true;
        return;
    }

    const normalized = dockState && typeof dockState === 'object' ? dockState : {};
    state.isDocked = safeBoolean(normalized.isDocked, false);
    state.dockSide = normalized.dockSide === 'left' ? 'left' : state.settings.dockSide;
    if (state.isDocked) state.isNotesCollapsed = true;

    if (typeof normalized.floatingAlwaysOnTop === 'boolean') {
        state.settings.floatingAlwaysOnTop = normalized.floatingAlwaysOnTop;
    }
}

async function toggleSidebarMode() {
    if (state.isDockToggleInFlight) {
        console.warn('Dock toggle ignored because a previous toggle is still in progress.');
        return;
    }

    state.isDockToggleInFlight = true;
    const wasDocked = state.isDocked;
    if (dom.sidebarToggleBtn) {
        dom.sidebarToggleBtn.disabled = true;
        dom.sidebarToggleBtn.classList.add('toggling');
    }

    try {
        console.log(`Requesting dock toggle: ${wasDocked ? 'docked -> floating' : 'floating -> docked'}`);
        const nextDockState = await callApi('toggleSidebarMode');
        applyDockStateObject(nextDockState);
        const changedAsExpected = wasDocked ? !state.isDocked : state.isDocked;
        if (!changedAsExpected) {
            const message = wasDocked
                ? 'The app could not exit dock mode. Check the terminal for [dock] logs.'
                : 'The app could not enter dock mode. Check the terminal for [dock] logs.';
            console.error(message, nextDockState);
            showNotification(message, 'error');
        }
    } catch (error) {
        console.error('Failed to toggle dock mode:', error);
        showNotification(`Dock mode failed: ${error.message || 'Unknown error'}`, 'error');
        try {
            const currentDockState = await callApi('getSidebarMode');
            applyDockStateObject(currentDockState);
        } catch (refreshError) {
            console.error('Failed to refresh dock mode after toggle failure:', refreshError);
        }
    } finally {
        state.isDockToggleInFlight = false;
        if (dom.sidebarToggleBtn) {
            dom.sidebarToggleBtn.disabled = false;
            dom.sidebarToggleBtn.classList.remove('toggling');
        }
    }

    if (state.isDocked) {
        state.showNotesOnlyMode = false;
        state.isNotesCollapsed = true;
    }
    applySettingsToUi();
    applyDockLayout();
}

function toggleUndockedNotesView() {
    // Docked windows always show the notes list, and Focus Mode hides the
    // notes panel by design — flipping the view there would hide the editor
    // AND the panel (a blank window). Both are no-op guards, not errors.
    if (state.isDocked || state.isFocusMode) return;
    const returningToEditor = state.showNotesOnlyMode;
    state.showNotesOnlyMode = !state.showNotesOnlyMode;
    applyDockLayout();
    // Back to the editor → land at the end of the document, like after
    // picking a note from the list.
    if (returningToEditor) scrollEditorToBottom();
}

// ========================================
// PEEK MODE - collapse to a strip on blur
// ========================================
function setPeekCollapsed(collapsed) {
    state.isPeekCollapsed = collapsed;
    if (dom.app) {
        dom.app.classList.toggle('peek-collapsed', collapsed);
        // The reveal marker is a one-shot for the icon-style expand settle
        // (see handlePeekStateChange); dropping it on collapse keeps #app
        // tidy and makes the next reveal re-apply it fresh.
        if (collapsed) {
            dom.app.classList.remove('peek-reveal');
        }
    }
    // Quick menus would be clipped by the collapsed strip — close them.
    setFocusMenuVisible(false);
    setTitlebarOverflowMenuVisible(false);
    scheduleTitleFit();
    scheduleTitlebarOverflowUpdate();
}

// --- Icon-style expand reveal ------------------------------------------------
// Expanding from the "App icon" square: the main process glides the window
// back to full size (PEEK_ANIMATION_MS). Restoring the note UI the moment the
// broadcast arrives would squeeze the whole app into the tiny window and
// re-layout it on EVERY frame of the growth (titlebar overflow re-measures,
// title re-fit, editor reflow) — the jank that made peek feel anything but
// smooth. So the renderer holds the collapsed icon for exactly one glide (the
// same constant the main tween runs on — one shared clock, they cannot drift)
// and swaps the UI in at the settle, where layout.css fades it in via
// .peek-reveal. Collapse keeps the immediate flip: the icon pops in at once
// while the window glides onto it. Docked expands are excluded — the dock
// hands the geometry over instantly, so there is no glide to wait for.
let peekRevealTimer = 0;

function handlePeekStateChange(collapsed) {
    if (peekRevealTimer) {
        clearTimeout(peekRevealTimer);
        peekRevealTimer = 0;
    }
    const glideMs = Number(CONSTANTS.TIMING.PEEK_ANIMATION_MS);
    const shouldDeferReveal =
        !collapsed &&
        state.isPeekCollapsed &&
        state.settings.peekStyle === 'icon' &&
        !state.isDocked &&
        Number.isFinite(glideMs) &&
        glideMs > 0;

    if (shouldDeferReveal) {
        peekRevealTimer = setTimeout(() => {
            peekRevealTimer = 0;
            // Left on #app afterwards on purpose: the reveal fade only
            // (re)plays when a child comes back from display:none, i.e.
            // exactly at each peek re-reveal (layout.css).
            dom.app?.classList.add('peek-reveal');
            setPeekCollapsed(false);
        }, glideMs);
        return;
    }
    setPeekCollapsed(collapsed);
}

// --- Peek strip title: a drag handle, not an editor ---
// With Peek Mode on in Focus Mode, the note title IS the collapsed strip's
// bar (the real titlebar is hidden there). That bar must behave like window
// chrome: dragging it moves the window, and it never starts a rename.
//
// The state is keyed to "peek on + focus mode" — NOT to the collapsed flag —
// because the click that pins the strip open flips collapsed→expanded in the
// middle of the same gesture; a collapsed-only rule would swap the title's
// behavior under the cursor mid-drag. Docked windows are excluded (peek is
// suspended there and the AppBar owns the geometry).
const PEEK_TITLE_HANDLE_CLASS = 'peek-title-handle';
const PEEK_TITLE_DRAG_TOOLTIP = 'Drag to move the window';
// The title's own tooltip (invalid-filename-characters hint), captured at
// load so handle mode can restore it exactly when it hands editing back.
const NOTE_TITLE_EDIT_TOOLTIP = dom.noteTitleInput
    ? dom.noteTitleInput.getAttribute('title') || ''
    : '';

function applyPeekTitleHandle() {
    if (!dom.noteTitleInput || !dom.app) return;
    const active =
        state.settings.peekMode === true && state.isFocusMode === true && !state.isDocked;

    // The class drives the CSS drag region (shell.css): the title grabs
    // window moves, the row's ⋮/✕ buttons stay clickable.
    dom.app.classList.toggle(PEEK_TITLE_HANDLE_CLASS, active);
    dom.noteTitleInput.readOnly = active;
    // A read-only handle must not sit in the Tab order while in Focus Mode.
    dom.noteTitleInput.tabIndex = active ? -1 : 0;
    dom.noteTitleInput.title = active ? PEEK_TITLE_DRAG_TOOLTIP : NOTE_TITLE_EDIT_TOOLTIP;

    // Turning the title into a handle while it is mid-edit drops the caret;
    // the input's blur handler commits the pending rename as usual.
    if (active && document.activeElement === dom.noteTitleInput) {
        dom.noteTitleInput.blur();
    }
}

// --- Peek presentation tokens ----------------------------------------------
// The collapsed icon must match the main process exactly, in geometry AND in
// time: PEEK_ICON_SIZE drives the collapsed window bounds (peek-layout.js) and
// PEEK_ANIMATION_MS drives the collapse/expand glide (peek-service.js), while
// layout.css sizes #peek-icon with --peek-icon-size and pops it in over
// --peek-icon-pop-ms. Feeding both tokens from the same constants keeps the
// CSS halves of the choreography from ever drifting out of step with the
// window — the icon finishes popping exactly as the glide settles.
function applyPeekTokens() {
    if (!dom.app) return;
    const size = Number(CONSTANTS.PEEK_ICON_SIZE);
    if (Number.isFinite(size) && size > 0) {
        dom.app.style.setProperty('--peek-icon-size', `${Math.round(size)}px`);
    }
    const glideMs = Number(CONSTANTS.TIMING.PEEK_ANIMATION_MS);
    if (Number.isFinite(glideMs) && glideMs > 0) {
        dom.app.style.setProperty('--peek-icon-pop-ms', `${Math.round(glideMs)}ms`);
    }
}

// ========================================
// FOCUS MODE (F11) - Distraction-free writing
// ========================================
function toggleFocusMode() {
    state.isFocusMode = !state.isFocusMode;
    
    if (!dom.app) return;
    
    // Toggle focus mode class
    dom.app.classList.toggle('focus-mode', state.isFocusMode);

    // The titlebar is display:none while Focus Mode is on — drop any
    // leftover overflow decision so nothing leaks on exit.
    setTitlebarOverflowMenuVisible(false);
    scheduleTitlebarOverflowUpdate();

    // The title row re-fits its title for Focus Mode's larger font.
    scheduleTitleFit();

    // Focus Mode + Peek turns the title into the strip's drag handle.
    applyPeekTitleHandle();
    
    // Show/hide exit button
    if (dom.focusModeExitBtn) {
        dom.focusModeExitBtn.style.display = state.isFocusMode ? 'flex' : 'none';
    }

    // Keep the titlebar toggle in sync — every toggle path (button, F11,
    // Escape, exit button) routes through this function.
    if (dom.focusToggleBtn) {
        dom.focusToggleBtn.classList.toggle('active', state.isFocusMode);
        dom.focusToggleBtn.setAttribute('aria-pressed', state.isFocusMode ? 'true' : 'false');
        // Tooltip label carries the on/off state; the F11 chip comes from the
        // button's static data-shortcut.
        dom.focusToggleBtn.dataset.tooltip = state.isFocusMode
            ? 'Focus Mode: On'
            : 'Focus Mode';
    }
    
    // Focus on editor when entering focus mode
    if (state.isFocusMode && dom.editor) {
        setTimeout(() => {
            focusEditor('end');
        }, CONSTANTS.TIMING.FOCUS_EDITOR_FOCUS_DELAY_MS);
    }
}

function applyDockLayout() {
    if (!dom.app) return;

    dom.app.classList.remove('docked-left', 'docked-right');
    dom.app.classList.toggle('docked-mode', state.isDocked);
    if (state.isDocked) {
        dom.app.classList.add(state.dockSide === 'left' ? 'docked-left' : 'docked-right');
        
        // Move bottom bar inside main layout (after editor/splitter, before notes)
        if (dom.mainLayout && dom.bottomBar && dom.notesPanel && dom.bottomBar.parentElement !== dom.mainLayout) {
             dom.mainLayout.insertBefore(dom.bottomBar, dom.notesPanel);
        }
        
        // Show collapse button
        if (dom.collapseNotesBtn) dom.collapseNotesBtn.style.display = 'flex';
        
    } else {
        // Move bottom bar back to app (after main layout)
        if (dom.app && dom.bottomBar && dom.bottomBar.parentElement !== dom.app) {
             dom.app.appendChild(dom.bottomBar);
        }
        
        // Hide collapse button
        if (dom.collapseNotesBtn) dom.collapseNotesBtn.style.display = 'none';
    }

    // Handle collapsed state in dock mode
    const isCollapsed = state.isDocked && state.isNotesCollapsed;
    if (dom.notesPanel) {
        dom.notesPanel.classList.toggle('collapsed', isCollapsed);
    }
    dom.app.classList.toggle('notes-collapsed', isCollapsed);

    const showNotesPanel = state.isDocked || state.showNotesOnlyMode;
    if (dom.notesPanel) {
        if (state.isDocked) {
            if (state.notesSlideTimer) {
                clearTimeout(state.notesSlideTimer);
                state.notesSlideTimer = null;
            }
            dom.notesPanel.classList.toggle('visible', showNotesPanel);
            dom.notesPanel.classList.remove('sliding-in', 'sliding-out');
        } else if (showNotesPanel) {
            if (state.notesSlideTimer) {
                clearTimeout(state.notesSlideTimer);
                state.notesSlideTimer = null;
            }
            dom.notesPanel.classList.add('visible');
            dom.notesPanel.classList.remove('sliding-out');
            requestAnimationFrame(() => {
                dom.notesPanel.classList.add('sliding-in');
            });
            state.notesSlideTimer = setTimeout(() => {
                dom.notesPanel.classList.remove('sliding-in');
                state.notesSlideTimer = null;
            }, CONSTANTS.TIMING.NOTES_SLIDE_MS);
        } else if (dom.notesPanel.classList.contains('visible')) {
            if (state.notesSlideTimer) {
                clearTimeout(state.notesSlideTimer);
                state.notesSlideTimer = null;
            }
            dom.notesPanel.classList.remove('sliding-in');
            dom.notesPanel.classList.add('sliding-out');
            state.notesSlideTimer = setTimeout(() => {
                dom.notesPanel.classList.remove('visible');
                dom.notesPanel.classList.remove('sliding-out');
                state.notesSlideTimer = null;
            }, CONSTANTS.TIMING.NOTES_SLIDE_MS);
        } else {
            dom.notesPanel.classList.remove('sliding-in', 'sliding-out');
        }
    }

    dom.app.classList.toggle('show-notes-only', !state.isDocked && state.showNotesOnlyMode);

    if (dom.notesViewBtn) {
        const showingNotesOnly = !state.isDocked && state.showNotesOnlyMode;
        dom.notesViewBtn.classList.toggle('active', showingNotesOnly);
        // The tooltip label mirrors the action; the Ctrl+F chip comes from the
        // button's static data-shortcut.
        dom.notesViewBtn.dataset.tooltip = showingNotesOnly ? 'Back to editor' : 'Show all notes';
        dom.notesViewBtn.setAttribute('aria-label', showingNotesOnly
            ? 'Back to editor'
            : 'Show all notes (Ctrl+F)');
    }

    if (dom.sidebarToggleBtn) {
        dom.sidebarToggleBtn.classList.toggle('pinned', state.isDocked);
    }


    settingsController.updateFloatingTopToggleUi();
    // Docking changes which buttons exist and hides the window controls —
    // the overflow decision must be made against the new layout.
    scheduleTitlebarOverflowUpdate();
    // Docking also changes which quick-menu actions can do anything (Resize,
    // Pin on Top, Show All Notes become no-ops) — re-derive the focus menu's
    // items even while it is closed, so reopening never shows stale entries.
    renderQuickMenuItems(dom.focusMenuPopup);

    // Docked windows are never draggable (the AppBar owns geometry) — hand
    // the title back to editing there.
    applyPeekTitleHandle();
}

// ========================================
// DOCK SPLIT RESIZER
// ========================================
function setDockSplitRatio(nextRatio) {
    state.dockSplitRatio = clampNumber(
        nextRatio,
        CONSTANTS.DOCK_SPLIT.MIN_RATIO,
        CONSTANTS.DOCK_SPLIT.MAX_RATIO,
        CONSTANTS.DOCK_SPLIT.DEFAULT_RATIO
    );
    document.documentElement.style.setProperty('--dock-editor-ratio', state.dockSplitRatio.toFixed(2));
}

function beginDockSplitResize(event) {
    if (!state.isDocked) return;
    state.isDockSplitDragging = true;
    dom.app?.classList.add('dock-split-resizing');
    document.body.classList.add('dock-split-dragging');
    event.preventDefault();
    handleDockSplitResize(event);
}

function handleDockSplitResize(event) {
    if (!state.isDockSplitDragging || !state.isDocked || !dom.mainLayout) return;
    state.pendingResizeEvent = event;
    if (state.resizeRafId) return;

    state.resizeRafId = requestAnimationFrame(() => {
        state.resizeRafId = null;
        const pendingEvent = state.pendingResizeEvent;
        if (!pendingEvent || !dom.mainLayout) return;

        const rect = dom.mainLayout.getBoundingClientRect();
        if (rect.height <= 0) return;

        const splitterHeight = dom.dockSplitter?.getBoundingClientRect().height
            || CONSTANTS.DOCK_SPLIT.DRAG_HANDLE_PX;
        const minEditorHeight = CONSTANTS.DOCK_SPLIT.MIN_EDITOR_PX;
        const minNotesHeight = CONSTANTS.DOCK_SPLIT.MIN_NOTES_PX;
        const maxEditorHeight = Math.max(minEditorHeight, rect.height - minNotesHeight - splitterHeight);
        const fallbackEditorHeight = rect.height * (state.dockSplitRatio / 100);
        const pointerEditorHeight = pendingEvent.clientY - rect.top - splitterHeight / 2;
        const clampedEditorHeight = clampNumber(
            pointerEditorHeight,
            minEditorHeight,
            maxEditorHeight,
            fallbackEditorHeight
        );
        const ratio = (clampedEditorHeight / rect.height) * 100;
        setDockSplitRatio(ratio);
    });
}

function endDockSplitResize() {
    if (!state.isDockSplitDragging) return;
    state.isDockSplitDragging = false;
    state.pendingResizeEvent = null;

    if (state.resizeRafId) {
        cancelAnimationFrame(state.resizeRafId);
        state.resizeRafId = null;
    }

    dom.app?.classList.remove('dock-split-resizing');
    document.body.classList.remove('dock-split-dragging');
}

// ========================================
// NOTES
// ========================================
function normalizeLoadedNotes(loadedNotes) {
    return loadedNotes.map((note, index) => normalizeNoteRecord(note, index));
}

async function createNewNote() {
    // Flush any pending save before creating new note
    if (!(await flushPendingSave())) {
        notifyFlushFailure();
    }
    
    exitTrashPreview();
    // Clear search so the new note is visible
    state.searchQuery = '';
    if (dom.searchInput) dom.searchInput.value = '';

    const newNote = {
        id: Date.now(),
        title: '',
        content: '',
        pinned: false,
        deletedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };

    state.notes.unshift(newNote);
    state.currentNoteId = newNote.id;

    if (!state.isDocked && state.showNotesOnlyMode) {
        state.showNotesOnlyMode = false;
        applyDockLayout();
    }

    renderNotesList();
    applyNoteToEditor(newNote);

    try {
        await saveCurrentNote();
        updateSaveIndicator('saved');
    } catch {
        updateSaveIndicator('unsaved');
        showNotification('Could not save the new note.', 'error');
    }
    dom.noteTitleInput?.focus();
}

/**
 * Warn when the note being left could not be written to disk (e.g. a file
 * lock). The edits stay in memory and retry on the next edit or Ctrl+S, but
 * the user must not be lulled by a later green dot for a different note.
 */
function notifyFlushFailure() {
    showNotification(
        'Could not save the previous note — its changes are kept and will retry on your next edit or Ctrl+S.',
        'warning'
    );
}

async function selectNote(noteId, { scrollToBottom = false } = {}) {
    // Flush any pending save before switching
    if (!(await flushPendingSave())) {
        notifyFlushFailure();
    }
    
    // Update current note ID first, then exit trash preview
    // This ensures exitTrashPreview knows which note to show
    state.currentNoteId = noteId;
    exitTrashPreview();
    
    const note = getCurrentNote();
    if (!note) return;

    applyNoteToEditor(note);
    renderNotesList();

    if (!state.isDocked && state.showNotesOnlyMode) {
        state.showNotesOnlyMode = false;
        applyDockLayout();
    }

    if (scrollToBottom) {
        scrollEditorToBottom();
    }
}

function updateMetadataDisplay(note) {
    if (!dom.metaChars && !dom.metaCreated && !dom.metaUpdated) return;

    if (!note) {
        if (dom.metaChars) dom.metaChars.textContent = '0 chars';
        if (dom.metaCreated) dom.metaCreated.textContent = 'Created: -';
        if (dom.metaUpdated) dom.metaUpdated.textContent = 'Updated: -';
        // Update dot tooltips
        if (dom.metaCharsDot) dom.metaCharsDot.title = '0 chars';
        if (dom.metaCreatedDot) dom.metaCreatedDot.title = 'Created: -';
        if (dom.metaUpdatedDot) dom.metaUpdatedDot.title = 'Updated: -';
        return;
    }

    // Character count (strip HTML)
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = note.content || '';
    const textContent = tempDiv.textContent || tempDiv.innerText || '';
    const charCountText = `${textContent.length} chars`;
    if (dom.metaChars) dom.metaChars.textContent = charCountText;
    if (dom.metaCharsDot) dom.metaCharsDot.title = charCountText;

    // Date formatting - use relative time for updated (like in sidebar)
    const createdText = `Created: ${formatShortDate(note.createdAt)}`;
    const updatedText = `Updated: ${formatRelativeTime(note.updatedAt)}`;
    
    if (dom.metaCreated) dom.metaCreated.textContent = createdText;
    if (dom.metaUpdated) dom.metaUpdated.textContent = updatedText;
    
    // Update dot tooltips
    if (dom.metaCreatedDot) dom.metaCreatedDot.title = createdText;
    if (dom.metaUpdatedDot) dom.metaUpdatedDot.title = updatedText;
}

function refreshRelativeTimeDisplays() {
    const current = getCurrentNote();
    updateMetadataDisplay(current);
    renderNotesList();
}

function startRelativeTimeRefresh() {
    if (state.relativeTimeRefreshTimer) {
        clearInterval(state.relativeTimeRefreshTimer);
    }
    state.relativeTimeRefreshTimer = setInterval(() => {
        refreshRelativeTimeDisplays();
    }, RELATIVE_TIME_REFRESH_MS);
}

function applyNoteToEditor(note) {
    if (!note) return;
    setEditorContent(note.content || '');
    if (dom.noteTitleInput) dom.noteTitleInput.value = note.title || '';

    // Initialize character counter with proper color
    if (dom.titleCharCounter && dom.noteTitleInput) {
        const count = dom.noteTitleInput.value.length;
        dom.titleCharCounter.textContent = `${count}/${NOTE_TITLE_MAX_LENGTH}`;
        dom.titleCharCounter.classList.remove('warning', 'error');
        if (count >= NOTE_TITLE_MAX_LENGTH) {
            dom.titleCharCounter.classList.add('error');
        } else if (count > NOTE_TITLE_MAX_LENGTH * 0.8) {
            dom.titleCharCounter.classList.add('warning');
        }
    }

    updateMetadataDisplay(note);

    state.richEditor?.focus('start');

    // New note loaded → re-fit the title for the current mode.
    scheduleTitleFit();
}

async function deleteNote(noteId, event) {
    if (event) event.stopPropagation();
    const note = getNoteById(noteId);
    if (!note || isNoteDeleted(note)) return;
    if (getActiveNotes().length <= 1) return;

    // Ensure all queued writes are flushed before moving files to trash.
    // This avoids save-vs-delete races that can re-create a just-deleted file.
    await flushPendingSave();

    // Drop leftover pending for this note so a later queue tick cannot recreate it.
    saveController.discardPendingIf(noteId);

    // Move file to trash via main process
    const result = await callApi('deleteNote', noteId);
    if (!result.success) {
        console.error('Failed to delete note:', result.error);
        return;
    }

    // Update state
    note.deletedAt = new Date().toISOString();

    if (state.currentNoteId === noteId) {
        const remaining = getSortedActiveNotes();
        state.currentNoteId = remaining[0]?.id ?? null;
        const nextCurrent = getCurrentNote();
        if (nextCurrent) {
            applyNoteToEditor(nextCurrent);
        } else if (dom.editor) {
            clearEditorContent();
            if (dom.noteTitleInput) dom.noteTitleInput.value = '';
        }
    }

    renderNotesList();
    renderTrashList();
}

async function togglePin(noteId, event) {
    if (event) event.stopPropagation();
    const note = getNoteById(noteId);
    if (!note || isNoteDeleted(note)) return;
    note.pinned = !note.pinned;
    note.updatedAt = new Date().toISOString();
    if (note.id === state.currentNoteId) {
        updateMetadataDisplay(note);
    }
    renderNotesList();
    try {
        const result = await callApi('saveNote', note);
        if (!result?.success) {
            showNotification('Could not save pin change.', 'error');
        }
    } catch (error) {
        console.error('Failed to save pin state:', error);
        showNotification('Could not save pin change.', 'error');
    }
}

async function restoreNote(noteId, event) {
    if (event) event.stopPropagation();
    const note = getNoteById(noteId);
    if (!note || !isNoteDeleted(note)) return;
    
    // Restore file from trash via main process
    const result = await callApi('restoreNote', noteId);
    if (!result.success) {
        console.error('Failed to restore note:', result.error);
        return;
    }
    
    note.deletedAt = null;
    note.updatedAt = new Date().toISOString();
    
    // If we're previewing this note, exit trash preview and show the restored note
    if (state.isTrashPreviewing && state.trashPreviewNoteId === note.id) {
        state.currentNoteId = note.id;
        exitTrashPreview();
        applyNoteToEditor(note);
    } else if (!getCurrentNote()) {
        // No active note being displayed, show the restored note
        state.currentNoteId = note.id;
        applyNoteToEditor(note);
    }
    renderNotesList();
    renderTrashList();
}

async function permanentlyDeleteNote(noteId, event) {
    event?.stopPropagation();
    if (!confirm('Permanently delete this note? This cannot be undone.')) return;
    const result = await callApi('permanentDelete', noteId);
    if (!result.success) return;
    const wasPreviewingDeleted = state.isTrashPreviewing && state.trashPreviewNoteId === noteId;
    state.notes = state.notes.filter(note => note.id !== noteId);
    if (wasPreviewingDeleted) {
        // Must restore the active note — otherwise the editor keeps trash content
        // and the next edit overwrites the live note.
        restoreEditorAfterTrashPreview();
    }
    renderNotesList();
    void renderTrashList();
}

function setEditorReadOnly(isReadOnly) {
    if (isReadOnly) hideTableContextMenu();
    if (dom.editor) {
        state.richEditor?.setEditable(!isReadOnly);
        dom.editor.classList.toggle('read-only', isReadOnly);
    }
    if (dom.noteTitleInput) {
        dom.noteTitleInput.disabled = isReadOnly;
    }
    if (dom.app) {
        dom.app.classList.toggle('trash-preview', isReadOnly);
    }
}

function showTrashPreview(noteId) {
    const note = getNoteById(noteId);
    if (!note || !isNoteDeleted(note)) return;
    state.isTrashPreviewing = true;
    state.trashPreviewNoteId = note.id;
    state.lastActiveNoteId = state.currentNoteId;
    if (!state.isDocked && state.showNotesOnlyMode) {
        state.showNotesOnlyMode = false;
        applyDockLayout();
    }
    
    // Use filename as title for trash preview (without .html extension)
    const trashNote = {
        ...note,
        title: note.filename ? note.filename.replace(/\.html$/i, '') : note.title
    };
    
    applyNoteToEditor(trashNote);
    setEditorReadOnly(true);
}

function exitTrashPreview() {
    if (!state.isTrashPreviewing) return;
    state.isTrashPreviewing = false;
    state.trashPreviewNoteId = null;
    state.lastActiveNoteId = null;
    setEditorReadOnly(false);
    // Note: Don't call applyNoteToEditor here - let the caller handle it
    // This prevents double application and cursor issues
}

/** Leave trash preview and put the active note (if any) back in the editor. */
function restoreEditorAfterTrashPreview() {
    if (!state.isTrashPreviewing) return;
    exitTrashPreview();
    const activeNote = getCurrentNote();
    if (activeNote) {
        applyNoteToEditor(activeNote);
        return;
    }
    clearEditorContent();
    if (dom.noteTitleInput) dom.noteTitleInput.value = '';
    updateMetadataDisplay(null);
}

function getCurrentNote() {
    const note = getNoteById(state.currentNoteId);
    if (!note || isNoteDeleted(note)) return null;
    return note;
}

function updateNavigationButtonsState() {
    if (!dom.prevNoteBtn || !dom.nextNoteBtn) return;

    const activeNotes = getSortedActiveNotes();
    const index = activeNotes.findIndex(n => n.id === state.currentNoteId);
    const count = activeNotes.length;
    const isFirst = index <= 0;
    const isLast = index === -1 || index >= count - 1;
    const prevNote = index > 0 ? activeNotes[index - 1] : null;
    const nextNote = index >= 0 && index < count - 1 ? activeNotes[index + 1] : null;

    dom.prevNoteBtn.disabled = isFirst;
    dom.prevNoteBtn.style.opacity = isFirst ? '0.5' : '1';
    dom.prevNoteBtn.style.pointerEvents = isFirst ? 'none' : 'auto';
    dom.prevNoteBtn.title = prevNote ? `Previous: ${prevNote.title || 'Untitled'}` : 'No previous note';

    dom.nextNoteBtn.disabled = isLast;
    dom.nextNoteBtn.style.opacity = isLast ? '0.5' : '1';
    dom.nextNoteBtn.style.pointerEvents = isLast ? 'none' : 'auto';
    dom.nextNoteBtn.title = nextNote ? `Next: ${nextNote.title || 'Untitled'}` : 'No next note';
}

function triggerResetWindowSize() {
    if (state.isDocked) return;

    // The target size comes from settings, clamped to the floating minimums.
    const minWidth = CONSTANTS.MIN_FLOATING_WIDTH;
    const minHeight = CONSTANTS.MIN_FLOATING_HEIGHT;
    let w = state.settings.defaultWindowWidth || DEFAULT_SETTINGS.defaultWindowWidth;
    let h = state.settings.defaultWindowHeight || DEFAULT_SETTINGS.defaultWindowHeight;
    w = Math.max(w, minWidth);
    h = Math.max(h, minHeight);

    if (!hasApiMethod('resizeWindow')) return;

    // Whether this press resizes in place or snaps to the next screen
    // position (and what the stored cycle state becomes) is decided by the
    // pure helper, so the press sequence stays testable and predictable.
    const nextPress = resolveResetSizePress({
        now: Date.now(),
        lastResetTime: state.lastResetTime,
        snapIndex: state.resetSnapIndex,
        snapWindowMs: CONSTANTS.TIMING.RESET_SNAP_WINDOW_MS,
    });
    state.lastResetTime = nextPress.lastResetTime;
    state.resetSnapIndex = nextPress.snapIndex;

    void callApi('resizeWindow', {
        width: Math.round(w),
        height: Math.round(h),
        position: nextPress.position,
    });
}

async function handleEditorInput(event) {
    if (state.isTrashPreviewing) return;
    const current = getCurrentNote();
    if (!current || !dom.editor) return;

    let nextContent = getEditorHTML();
    
    // Strip empty placeholder content before saving
    // Normalize: remove all whitespace and compare
    const normalizedContent = nextContent.replace(/\s+/g, '').toLowerCase();
    const isEmptyPlaceholder = 
        normalizedContent === '<p></p>' ||
        normalizedContent === '<p><br></p>' ||
        normalizedContent === '<div><br></div>' ||
        normalizedContent === '<div><br/></div>' ||
        normalizedContent === '<br>' ||
        normalizedContent === '<br/>' ||
        normalizedContent === '';
    
    if (isEmptyPlaceholder) {
        nextContent = '';
    }
    
    // Check if content actually changed from last saved state
    const hasContentChanged = current.content !== nextContent;
    
    current.content = nextContent;
    
    // Update timestamp when content ACTUALLY changes (user is typing)
    // This captures the EDIT time, not the auto-save time
    if (hasContentChanged) {
        current.updatedAt = new Date().toISOString();
    }
    
    // Track that this note has pending changes
    state.pendingSaveNoteId = current.id;
    
    // Update metadata display (shows EDIT time - when user last typed)
    updateMetadataDisplay(current);
    
    // Show unsaved indicator
    updateSaveIndicator('unsaved');

    // Debounced save — serialized via saveController to prevent concurrent writes
    scheduleDebouncedSave();

    // Auto-scroll to cursor when typing. Task-checkbox toggles arrive with
    // skipScroll=true (set by the editor bundle's change guard): they save
    // like any edit but must never scroll the view away from the user.
    if (!event || event.skipScroll !== true) {
        scrollToCursor();
    }
}

function enqueuePendingSave() {
    return saveController.enqueuePendingSave();
}

function scheduleDebouncedSave() {
    saveController.scheduleDebouncedSave();
}

/**
 * Flush any pending save immediately.
 * Cancels the debounce timer and chains a save onto the promise queue,
 * then awaits the entire queue. Returns false if unsaved work remains.
 */
async function flushPendingSave() {
    return saveController.flushPendingSave();
}

/** Immediate save (Ctrl+S): pull latest editor content, then flush. */
async function saveNow() {
    if (state.isTrashPreviewing) return false;
    const current = getCurrentNote();
    if (!current) return false;

    // Capture latest body into the note object (also sets pendingSaveNoteId).
    await handleEditorInput({ type: 'manual-save', skipScroll: true });
    if (dom.noteTitleInput) {
        current.title = dom.noteTitleInput.value;
    }

    const saved = await flushPendingSave();
    if (!saved) {
        showNotification('Could not save this note.', 'error');
    }
    return saved;
}

function scrollToCursor() {
    if (!dom.editor || !state.richEditor) return;
    state.richEditor.scrollToSelection(dom.editor, state.settings.typewriterMode);
}

// No /g flag: .test() with /g is stateful and flips true/false on repeated calls.
const INVALID_FILENAME_CHARS = /[\\/:*?"<>|]/;

async function handleTitleInput() {
    if (state.isTrashPreviewing) return;
    const current = getCurrentNote();
    if (!current || !dom.noteTitleInput) return;

    let nextTitle = dom.noteTitleInput.value;
    const maxLength = NOTE_TITLE_MAX_LENGTH;

    // Strip invalid filename characters in real-time
    const originalLength = nextTitle.length;
    const hasInvalidChars = INVALID_FILENAME_CHARS.test(nextTitle);
    nextTitle = nextTitle.replace(/[\\/:*?"<>|]/g, '');

    if (hasInvalidChars) {
        dom.noteTitleInput.classList.add('has-invalid-char');
        setTimeout(() => {
            dom.noteTitleInput.classList.remove('has-invalid-char');
        }, CONSTANTS.TIMING.INVALID_TITLE_FLASH_MS);
    }

    if (nextTitle.length !== originalLength && dom.noteTitleInput.value !== nextTitle) {
        const cursorPos = dom.noteTitleInput.selectionStart;
        dom.noteTitleInput.value = nextTitle;
        const newCursorPos = Math.max(0, cursorPos - (originalLength - nextTitle.length));
        dom.noteTitleInput.setSelectionRange(newCursorPos, newCursorPos);
    }

    if (dom.titleCharCounter) {
        const count = nextTitle.length;
        dom.titleCharCounter.textContent = `${count}/${maxLength}`;
        dom.titleCharCounter.classList.toggle('warning', count > maxLength * 0.8 && count <= maxLength);
        dom.titleCharCounter.classList.toggle('error', count > maxLength);
    }

    const hasTitleChanged = current.title !== nextTitle;
    current.title = nextTitle;

    if (hasTitleChanged) {
        current.updatedAt = new Date().toISOString();
    }

    updateMetadataDisplay(current);
    renderNotesList();
    updateSaveIndicator('unsaved');
    state.pendingSaveNoteId = current.id;
    scheduleDebouncedSave();
}

function adjustFontSize(delta) {
    const current = state.settings.fontSize || DEFAULT_SETTINGS.fontSize;
    const next = clampNumber(
        current + delta,
        SETTINGS_LIMITS.fontSize.min,
        SETTINGS_LIMITS.fontSize.max,
        current
    );
    updateSettings({ fontSize: next });
}

function updateFontColor(color) {
    state.richEditor?.setColor(color);
    
    // Also update current setting for the next note / persistence if desired
    // This will update the indicator and default state
    updateSettings({ fontColor: color });
}

async function saveNoteToFile(note) {
    if (!note) return null;

    try {
        const result = await callApi('saveNote', note);
        if (!result?.success) {
            throw new Error(result?.error || 'Save failed');
        }
        return result;
    } catch (error) {
        console.error('Failed to save note:', error);
        showSaveError();
        throw error;
    }
}

async function saveCurrentNote() {
    const note = getCurrentNote();
    const result = await saveNoteToFile(note);

    // If the repo chose a unique filename (collision), keep the title field in sync.
    if (result?.filename && note) {
        const filenameWithoutExt = result.filename.replace(/\.html$/i, '');
        if (filenameWithoutExt !== note.title) {
            note.title = filenameWithoutExt;
            if (state.currentNoteId === note.id && dom.noteTitleInput) {
                dom.noteTitleInput.value = filenameWithoutExt;
                if (dom.titleCharCounter) {
                    dom.titleCharCounter.textContent = `${filenameWithoutExt.length}/${NOTE_TITLE_MAX_LENGTH}`;
                    dom.titleCharCounter.classList.remove('warning', 'error');
                }
            }
        }
    }

    return result;
}

function showSaveError() {
    // Simple visual feedback for save error (single full-width title border)
    const titleWrapper = dom.noteTitleInput?.closest('.note-title-wrapper');
    if (titleWrapper) {
        titleWrapper.style.borderBottomColor = '#ff5555';
        setTimeout(() => {
            titleWrapper.style.borderBottomColor = '';
        }, CONSTANTS.TIMING.SAVE_ERROR_CLEAR_MS);
    }
}

// ========================================
// FORMAT SHORTCUT HELPERS
// ========================================
function wrapSelection(command, value = null) {
    if (command === 'bold') {
        state.richEditor?.toggleBold();
    } else if (command === 'italic') {
        state.richEditor?.toggleItalic();
    } else if (command === 'underline') {
        state.richEditor?.toggleUnderline();
    }
}

/**
 * Insert TipTap's default table (3×3 with header row).
 * Note: window.prompt is unreliable/unsupported in Electron (often returns null),
 * so we do not use browser prompts for size. Use right-click after insert to
 * add/remove rows and columns.
 */
function insertTableAtCursor() {
    if (state.isTrashPreviewing) return;
    if (!state.richEditor) {
        showNotification('Editor is not ready yet.', 'warning');
        return;
    }

    const completed = state.richEditor.insertTable({
        rows: 3,
        cols: 3,
        withHeaderRow: true,
    });
    if (!completed) {
        showNotification('Could not insert a table here. Click in the note first.', 'warning');
    }
}

// ========================================
// TIME FORMAT
// ========================================
// ========================================
// AUTO-BACKUP
// ========================================
async function runAutoBackup() {
    try {
        const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

        // Complete days only (partial failures leave the day eligible for retry).
        const checkResult = await callApi('checkBackupExists', today);
        if (!checkResult.exists) {
            const result = await callApi('createBackup', today);
            if (result.success) {
                console.log(`Auto-backup created: ${today} (${result.count} notes)`);
            } else {
                console.error('Auto-backup incomplete:', result.error || 'unknown error');
                const detail = result.error
                    ? ` ${result.error}`
                    : '';
                showNotification(
                    `Daily backup incomplete.${detail} Your notes are still on disk; backup will retry next launch.`,
                    'error'
                );
            }
        }

        // Prune expired day folders whether or not today's run was already complete.
        await callApi('cleanupOldBackups', CONSTANTS.BACKUP_RETENTION_DAYS);
    } catch (error) {
        console.error('Auto-backup failed:', error);
        showNotification(
            'Daily backup failed. Your notes are still on disk; backup will retry next launch.',
            'error'
        );
    } finally {
        await loadBackupStatus();
    }
}

function formatTimestamp(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';

    const datePart = date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric'
    });
    const timePart = date.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
    });

    return `${datePart} ${timePart}`;
}

// ========================================
// START
// ========================================
document.addEventListener('DOMContentLoaded', () => {
    void init();
});
})();
