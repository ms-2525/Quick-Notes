const IPC_CHANNELS = Object.freeze({
    LOAD_NOTES: 'load-notes',
    SAVE_NOTE: 'save-note',
    DELETE_NOTE: 'delete-note',
    RESTORE_NOTE: 'restore-note',
    LOAD_TRASH: 'load-trash',
    PERMANENT_DELETE: 'permanent-delete',
    EMPTY_TRASH: 'empty-trash',
    LOAD_CORRUPTED: 'load-corrupted',
    RESTORE_CORRUPTED: 'restore-corrupted',
    CHECK_BACKUP_EXISTS: 'check-backup-exists',
    CREATE_BACKUP: 'create-backup',
    CLEANUP_OLD_BACKUPS: 'cleanup-old-backups',
    GET_BACKUP_STATUS: 'get-backup-status',
    CLEANUP_IMAGES: 'cleanup-images',
    SAVE_IMAGE: 'save-image',
    OPEN_IMAGE_EXTERNAL: 'open-image-external',
    WINDOW_MINIMIZE: 'window-minimize',
    WINDOW_CLOSE: 'window-close',
    WINDOW_TOGGLE_MAXIMIZE: 'window-toggle-maximize',
    WINDOW_STATE_CHANGED: 'window-state-changed',
    /** Renderer → main: pointer entered the app window (peek may expand). */
    PEEK_HOVER_START: 'peek-hover-start',
    /** Renderer → main: pointer left the app window (peek may collapse). */
    PEEK_HOVER_END: 'peek-hover-end',
    /** Main → renderer: { collapsed } so the renderer can restyle the strip. */
    PEEK_STATE_CHANGED: 'peek-state-changed',
    TOGGLE_SIDEBAR_MODE: 'toggle-sidebar-mode',
    GET_SIDEBAR_MODE: 'get-sidebar-mode',
    GET_SETTINGS: 'get-settings',
    UPDATE_SETTINGS: 'update-settings',
    GET_DATA_PATH: 'get-data-path',
    OPEN_DATA_FOLDER: 'open-data-folder',
    RESIZE_WINDOW: 'resize-window',
    OPEN_EXTERNAL: 'open-external',
    OPEN_NOTE_FILE: 'open-note-file',
    PREPARE_FOR_CLOSE: 'prepare-for-close',
    CLOSE_READY: 'close-ready',
    /** Renderer → main: flush failed or close aborted; clear force-close wait. */
    CLOSE_CANCELLED: 'close-cancelled',
    /** Renderer → main: skip the next Electron native context menu (e.g. table cell menu). */
    SUPPRESS_NATIVE_CONTEXT_MENU: 'suppress-native-context-menu'
});

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { IPC_CHANNELS };
} else {
    window.QuickNotesIpc = { IPC_CHANNELS };
}
