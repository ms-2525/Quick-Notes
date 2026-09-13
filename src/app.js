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
const { createTitlebarOverflowController } = require('./renderer/titlebar-overflow.js');
const { ratioFromPointer, clampDockRatio } = require('./renderer/dock-split.js');
const { computeAnchoredPopupPosition } = require('./renderer/popup-position.js');
const { createSaveController } = require('./renderer/save-controller.js');
const {
    createNotesListController,
    stripHtmlToText,
} = require('./renderer/notes-list.js');
// One owner for empty-note HTML + title sanitize/counter rules:
const {
    normalizeEmptyHtml,
    sanitizeNoteTitle,
    titleCounterState,
} = require('./renderer/note-text.js');
const { createTrashListController } = require('./renderer/trash-list.js');
const { pruneExpiredTrashNotes } = require('./renderer/trash-prune.js');
const { createCorruptedListController } = require('./renderer/corrupted-list.js');
const { createSettingsController } = require('./renderer/settings-helpers.js');
const { createTagsController } = require('./renderer/tags.js');
const { resolveResetSizePress } = require('./renderer/reset-size.js');
const { scrollHorizontalOnWheel } = require('./renderer/wheel-scroll.js');
const { createTooltipController } = require('./renderer/tooltip.js');
const { createNoteSearchBarController } = require('./renderer/note-search-bar.js');

const DEFAULT_SETTINGS = { ...CONSTANTS.DEFAULT_SETTINGS };

const SAVE_DEBOUNCE_MS = CONSTANTS.TIMING.SAVE_DEBOUNCE_MS;
const RELATIVE_TIME_REFRESH_MS = CONSTANTS.TIMING.RELATIVE_TIME_REFRESH_MS;
const NOTE_TITLE_MAX_LENGTH = CONSTANTS.MAX_NOTE_TITLE_LENGTH;
const TITLE_COUNTER_WARNING_RATIO = CONSTANTS.TITLE_COUNTER_WARNING_RATIO;
const TRASH_RETENTION_MS = CONSTANTS.TRASH_RETENTION_MS;
const NOTE_SEARCH_DEBOUNCE_MS = CONSTANTS.TIMING.SEARCH_DEBOUNCE_MS;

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
    
    // The SHARED tooltip owns this hint: data-tooltip feeds
    // createTooltipController (the dot itself is pointer-events:none, so the
    // container is the hover target). Never a native title here.
    dom.saveDot.dataset.tooltip = tooltipText;
    if (dom.saveIndicator) {
        dom.saveIndicator.dataset.tooltip = tooltipText;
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
    // Retention runs from the deletion stamp the repository writes when a note
    // is trashed. Expired items are permanently deleted once per load; ones
    // that cannot be deleted stay in Trash and are reported.
    try {
        const { failures } = await pruneExpiredTrashNotes({
            loadTrashNotes: () => callApi('loadTrash'),
            permanentDelete: noteId => callApi('permanentDelete', noteId),
            retentionMs: TRASH_RETENTION_MS,
        });
        if (failures.length > 0) {
            reportActionFailure(
                `Could not remove ${failures.length} old item(s) from the Trash; they will be retried next launch.`,
                failures
            );
        }
    } catch (error) {
        reportActionFailure('Could not clean old items from the Trash.', error);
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
    emptyTrashBtn: document.getElementById('empty-trash-btn'),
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
    noteSearchBtn: document.getElementById('note-search-btn'),
    noteSearchBar: document.getElementById('note-search-bar'),
    noteSearchInput: document.getElementById('note-search-input'),
    noteSearchCount: document.getElementById('note-search-count'),
    noteSearchPrevBtn: document.getElementById('note-search-prev-btn'),
    noteSearchNextBtn: document.getElementById('note-search-next-btn'),
    noteSearchCloseBtn: document.getElementById('note-search-close-btn'),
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

/**
 * Title placeholder shipped in index.html. The empty-state hint replaces it
 * while there are no notes; every note shown must bring it back.
 */
const DEFAULT_NOTE_TITLE_PLACEHOLDER = dom.noteTitleInput?.placeholder || '';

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
// FIND IN NOTE BAR
// Visibility + the highlight state live here and in the editor bundle; the
// pure controller (renderer/note-search-bar.js) owns the input, the three
// buttons and the count label. Highlights are editor decorations — never
// note content — so searching can never dirty or rewrite the note.
// ========================================
const noteSearchBarController = createNoteSearchBarController({
    getDom: () => ({
        input: dom.noteSearchInput,
        count: dom.noteSearchCount,
        prevBtn: dom.noteSearchPrevBtn,
        nextBtn: dom.noteSearchNextBtn,
        closeBtn: dom.noteSearchCloseBtn,
    }),
    onQueryChange: query => applyNoteSearchQuery(query),
    onNext: () => stepNoteSearch(1),
    onPrev: () => stepNoteSearch(-1),
    onClose: () => closeNoteSearch(),
    debounceMs: NOTE_SEARCH_DEBOUNCE_MS,
});

// ========================================
// APP STATE
// ========================================
const state = {
    notes: [],
    currentNoteId: null,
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
    // Single source of truth for dirty notes; timer/queue live in saveController only.
    pendingSaveNoteId: null,
    relativeTimeRefreshTimer: null,
    isFocusMode: false,  // Focus mode (F11) - distraction-free writing
    isNoteSearchVisible: false,  // Find-in-note bar open (Ctrl+Shift+F / magnifier)
    isPeekCollapsed: false,  // Peek mode strip state (reported by main process)
    richEditor: null
};

const saveController = createSaveController({
    debounceMs: SAVE_DEBOUNCE_MS,
    getPendingNoteId: () => state.pendingSaveNoteId,
    setPendingNoteId: noteId => {
        state.pendingSaveNoteId = noteId;
    },
    // The queue passes the claimed note id; the write persists that note.
    saveNote: noteId => saveNoteById(noteId),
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
    onOpenNote: noteId => openNoteFile(noteId),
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
    onLoadError: error => reportActionFailure('Could not load the Trash.', error),
});

/** Settings → Note recovery: trash-style list for corrupted note files.
 *  Owns the row DOM, the empty state and the delegated restore — the
 *  settings controller stays settings (appearance, dock, fonts, backup). */
const corruptedListController = createCorruptedListController({
    getListEl: () => dom.corruptedList,
    loadCorruptedNotes: () => callApi('loadCorrupted'),
    hasLoadCorrupted: () => hasApiMethod('loadCorrupted'),
    restoreCorruptedNote: filename => callApi('restoreCorrupted', filename),
    onRestored: async () => {
        await loadNotesFromMain({ skipCorruptedToast: true });
        renderNotesList();
        selectInitialNote();
        showNotification('Note restored from Corrupted folder.', 'info');
    },
    onRestoreError: error => {
        console.error('Failed to restore corrupted note:', error);
        showNotification(
            error?.message || 'Could not restore that note.',
            'error'
        );
    },
    onLoadError: error => reportActionFailure('Could not load corrupted notes.', error),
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
    cleanupImages: async () => {
        // A just-pasted image is referenced by a debounced save; flush it first
        // so cleanup can never delete a file that is about to be referenced.
        if (!(await flushPendingSave())) {
            notifyFlushFailure();
            return { success: false, error: 'Pending note changes could not be saved.' };
        }
        return callApi('cleanupImages');
    },
    getDataPath: () => callApi('getDataPath'),
    hasGetDataPath: () => hasApiMethod('getDataPath'),
    getBackupStatus: () => callApi('getBackupStatus'),
    hasGetBackupStatus: () => hasApiMethod('getBackupStatus'),
    onUpdateError: error => {
        console.error('Failed to update settings via main process:', error);
        showNotification(
            error?.message || 'Could not save settings. Check free disk space and folder permissions.',
            'error'
        );
    },
    onNoteSaveError: error => reportActionFailure(
        'Could not save the note after changing the editor style.',
        error
    ),
    onOpenDataFolderError: error => reportActionFailure('Could not open the notes folder.', error),
    onCleanupError: error => reportActionFailure('Could not clean unused images.', error),
    onLoadDataPathError: error => console.error('Failed to load data path:', error),
    onLoadBackupStatusError: error => console.error('Failed to load backup status:', error),
});

// ========================================
// QUICK MENUS + TITLEBAR OVERFLOW (controller)
// Both quick menus (Focus Mode ⋮ + the titlebar ⋮ overflow), the titlebar
// measure/probe policy and the shared click forwarding live in
// src/renderer/titlebar-overflow.js (createTitlebarOverflowController) —
// one availability brain for both menus. app.js keeps only the wiring:
// ResizeObserver attachment, event binding and mode re-derives.
// ========================================
const titlebarOverflowController = createTitlebarOverflowController({
    getDom: () => ({
        app: dom.app,
        titlebar: dom.titlebar,
        overflowBtn: dom.titlebarOverflowBtn,
        overflowPopup: dom.titlebarOverflowPopup,
        focusMenuPopup: dom.focusMenuPopup,
    }),
    isDocked: () => state.isDocked,
    isFocusMode: () => state.isFocusMode,
    hideTooltip: () => tooltipController.hide(),
});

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
   TITLEBAR OVERFLOW (⋮) — wiring only
   The collapse order, the measure/probe policy, the two-pass ⋮ budgeting
   and both quick menus live in createTitlebarOverflowController
   (src/renderer/titlebar-overflow.js).
   ============================================================ */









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
        // (Out-of-band callers keep the rAF scheduler in the controller.)
        new ResizeObserver(() => titlebarOverflowController.update()).observe(dom.titlebar);
    }
    titlebarOverflowController.scheduleUpdate();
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
    return corruptedListController.render();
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
        // Single source of truth for table geometry (src/constants.js): the
        // editor bundle cannot import constants.js (window-global script), so
        // the values are passed in here at create() time.
        tableCellMinWidth: CONSTANTS.TABLE_CELL_MIN_WIDTH,
        tableDefaultRows: CONSTANTS.TABLE_DEFAULT_ROWS,
        tableDefaultCols: CONSTANTS.TABLE_DEFAULT_COLS,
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

        // Files that could not be read are not moved; they are reported and
        // retried on the next launch.
        const failed = result?.failed || [];
        if (failed.length > 0) {
            console.warn(`Could not read ${failed.length} note file(s)`);
            showNotification(
                `${failed.length} note file(s) could not be read. They will be retried on the next launch.`,
                'warning'
            );
        }

        // Duplicate copies (a save could not remove its old file) are moved
        // into Note recovery so the notes list never shows the same note twice.
        const duplicates = result?.duplicates || [];
        if (duplicates.length > 0) {
            console.warn(`Moved ${duplicates.length} duplicate note file(s) to recovery`);
            showNotification(
                `${duplicates.length} duplicate note file(s) were moved to Note recovery.`,
                'warning'
            );
        }

        state.notes = normalizeLoadedNotes(safeArray(loaded));

        // Prune old deleted notes from trash (files older than retention)
        await pruneTrashFiles();
    } catch (error) {
        reportActionFailure('Could not load your notes.', error);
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

/**
 * Log a failed user action and surface it with the shared error toast.
 *
 * The single helper behind every user-visible failure message (load, delete,
 * restore, permanent delete, empty trash, paste, link, trash upkeep). It reuses
 * showNotification — never create a second toast/notice widget — and always
 * keeps the console log, so details survive for debugging.
 */
function reportActionFailure(userMessage, detail) {
    if (detail === undefined || detail === null) {
        console.error(userMessage);
    } else {
        console.error(userMessage, detail);
    }
    showNotification(userMessage, 'error');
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
        titlebarOverflowController.setFocusMenuVisible(
            !titlebarOverflowController.isFocusMenuVisible()
        );
    });

    // Both quick menus share ONE forward-click implementation (in the
    // controller) — an item click closes its menu and clicks the real button.
    on(dom.focusMenuPopup, 'click', (event) => {
        titlebarOverflowController.forwardItemClick(event, 'focus');
    });

    on(dom.titlebarOverflowBtn, 'click', (event) => {
        event.stopPropagation();
        titlebarOverflowController.setOverflowMenuVisible(
            !titlebarOverflowController.isOverflowMenuVisible()
        );
    });

    on(dom.titlebarOverflowPopup, 'click', (event) => {
        titlebarOverflowController.forwardItemClick(event, 'overflow');
    });

    // Click anywhere else → close either quick menu (mousedown so it lands
    // before focus jumps).
    document.addEventListener('mousedown', (event) => {
        titlebarOverflowController.closeMenusOnOutsidePointerDown(event);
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

    on(dom.emptyTrashBtn, 'click', (event) => {
        event.stopPropagation();
        void emptyTrash();
    });

    notesListController.bindEvents(on);
    trashListController.bindEvents(on);
    corruptedListController.bindEvents(on);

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
    noteSearchBarController.bind();

    // Window focus/blur for border color
    on(window, 'focus', () => {
        dom.app?.classList.add('window-focused');
    });
    
    on(window, 'blur', () => {
        dom.app?.classList.remove('window-focused');
        // A popup left open while the app is in the background is stale UI —
        // close it. The ⋮ button itself stays visible while buttons are
        // collapsed, so collapsed controls remain reachable on re-focus.
        titlebarOverflowController.setOverflowMenuVisible(false);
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

        if (!(await flushPendingSave())) {
            notifyFlushFailure();
        }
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

    // Find in note: magnifier toggles the bar; closing hands focus back
    // to the editor so keyboard users never land on a dead button.
    on(dom.noteSearchBtn, 'click', () => {
        if (state.isNoteSearchVisible) {
            closeNoteSearch({ restoreEditorFocus: true });
        } else {
            setNoteSearchVisible(true);
        }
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

// Color palette popup geometry. The chrome (background/border/shadow/z-index)
// lives in styles/chrome.css under .color-palette-popup; only size and
// position are set here because the popup is placed in JS by the shared
// helper (see renderer/popup-position.js).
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
            `position:absolute;left:${left}px;top:${top}px;width:${COLOR_POPUP_WIDTH_PX}px;height:${COLOR_POPUP_HEIGHT_PX}px;`;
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
        focusMenu: titlebarOverflowController.isFocusMenuVisible(),
        noteSearch: state.isNoteSearchVisible,
        titlebarOverflowMenu: titlebarOverflowController.isOverflowMenuVisible(),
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
        case 'findInNote':
            openNoteSearchFromShortcut();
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
            titlebarOverflowController.setFocusMenuVisible(false);
            return;
        case 'noteSearch':
            closeNoteSearch({ restoreEditorFocus: true });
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
            titlebarOverflowController.setOverflowMenuVisible(false);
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
    // Read-only trash preview: programmatic inserts must not change the note.
    if (state.isTrashPreviewing) return;
    const stamp = formatDateTimeStamp();
    state.richEditor?.insertText(stamp);
}

async function openNoteFile(noteId) {
    let result;
    try {
        result = await callApi('openNoteFile', noteId);
    } catch (error) {
        reportActionFailure('Could not open that note file.', error);
        return;
    }
    if (!result?.success) {
        reportActionFailure('Could not open that note file.', result?.error);
    }
}

function handleLinkClicks(event) {
    const anchor = event.target.closest?.('a');
    if (anchor) {
        event.preventDefault();
        const href = anchor.href;
        if (href) {
            // Main returns false when the URL is blocked or the open fails —
            // both must be visible, not silent (openExternal never rejects for
            // a blocked URL, it returns false).
            void callApi('openExternal', href)
                .then(opened => {
                    if (!opened) reportActionFailure('Could not open that link.');
                })
                .catch(error => reportActionFailure('Could not open that link.', error));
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

function showTableContextMenu(x, y) {
    const menu = dom.tableContextMenu;
    if (!menu) return;

    // Same recipe as every anchored popup (see renderer/popup-position.js):
    // measure the hidden menu, then let the shared math clamp the left edge
    // inside the window and open above the click point — dropping below it
    // when there is no headroom. The click point acts as a 0x0 anchor.
    menu.hidden = false;
    menu.style.visibility = 'hidden';
    menu.style.left = '0px';
    menu.style.top = '0px';

    const { left, top } = computeAnchoredPopupPosition({
        anchorTop: y,
        anchorBottom: y,
        anchorLeft: x,
        popupWidth: menu.offsetWidth,
        popupHeight: menu.offsetHeight,
        viewportWidth: window.innerWidth,
    });
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = 'visible';
}

function hideTableContextMenu() {
    if (dom.tableContextMenu) dom.tableContextMenu.hidden = true;
}

async function handleEditorImagePaste(event) {
    // Read-only trash preview: never insert, and never write an image file.
    if (state.isTrashPreviewing) {
        event.preventDefault();
        return;
    }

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

    // From here the paste is already prevented — any failure below must be
    // visible, or the user's image would silently vanish.
    try {
        const arrayBuffer = await blob.arrayBuffer();
        const buffer = new Uint8Array(arrayBuffer);

        if (!hasApiMethod('saveImage')) {
            reportActionFailure('Could not save the pasted image.');
            return;
        }
        const filePath = await callApi('saveImage', buffer);
        // saveImage returns null on size/IO failure instead of throwing —
        // paste was already cancelled, so a missing path must toast.
        if (!filePath) {
            reportActionFailure('Could not save the pasted image.');
            return;
        }
        state.richEditor?.insertImage(filePath);
    } catch (error) {
        reportActionFailure('Could not save the pasted image.', error);
    }
}

function setEditorContent(html) {
    state.richEditor?.setContent(html || '');
}

function clearEditorContent() {
    setNoteSearchVisible(false);
    state.richEditor?.clear();
}

function getEditorHTML() {
    return state.richEditor?.getHTML() || '';
}

function focusEditor(position = 'end') {
    state.richEditor?.focus(position);
}

// ========================================
// FIND IN NOTE
// Highlights are decorations inside the Tiptap adapter (never document
// content), so searching can never dirty the note or reach the file on
// disk. Query edits are debounced in the controller (SEARCH_DEBOUNCE_MS).
// ========================================
/** Push the count label to the editor's current search state. */
function refreshNoteSearchCount() {
    if (!state.isNoteSearchVisible) return;
    noteSearchBarController.setCount(state.richEditor?.getNoteSearchState() || null);
}

/** Run (or re-run) the query against the open note and show "N of M". */
function applyNoteSearchQuery(query) {
    noteSearchBarController.setCount(state.richEditor?.setNoteSearch(query) || null);
}

/** Jump to the next (1) / previous (-1) match, wrapping at the ends. */
function stepNoteSearch(direction) {
    noteSearchBarController.setCount(state.richEditor?.noteSearchStep(direction) || null);
}

/**
 * Show/hide the find bar. Opening focuses the input (text pre-selected);
 * closing drops the highlights so no yellow is left behind.
 */
function setNoteSearchVisible(visible) {
    const next = visible === true;
    state.isNoteSearchVisible = next;
    if (dom.noteSearchBar) dom.noteSearchBar.hidden = !next;
    if (dom.noteSearchBtn) {
        dom.noteSearchBtn.classList.toggle('active', next);
        dom.noteSearchBtn.setAttribute('aria-pressed', String(next));
    }
    if (next) {
        noteSearchBarController.focusInput({ selectAll: true });
        applyNoteSearchQuery(noteSearchBarController.getQuery());
    } else {
        noteSearchBarController.cancelPendingQuery();
        state.richEditor?.clearNoteSearch();
        noteSearchBarController.setCount(null);
    }
}

/** Ctrl+Shift+F: open the bar, or re-focus its input when already open. */
function openNoteSearchFromShortcut() {
    if (state.isNoteSearchVisible) {
        noteSearchBarController.focusInput({ selectAll: true });
        return;
    }
    setNoteSearchVisible(true);
}

/** User-initiated close (Esc / ×): hand focus back to the editor. */
function closeNoteSearch({ restoreEditorFocus = false } = {}) {
    setNoteSearchVisible(false);
    if (restoreEditorFocus) {
        state.richEditor?.focusPreserveSelection();
    }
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
    titlebarOverflowController.setFocusMenuVisible(false);
    titlebarOverflowController.setOverflowMenuVisible(false);
    scheduleTitleFit();
    titlebarOverflowController.scheduleUpdate();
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
    titlebarOverflowController.setOverflowMenuVisible(false);
    titlebarOverflowController.scheduleUpdate();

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
    titlebarOverflowController.scheduleUpdate();
    // Docking also changes which quick-menu actions can do anything (Resize,
    // Pin on Top, Show All Notes become no-ops) — re-derive both menus' items
    // even while they are closed, so reopening never shows stale entries.
    titlebarOverflowController.renderMenus();

    // Docked windows are never draggable (the AppBar owns geometry) — hand
    // the title back to editing there.
    applyPeekTitleHandle();
}

// ========================================
// DOCK SPLIT RESIZER
// ========================================
function setDockSplitRatio(nextRatio) {
    // clampDockRatio (src/renderer/dock-split.js) is the single owner of the
    // dock-split ratio rule: [MIN_RATIO, MAX_RATIO] with DEFAULT_RATIO as the
    // fallback for non-numeric values.
    state.dockSplitRatio = clampDockRatio(nextRatio, CONSTANTS.DOCK_SPLIT, clampNumber);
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
        // Pointer → ratio math is pure (src/renderer/dock-split.js); this
        // function keeps only the pointer capture, the rAF hop and the
        // --dock-editor-ratio write (via setDockSplitRatio).
        const ratio = ratioFromPointer({
            clientY: pendingEvent.clientY,
            layoutTop: rect.top,
            layoutHeight: rect.height,
            splitterHeight,
            currentRatio: state.dockSplitRatio,
            limits: CONSTANTS.DOCK_SPLIT,
            clampNumber,
        });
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

    // Character count — the SAME plain-text stripping the notes list uses
    // (renderer/notes-list.js). Do not grow a second HTML-to-text probe here.
    const charCountText = `${stripHtmlToText(note.content || '').length} chars`;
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

/**
 * One paint of the title character counter (load, type, and post-save
 * filename sync all use this). The warning/error thresholds come from the
 * shared titleCounterState rule — never inline the comparison again.
 */
function renderTitleCounter(count) {
    if (!dom.titleCharCounter) return;
    dom.titleCharCounter.textContent = `${count}/${NOTE_TITLE_MAX_LENGTH}`;
    const counterState = titleCounterState(
        count,
        NOTE_TITLE_MAX_LENGTH,
        TITLE_COUNTER_WARNING_RATIO
    );
    dom.titleCharCounter.classList.toggle('warning', counterState === 'warning');
    dom.titleCharCounter.classList.toggle('error', counterState === 'error');
}

function applyNoteToEditor(note) {
    if (!note) return;
    // Fresh note content → the previous find no longer applies. Close the
    // bar and drop the highlights so a stale query can never mislead.
    setNoteSearchVisible(false);
    setEditorContent(note.content || '');
    if (dom.noteTitleInput) {
        dom.noteTitleInput.value = note.title || '';
        // A note exists again — the empty-state hint must not linger.
        dom.noteTitleInput.placeholder = DEFAULT_NOTE_TITLE_PLACEHOLDER;
    }

    // Initialize the counter with the same rule typing uses
    if (dom.noteTitleInput) {
        renderTitleCounter(dom.noteTitleInput.value.length);
    }

    updateMetadataDisplay(note);

    // The bottom-bar tag mini-display follows the note loaded here (startup,
    // list switch, create, delete, restore, trash preview return).
    tagsController.updateFilterIndicator();

    state.richEditor?.focus('start');

    // New note loaded → re-fit the title for the current mode.
    scheduleTitleFit();
}

async function deleteNote(noteId, event) {
    if (event) event.stopPropagation();
    const note = getNoteById(noteId);
    if (!note || isNoteDeleted(note)) return;
    if (getActiveNotes().length <= 1) {
        showNotification('Cannot delete the only note — create another note first.', 'info');
        return;
    }

    // Ensure all queued writes are flushed before moving files to trash.
    // This avoids save-vs-delete races that can re-create a just-deleted file.
    // If the flush fails, abort the delete: discarding the pending edits now
    // would lose them with no warning.
    if (!(await flushPendingSave())) {
        notifyFlushFailure();
        return;
    }

    // Drop leftover pending for this note so a later queue tick cannot recreate it.
    saveController.discardPendingIf(noteId);

    // Move file to trash via main process
    let result;
    try {
        result = await callApi('deleteNote', noteId);
    } catch (error) {
        reportActionFailure('Could not move that note to Trash.', error);
        return;
    }
    if (!result?.success) {
        reportActionFailure('Could not move that note to Trash.', result?.error);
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

    // A debounced save may be pending. Write it first so the pin cannot race
    // another write of the same note (both go through the same save path).
    if (!(await flushPendingSave())) {
        notifyFlushFailure();
        return;
    }

    // Optimistic flip for an instant star; on save failure the values below
    // are reverted so the list never shows a pin state that is not on disk.
    const previousPinned = note.pinned;
    const previousUpdatedAt = note.updatedAt;
    note.pinned = !note.pinned;
    note.updatedAt = new Date().toISOString();
    if (note.id === state.currentNoteId) {
        updateMetadataDisplay(note);
    }
    renderNotesList();
    try {
        const result = await saveNoteById(note.id);
        if (!result?.success) {
            throw new Error(result?.error || 'Pin save was not successful');
        }
    } catch (error) {
        // Put the star (and timestamp) back — the save did not happen.
        note.pinned = previousPinned;
        note.updatedAt = previousUpdatedAt;
        if (note.id === state.currentNoteId) {
            updateMetadataDisplay(note);
        }
        renderNotesList();
        reportActionFailure('Could not save pin change.', error);
    }
}

async function restoreNote(noteId, event) {
    if (event) event.stopPropagation();
    const note = getNoteById(noteId);
    if (!note || !isNoteDeleted(note)) return;
    
    // Restore file from trash via main process
    let result;
    try {
        result = await callApi('restoreNote', noteId);
    } catch (error) {
        reportActionFailure('Could not restore that note.', error);
        return;
    }
    if (!result?.success) {
        reportActionFailure('Could not restore that note.', result?.error);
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
    let result;
    try {
        result = await callApi('permanentDelete', noteId);
    } catch (error) {
        reportActionFailure('Could not permanently delete that note.', error);
        return;
    }
    if (!result?.success) {
        reportActionFailure('Could not permanently delete that note.', result?.error);
        return;
    }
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

/**
 * Empty the whole Trash: confirm, flush queued writes, then one IPC call.
 * Sibling of permanentlyDeleteNote — same confirm pattern, same failure
 * toast policy, same preview-exit handling (all deleted notes are gone, so
 * any open trash preview must hand the editor back to the active note).
 */
async function emptyTrash() {
    // "Already empty" is decided from the actual Trash folder, never from
    // in-memory state that may not have loaded; an unreadable Trash is an
    // error to surface, not an empty Trash to claim.
    let trashNotes;
    try {
        trashNotes = await callApi('loadTrash');
    } catch (error) {
        reportActionFailure('Could not check the Trash.', error);
        return;
    }
    if (!Array.isArray(trashNotes) || trashNotes.length === 0) {
        showNotification('Trash is already empty.', 'info');
        return;
    }

    if (!confirm('Permanently delete all notes in Trash? This cannot be undone.')) return;

    // Same race thinking as deleteNote: let queued writes finish before any
    // file deletion, so a pending edit is never silently wiped with the Trash.
    await flushPendingSave();

    let result;
    try {
        result = await callApi('emptyTrash');
    } catch (error) {
        reportActionFailure('Could not empty the Trash.', error);
        return;
    }
    if (!result?.success) {
        reportActionFailure('Could not empty the Trash.', result?.error);
        // Some files may be gone: keep only the entries still on disk so the
        // panel cannot show ghost rows, and leave a preview of a deleted file.
        const survivors = new Set(result?.failed || []);
        state.notes = state.notes.filter(note => !isNoteDeleted(note) || survivors.has(note.filename));
        if (state.isTrashPreviewing
            && !state.notes.some(note => note.id === state.trashPreviewNoteId)) {
            restoreEditorAfterTrashPreview();
        }
        renderNotesList();
        void renderTrashList();
        return;
    }

    // Every deleted note is gone — including one being trash-previewed.
    const wasPreviewingDeleted = state.isTrashPreviewing;
    state.notes = state.notes.filter(note => !isNoteDeleted(note));
    if (wasPreviewingDeleted) {
        restoreEditorAfterTrashPreview();
    }
    renderNotesList();
    void renderTrashList();
    showNotification(result.count > 0 ? 'Trash emptied.' : 'Trash is already empty.', 'info');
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

    // Disabled styling is CSS (.bottom-bar-btn:disabled) — never inline
    // opacity/pointer-events. The live hint rides the shared tooltip
    // (data-tooltip), matching the titlebar buttons.
    dom.prevNoteBtn.disabled = isFirst;
    dom.prevNoteBtn.dataset.tooltip = prevNote ? `Previous: ${prevNote.title || 'Untitled'}` : 'No previous note';

    dom.nextNoteBtn.disabled = isLast;
    dom.nextNoteBtn.dataset.tooltip = nextNote ? `Next: ${nextNote.title || 'Untitled'}` : 'No next note';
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
    
    // Empty placeholder content (just created / fully cleared) is decided by
    // the ONE shared helper — the same one the Tiptap adapter uses. Never
    // grow a second list of empty forms here.
    nextContent = normalizeEmptyHtml(nextContent);
    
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

    // Keep the find bar's "N of M" honest while the user types (highlights
    // recompute inside the editor bundle; only the label lives here).
    refreshNoteSearchCount();

    // Debounced save — serialized via saveController to prevent concurrent writes
    scheduleDebouncedSave();

    // Auto-scroll to cursor when typing. Task-checkbox toggles arrive with
    // skipScroll=true (set by the editor bundle's change guard): they save
    // like any edit but must never scroll the view away from the user.
    if (!event || event.skipScroll !== true) {
        scrollToCursor();
    }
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

/** Immediate save (Ctrl+S): retry any claimed note first, then flush the current one. */
async function saveNow() {
    if (state.isTrashPreviewing) return false;

    // A failed save of another note is still claimed by the queue. Ctrl+S must
    // not overwrite that claim with the current note — retry the claimed note
    // first, and only then save the note on screen.
    if (state.pendingSaveNoteId && state.pendingSaveNoteId !== state.currentNoteId) {
        if (!(await flushPendingSave())) {
            showNotification('Could not save this note.', 'error');
            return false;
        }
    }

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

async function handleTitleInput() {
    if (state.isTrashPreviewing) return;
    const current = getCurrentNote();
    if (!current || !dom.noteTitleInput) return;

    // Strip invalid filename characters in real time via the shared
    // sanitizer. strippedCount replaces the old `.test()` probe entirely —
    // a /g regex is stateful with .test() and must never be used there.
    const { nextTitle, strippedCount } = sanitizeNoteTitle(dom.noteTitleInput.value);

    if (strippedCount > 0) {
        dom.noteTitleInput.classList.add('has-invalid-char');
        setTimeout(() => {
            dom.noteTitleInput.classList.remove('has-invalid-char');
        }, CONSTANTS.TIMING.INVALID_TITLE_FLASH_MS);
    }

    if (strippedCount > 0 && dom.noteTitleInput.value !== nextTitle) {
        const cursorPos = dom.noteTitleInput.selectionStart;
        dom.noteTitleInput.value = nextTitle;
        const newCursorPos = Math.max(0, cursorPos - strippedCount);
        dom.noteTitleInput.setSelectionRange(newCursorPos, newCursorPos);
    }

    renderTitleCounter(nextTitle.length);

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
        // The note saved, but an old renamed copy could not be deleted; it is
        // quarantined into Note recovery on the next load instead of piling up.
        if (result.staleFile) {
            console.warn(`Old note copy could not be deleted: ${result.staleFile}`);
            showNotification(
                'Note saved. An old copy could not be deleted and will be moved to Note recovery on the next launch.',
                'warning'
            );
        }
        return result;
    } catch (error) {
        console.error('Failed to save note:', error);
        showSaveError();
        throw error;
    }
}

/**
 * Persist one specific note by id — the save queue's write step. Never
 * resolves "the current note": a failed save of note A must retry A even
 * after the user switched notes or created a new one.
 */
async function saveNoteById(noteId) {
    const note = getNoteById(noteId);
    if (!note || isNoteDeleted(note)) return null;

    const result = await saveNoteToFile(note);

    // If the repo chose a unique filename (collision), keep the title in sync —
    // but only touch the on-screen title/counter when this is the current note.
    if (result?.filename) {
        const filenameWithoutExt = result.filename.replace(/\.html$/i, '');
        if (filenameWithoutExt !== note.title) {
            note.title = filenameWithoutExt;
            if (state.currentNoteId === note.id && dom.noteTitleInput) {
                dom.noteTitleInput.value = filenameWithoutExt;
                renderTitleCounter(filenameWithoutExt.length);
            }
        }
    }

    return result;
}

async function saveCurrentNote() {
    const note = getCurrentNote();
    if (!note) return null;
    return saveNoteById(note.id);
}

function showSaveError() {
    // Save failure reuses the title wrapper's danger chrome via a class —
    // the same edge colour invalid characters use (var(--danger)). Never
    // set an inline colour here.
    const titleWrapper = dom.noteTitleInput?.closest('.note-title-wrapper');
    if (titleWrapper) {
        titleWrapper.classList.add('save-error');
        setTimeout(() => {
            titleWrapper.classList.remove('save-error');
        }, CONSTANTS.TIMING.SAVE_ERROR_CLEAR_MS);
    }
}

// ========================================
// FORMAT SHORTCUT HELPERS
// ========================================
function wrapSelection(command, value = null) {
    // Read-only trash preview: formatting commands must not mutate the note.
    if (state.isTrashPreviewing) return;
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
        rows: CONSTANTS.TABLE_DEFAULT_ROWS,
        cols: CONSTANTS.TABLE_DEFAULT_COLS,
        withHeaderRow: true,
    });
    if (!completed) {
        showNotification('Could not insert a table here. Click in the note first.', 'warning');
    }
}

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

// ========================================
// START
// ========================================
document.addEventListener('DOMContentLoaded', () => {
    void init();
});
})();
