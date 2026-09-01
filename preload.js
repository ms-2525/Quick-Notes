const { contextBridge, ipcRenderer } = require('electron');
const { IPC_CHANNELS } = require('./src/ipc-channels.js');

// Expose protected methods to the renderer process (the UI)
contextBridge.exposeInMainWorld('electronAPI', {
    // Notes storage (HTML files)
    loadNotes: () => ipcRenderer.invoke(IPC_CHANNELS.LOAD_NOTES),
    saveNote: (note) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_NOTE, note),
    deleteNote: (noteId) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_NOTE, noteId),
    restoreNote: (noteId) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_NOTE, noteId),
    loadTrash: () => ipcRenderer.invoke(IPC_CHANNELS.LOAD_TRASH),
    permanentDelete: (noteId) => ipcRenderer.invoke(IPC_CHANNELS.PERMANENT_DELETE, noteId),
    emptyTrash: () => ipcRenderer.invoke(IPC_CHANNELS.EMPTY_TRASH),
    
    // Corrupted notes recovery
    loadCorrupted: () => ipcRenderer.invoke(IPC_CHANNELS.LOAD_CORRUPTED),
    restoreCorrupted: (filename) => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_CORRUPTED, filename),

    
    // Backup
    checkBackupExists: (backupDir) => ipcRenderer.invoke(IPC_CHANNELS.CHECK_BACKUP_EXISTS, backupDir),
    createBackup: (dateStr) => ipcRenderer.invoke(IPC_CHANNELS.CREATE_BACKUP, dateStr),
    cleanupOldBackups: (keepDays) => ipcRenderer.invoke(IPC_CHANNELS.CLEANUP_OLD_BACKUPS, keepDays),
    getBackupStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_BACKUP_STATUS),
    cleanupImages: () => ipcRenderer.invoke(IPC_CHANNELS.CLEANUP_IMAGES),

    // Window controls (custom titlebar)
    minimizeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    closeWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    toggleMaximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE),

    // Sidebar/dock mode
    toggleSidebarMode: () => ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_SIDEBAR_MODE),
    getSidebarMode: () => ipcRenderer.invoke(IPC_CHANNELS.GET_SIDEBAR_MODE),

    // Peek mode (collapse to the title bar when the window loses focus)
    notifyPeekHoverStart: () => ipcRenderer.send(IPC_CHANNELS.PEEK_HOVER_START),
    notifyPeekHoverEnd: () => ipcRenderer.send(IPC_CHANNELS.PEEK_HOVER_END),

    // Settings
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.GET_SETTINGS),
    updateSettings: (settings) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SETTINGS, settings),
    getDataPath: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DATA_PATH),
    openDataFolder: () => ipcRenderer.invoke(IPC_CHANNELS.OPEN_DATA_FOLDER),

    // Images
    saveImage: (buffer) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_IMAGE, buffer),
    openImageExternal: (src) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_IMAGE_EXTERNAL, src),
    
    // Window resize
    resizeWindow: (dims) => ipcRenderer.invoke(IPC_CHANNELS.RESIZE_WINDOW, dims),

    // External
    openExternal: (url) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_EXTERNAL, url),
    openNoteFile: (noteId) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_NOTE_FILE, noteId),

    // Event listeners
    onWindowStateChanged: (callback) => {
        ipcRenderer.on(IPC_CHANNELS.WINDOW_STATE_CHANGED, (_event, data) => callback(data));
    },
    onPeekStateChanged: (callback) => {
        ipcRenderer.on(IPC_CHANNELS.PEEK_STATE_CHANGED, (_event, data) => callback(data));
    },

    // Safe-close handshake (on, not once — close can be cancelled if save fails)
    onPrepareForClose: (callback) => {
        ipcRenderer.on(IPC_CHANNELS.PREPARE_FOR_CLOSE, () => callback());
    },
    confirmCloseReady: () => {
        ipcRenderer.send(IPC_CHANNELS.CLOSE_READY);
    },
    cancelClose: () => {
        ipcRenderer.send(IPC_CHANNELS.CLOSE_CANCELLED);
    },

    // Sync so main's context-menu handler sees the flag before it runs.
    suppressNativeContextMenu: () => {
        ipcRenderer.sendSync(IPC_CHANNELS.SUPPRESS_NATIVE_CONTEXT_MENU);
    }
});
