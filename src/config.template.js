/**
 * Central configuration template for Quick Notes.
 *
 * Copy values into src/constants.js (or import from here once wired up).
 * This app is local-first — no API keys or database URLs are required.
 *
 * Do NOT commit real secrets here. Quick Notes has no cloud backend.
 */

/** @type {const} */
const APP_CONFIG = {
    app: {
        name: 'Quick Notes',
        version: '4.0.0',
        appId: 'com.quicknotes.app',
    },

    paths: {
        notesSubdir: 'notes',
        trashSubdir: 'Trash',
        corruptedSubdir: 'Corrupted',
        imagesSubdir: 'images',
        backupSubdir: '.backup',
        settingsFile: 'settings.json',
        appBarScript: 'src/scripts/appbar.ps1',
        icon: 'assets/sticky-notes.ico',
    },

    fonts: {
        // Self-hosted under src/fonts + src/styles/fonts.css (no network at runtime)
        family: 'IBM Plex Sans',
        weights: [400, 500, 600, 700],
        stylesheet: 'styles/fonts.css',
    },

    retention: {
        trashDays: 35,
        backupDays: 10,
        maxTagsPerNote: 3,
        maxTitleLength: 120,
    },

    limits: {
        maxImageBytes: 10 * 1024 * 1024,
        tableCellMinWidth: 60,
        tableDefaultRows: 3,
        tableDefaultCols: 3,
    },

    timing: {
        saveDebounceMs: 1500,
        searchDebounceMs: 150,
        windowPositionSaveMs: 500,
        displayMetricsDebounceMs: 150,
        relativeTimeRefreshMs: 10000,
        notificationLifetimeMs: 5000,
        notesSlideMs: 240,
        focusModeTransitionMs: 300,
        focusEditorFocusDelayMs: 100,
        peekCollapseDelayMs: 200,
        // Peek collapse/expand window glide (peek-service.js tween)
        peekAnimationMs: 220,
        peekAnimationTickMs: 16,
        alwaysOnTopReassertDelayMs: 80,
        suppressContextMenuMs: 1000,
        suppressWorkAreaMs: 2000,
        powershellTimeoutMs: 10000,
        forceCloseMs: 8000,
    },

    layout: {
        windowVisibilityMargin: 30,
        peekCollapsedHeight: 44,
        peekIconSize: 44,
        // Windows topmost level for the pinned window: 'screen-saver' sits
        // above the taskbar (the default 'floating' level shares the
        // taskbar's seat and gets covered when the taskbar is clicked).
        alwaysOnTopLevel: 'screen-saver',
        minDockHeight: 100,
        dockSplitMinEditorPx: 90,
        dockSplitMinNotesPx: 110,
        dockSplitDragHandlePx: 8,
        dockSplitDefaultRatio: 58,
        dockSplitMinRatio: 25,
        dockSplitMaxRatio: 75,
    },
};

module.exports = { APP_CONFIG };