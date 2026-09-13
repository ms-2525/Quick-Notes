/* ========================================
   Quick Notes App - Shared Constants
   Single source of truth for app-wide values
   ======================================== */

const CONSTANTS = {
    // Dock dimensions
    DEFAULT_DOCK_WIDTH: 320,
    MIN_DOCK_WIDTH_PX: 200,
    MIN_DOCK_WIDTH_DIP: 100,
    MIN_DOCK_HEIGHT: 100,
    MAX_DOCK_WIDTH: 900,

    // Floating window dimensions
    FLOATING_WIDTH: 360,
    FLOATING_HEIGHT: 500,
    MIN_FLOATING_WIDTH: 200,
    MIN_FLOATING_HEIGHT: 320,
    WINDOW_VISIBILITY_MARGIN: 30,

    // Peek mode: collapsed window is a title-bar-height strip
    PEEK_COLLAPSED_HEIGHT: 44,
    // Peek "App icon" collapsed style: the collapsed window is a small square
    PEEK_ICON_SIZE: 44,

    // Window pinning: the Windows topmost "level" used for always-on-top.
    // 'screen-saver' claims the strongest seat in Windows' top layer — above
    // the taskbar and shell pop-ups. The default 'floating' level shares the
    // taskbar's seat, so a pinned window gets covered when the taskbar is
    // clicked and cannot reclaim the seat on its own (verified on Windows).
    ALWAYS_ON_TOP_LEVEL: 'screen-saver',

    // Limits
    MAX_NOTE_TITLE_LENGTH: 120,
    TITLE_COUNTER_WARNING_RATIO: 0.8,
    /**
     * Windows forbids these characters in file names. Stored as a RegExp
     * source string so the main-process filename builder (note-format.js)
     * and the renderer title sanitizer (renderer/note-text.js) each build
     * their own /g matcher from the one source — never a second character
     * class literal, and no shared stateful /g RegExp instance.
     */
    INVALID_FILENAME_CHAR_CLASS: '[\\\\/:*?"<>|]',
    MAX_TAGS_PER_NOTE: 3,
    MAX_IMAGE_BYTES: 10 * 1024 * 1024,
    TABLE_CELL_MIN_WIDTH: 60,
    TABLE_DEFAULT_ROWS: 3,
    TABLE_DEFAULT_COLS: 3,

    // Retention
    TRASH_RETENTION_DAYS: 35,
    BACKUP_RETENTION_DAYS: 10,

    // Timing (milliseconds)
    TIMING: {
        SAVE_DEBOUNCE_MS: 1500,
        SEARCH_DEBOUNCE_MS: 150,
        WINDOW_POSITION_SAVE_MS: 500,
        DISPLAY_METRICS_DEBOUNCE_MS: 150,
        /**
         * Grace period after a display is removed before rescuing a floating
         * window stranded off-screen (main.js display-removed handler). Gives
         * Windows time to finish its own relocation first — if it moved the
         * window back on screen, the rescue is a no-op.
         */
        DISPLAY_REMOVED_RECOVERY_DELAY_MS: 250,
        RELATIVE_TIME_REFRESH_MS: 10000,
        NOTIFICATION_LIFETIME_MS: 5000,
        NOTIFICATION_FADE_MS: 300,
        NOTES_SLIDE_MS: 240,
        FOCUS_MODE_TRANSITION_MS: 300,
        /** Delay before the editor receives focus after entering Focus Mode. */
        FOCUS_EDITOR_FOCUS_DELAY_MS: 100,
        /**
         * Peek collapse/expand glide (peek-service.js drives the ticks;
         * peek-layout.js owns the interpolation math; app.js defers the
         * icon-style reveal by the same value so both ends share one clock).
         * 220ms with easeOutCubic both ways — long enough to read as a
         * glide, short enough to stay snappy.
         */
        PEEK_ANIMATION_MS: 220,
        PEEK_ANIMATION_TICK_MS: 16,
        PEEK_COLLAPSE_DELAY_MS: 200,
        /**
         * Main-process OS-cursor poll for peek hover (covers drag regions).
         * This poll is the ONLY hover feed over the collapsed icon (drag
         * regions never deliver DOM events), so its interval IS the hover
         * latency: 120ms worst case read as "nothing happens" after the
         * pointer lands on the icon. 60ms doubles the wakeups — a cursor
         * point + bounds check per tick, negligible CPU.
         */
        PEEK_POINTER_POLL_MS: 60,
        /**
         * Delay after a pinned window loses focus before re-asserting the
         * topmost z-order (lets the shell finish raising the taskbar first).
         */
        ALWAYS_ON_TOP_REASSERT_DELAY_MS: 80,
        INVALID_TITLE_FLASH_MS: 300,
        SAVE_ERROR_CLEAR_MS: 2000,
        SUPPRESS_CONTEXT_MENU_MS: 1000,
        SUPPRESS_WORK_AREA_SETTLE_MS: 2000,
        SUPPRESS_WORK_AREA_COOLDOWN_MS: 1000,
        POWERSHELL_TIMEOUT_MS: 10000,
        RESET_SNAP_WINDOW_MS: 10000,
        /** If prepare-for-close never gets close-ready, force exit after this. */
        FORCE_CLOSE_MS: 8000,
        /** Hover delay before a control's shared tooltip appears (ms). */
        TOOLTIP_SHOW_DELAY_MS: 800,
    },

    // Dock split layout (renderer)
    DOCK_SPLIT: {
        DEFAULT_RATIO: 58,
        MIN_RATIO: 25,
        MAX_RATIO: 75,
        MIN_EDITOR_PX: 90,
        MIN_NOTES_PX: 110,
        DRAG_HANDLE_PX: 8,
    },

    // Default settings
    DEFAULT_SETTINGS: {
        transparency: 8,
        dockWidth: 320,
        dockSide: 'right',
        floatingAlwaysOnTop: true,
        fontSize: 14,
        defaultFontSize: 14,
        fontColor: '#e8e8f0',
        defaultWindowWidth: 360,
        defaultWindowHeight: 500,
        typewriterMode: false,
        peekMode: false,
        peekStyle: 'strip',
        hideDockedFromScreenShare: true
    }
};

CONSTANTS.TRASH_RETENTION_MS = CONSTANTS.TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

const SETTINGS_LIMITS = {
    transparency: { min: 0, max: 100 },
    dockWidth: { min: CONSTANTS.MIN_DOCK_WIDTH_PX, max: CONSTANTS.MAX_DOCK_WIDTH },
    fontSize: { min: 10, max: 32 },
    defaultFontSize: { min: 10, max: 32 },
    defaultWindowWidth: { min: CONSTANTS.MIN_FLOATING_WIDTH, max: 2000 },
    defaultWindowHeight: { min: CONSTANTS.MIN_FLOATING_HEIGHT, max: 2000 }
};

/**
 * Clamp a number between min and max values
 * @param {any} value - The value to clamp
 * @param {number} min - Minimum allowed value
 * @param {number} max - Maximum allowed value
 * @param {number} fallback - Value to use if input is not a valid number
 * @returns {number} - The clamped value
 */
function clampNumber(value, min, max, fallback) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function normalizeSettings(rawSettings) {
    const raw = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
    const defaults = CONSTANTS.DEFAULT_SETTINGS;

    return {
        ...raw,
        transparency: clampNumber(
            raw.transparency,
            SETTINGS_LIMITS.transparency.min,
            SETTINGS_LIMITS.transparency.max,
            defaults.transparency
        ),
        dockWidth: clampNumber(
            raw.dockWidth,
            SETTINGS_LIMITS.dockWidth.min,
            SETTINGS_LIMITS.dockWidth.max,
            defaults.dockWidth
        ),
        dockSide: raw.dockSide === 'left' ? 'left' : 'right',
        floatingAlwaysOnTop: raw.floatingAlwaysOnTop !== false,
        fontSize: clampNumber(
            raw.fontSize,
            SETTINGS_LIMITS.fontSize.min,
            SETTINGS_LIMITS.fontSize.max,
            defaults.fontSize
        ),
        defaultFontSize: clampNumber(
            raw.defaultFontSize,
            SETTINGS_LIMITS.defaultFontSize.min,
            SETTINGS_LIMITS.defaultFontSize.max,
            defaults.defaultFontSize
        ),
        fontColor: typeof raw.fontColor === 'string' && raw.fontColor
            ? raw.fontColor
            : defaults.fontColor,
        defaultWindowWidth: clampNumber(
            raw.defaultWindowWidth,
            SETTINGS_LIMITS.defaultWindowWidth.min,
            SETTINGS_LIMITS.defaultWindowWidth.max,
            defaults.defaultWindowWidth
        ),
        defaultWindowHeight: clampNumber(
            raw.defaultWindowHeight,
            SETTINGS_LIMITS.defaultWindowHeight.min,
            SETTINGS_LIMITS.defaultWindowHeight.max,
            defaults.defaultWindowHeight
        ),
        typewriterMode: raw.typewriterMode === true,
        peekMode: raw.peekMode === true,
        peekStyle: raw.peekStyle === 'icon' ? 'icon' : 'strip',
        hideDockedFromScreenShare: raw.hideDockedFromScreenShare !== false
    };
}

// Export for both module and script tag usage
if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CONSTANTS, SETTINGS_LIMITS, clampNumber, normalizeSettings };
} else {
    window.AppConstants = { CONSTANTS, SETTINGS_LIMITS, clampNumber, normalizeSettings };
}
