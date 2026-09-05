const { app, BrowserWindow, ipcMain, screen, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { promisify } = require('util');
const { CONSTANTS, normalizeSettings } = require('./src/constants.js');
const { IPC_CHANNELS } = require('./src/ipc-channels.js');
const { fileExists } = require('./src/main/file-utils.js');
const { createNoteRepository } = require('./src/main/note-repository.js');
const { createBackupService } = require('./src/main/backup-service.js');
const { createImageService } = require('./src/main/image-service.js');
const { createSettingsStore } = require('./src/main/settings-store.js');
const { createSerialQueue } = require('./src/main/serial-queue.js');
const { registerIpcHandlers } = require('./src/main/register-ipc.js');
const {
    computeResizeBounds,
    resolveInitialWindowBounds,
    resolveStrandedWindowBounds
} = require('./src/main/window-bounds.js');
const { isAllowedExternalUrl } = require('./src/main/url-policy.js');
const { isAllowedAppNavigation } = require('./src/main/navigation-policy.js');
const {
    createDockService,
    resolveAppBarScriptPath
} = require('./src/main/dock-service.js');
const { createSafeCloseController } = require('./src/main/safe-close.js');
const { createPeekService } = require('./src/main/peek-service.js');
const { createAlwaysOnTopService } = require('./src/main/always-on-top-service.js');

// Promisified fs functions
const readdir = promisify(fs.readdir);
const mkdir = promisify(fs.mkdir);
const stat = promisify(fs.stat);
const rename = promisify(fs.rename);


// ========================================
// GLOBAL STATE
// ========================================
let mainWindow = null;
let displayMetricsTimer = null;
let displayRemovedTimer = null;
/** When set, the next webContents context-menu is skipped (custom renderer menu owns it). */
let suppressNativeContextMenuUntil = 0;

const enqueueDockOperation = createSerialQueue();
const enqueueNoteFileOp = createSerialQueue();
const enqueueSettingsUpdate = createSerialQueue();

// ========================================
// PATHS
// ========================================
// E2E test isolation: when QUICK_NOTES_USER_DATA is set, all notes, settings
// and images are stored in that folder instead of the OS default. The automated
// test suite sets this to a unique temp folder per test, so tests never touch
// real user data and get their own single-instance lock.
const testUserDataOverride = process.env.QUICK_NOTES_USER_DATA;
if (testUserDataOverride) {
    app.setPath('userData', path.resolve(testUserDataOverride));
}

const USER_DATA_PATH = app.getPath('userData');
const NOTES_DIR = path.join(USER_DATA_PATH, 'notes');
const TRASH_DIR = path.join(NOTES_DIR, 'Trash');
const CORRUPTED_DIR = path.join(NOTES_DIR, 'Corrupted');
const SETTINGS_FILE = path.join(USER_DATA_PATH, 'settings.json');
const IMAGES_DIR = path.join(NOTES_DIR, 'images');
const noteRepository = createNoteRepository({
    notesDir: NOTES_DIR,
    trashDir: TRASH_DIR,
    corruptedDir: CORRUPTED_DIR,
    enqueue: enqueueNoteFileOp
});
const backupService = createBackupService(NOTES_DIR);
const imageService = createImageService({
    imagesDir: IMAGES_DIR,
    contentDirs: [NOTES_DIR, TRASH_DIR],
    openPath: filePath => shell.openPath(filePath),
    maxImageBytes: CONSTANTS.MAX_IMAGE_BYTES
});
const settingsStore = createSettingsStore(
    SETTINGS_FILE,
    normalizeSettings,
    CONSTANTS.DEFAULT_SETTINGS
);

const dockService = createDockService({
    getMainWindow: () => mainWindow,
    getSettings: () => currentSettings,
    getConstants: () => CONSTANTS,
    screenApi: screen,
    dialogApi: dialog,
    scriptPath: resolveAppBarScriptPath(__dirname),
    onCaptureProtection: () => applyCaptureProtection()
});
const dockState = dockService.getDockState();

// Peek mode state machine: collapses the floating window to the title bar on
// blur, expands on hover, and never fights the docked AppBar geometry.
const peekService = createPeekService({
    getWindow: () => mainWindow,
    getSettings: () => currentSettings,
    isDocked: () => dockState.isDocked,
    getConstants: () => CONSTANTS,
    screenApi: screen,
    onStateChange: (collapsed) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(IPC_CHANNELS.PEEK_STATE_CHANGED, { collapsed });
        }
    }
});

// Always-on-top: pins the floating window with the strongest Windows topmost
// level and re-claims the top seat on blur/focus/restore, so a taskbar click
// (or a Start-menu flyout) cannot leave the pinned note buried underneath.
const alwaysOnTopService = createAlwaysOnTopService({
    getWindow: () => mainWindow,
    getSettings: () => currentSettings,
    isDocked: () => dockState.isDocked,
    getConstants: () => CONSTANTS
});

// OS-cursor polling feeds peek hover detection. DOM mouse events never fire
// over Electron drag regions (the titlebar's draggable middle), so the main
// process polls the real cursor and lets the peek service react. Runs only
// while peek mode is enabled.
let peekPointerPollTimer = null;

function stopPeekPointerPolling() {
    if (peekPointerPollTimer) {
        clearInterval(peekPointerPollTimer);
        peekPointerPollTimer = null;
    }
}

function syncPeekPointerPolling() {
    if (currentSettings.peekMode === true) {
        if (!peekPointerPollTimer) {
            peekPointerPollTimer = setInterval(
                () => peekService.pollPointer(),
                CONSTANTS.TIMING.PEEK_POINTER_POLL_MS || 60
            );
        }
    } else {
        stopPeekPointerPolling();
    }
}

// Ensure directories exist. Throws on failure so startup can abort visibly.
async function ensureDirectories() {
    await mkdir(USER_DATA_PATH, { recursive: true });
    await mkdir(NOTES_DIR, { recursive: true });
    await mkdir(TRASH_DIR, { recursive: true });
    await mkdir(CORRUPTED_DIR, { recursive: true });
    await mkdir(IMAGES_DIR, { recursive: true });
}

function showFatalStartupError(title, detail) {
    try {
        dialog.showErrorBox(
            title,
            `${detail}\n\nData location:\n${USER_DATA_PATH}\n\nFix disk permissions or free space, then restart Quick Notes.`
        );
    } catch (error) {
        console.error('Failed to show startup error dialog:', error);
    }
}

/** Persist settings; returns false when the write fails (caller must surface that). */
function persistSettings(settings) {
    const saved = settingsStore.save(settings);
    if (!saved) {
        console.error('Failed to persist settings to disk');
    }
    return saved;
}

// Migrate images from old location to new location (inside notes folder)
async function migrateImagesFolder() {
    try {
        const oldImagesDir = path.join(USER_DATA_PATH, 'images');
        
        // Check if old images folder exists
        const oldExists = await fileExists(oldImagesDir);
        const newExists = await fileExists(IMAGES_DIR);
        
        if (!oldExists) return; // Nothing to migrate
        if (newExists) {
            // New folder exists, check if it has files
            const newFiles = await readdir(IMAGES_DIR);
            if (newFiles.length > 0) {
                // Both exist and new has files - don't migrate to avoid conflicts
                return;
            }
        }
        
        console.log('Migrating images from old location to notes/images...');
        const files = await readdir(oldImagesDir);
        let movedCount = 0;
        
        for (const filename of files) {
            const oldPath = path.join(oldImagesDir, filename);
            const newPath = path.join(IMAGES_DIR, filename);
            
            try {
                const stats = await stat(oldPath);
                if (stats.isDirectory()) continue;
                
                await rename(oldPath, newPath);
                movedCount++;
            } catch (error) {
                console.error('Failed to migrate image:', filename, error);
            }
        }
        
        console.log(`Migrated ${movedCount} images to notes/images folder`);
        
// Try to remove old empty folder
        try {
            await fs.promises.rm(oldImagesDir, { recursive: true, force: true });
        } catch {
            // Folder not empty or other error - ignore
        }
    } catch (error) {
        console.error('Failed to migrate images folder:', error);
    }
}

// ========================================
// FILE OPERATIONS
// ========================================
// ========================================
// LOAD SETTINGS
// ========================================
let currentSettings = settingsStore.load();

// Sync dock state with loaded settings
dockService.syncDockStateDefaults(currentSettings);

function shouldProtectWindowFromCapture() {
    return Boolean(
        mainWindow &&
        dockState.isDocked &&
        currentSettings.hideDockedFromScreenShare !== false
    );
}

function applyCaptureProtection() {
    if (!mainWindow || typeof mainWindow.setContentProtection !== 'function') {
        dockState.captureProtectionEnabled = false;
        return false;
    }

    const shouldProtect = shouldProtectWindowFromCapture();

    try {
        mainWindow.setContentProtection(shouldProtect);
        dockState.captureProtectionEnabled = typeof mainWindow.isContentProtected === 'function'
            ? mainWindow.isContentProtected()
            : shouldProtect;
        return dockState.captureProtectionEnabled;
    } catch (error) {
        dockState.captureProtectionEnabled = false;
        console.error('Failed to apply screen-share capture protection:', error);
        return false;
    }
}

// ========================================
// APP LIFECYCLE
// ========================================
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });

    app.whenReady().then(async () => {
        try {
            await ensureDirectories();
        } catch (error) {
            console.error('Failed to create data directories:', error);
            showFatalStartupError(
                'Quick Notes cannot start',
                `Could not create the notes data folders.\n\n${error?.message || error}`
            );
            app.quit();
            return;
        }

        await migrateImagesFolder();
        createWindow();

        // AppBar changes alter the display work area. Ignore those self-generated
        // workArea-only events briefly so repositioning cannot feed back into itself.
        // Real monitor/taskbar changes reposition the existing AppBar without
        // registering it a second time.
        screen.on('display-metrics-changed', (_event, _display, changedMetrics = []) => {
            if (!mainWindow || !dockState.isDocked) return;

            const metrics = Array.isArray(changedMetrics) ? changedMetrics : [];
            const workAreaOnly = metrics.length > 0 && metrics.every(metric => metric === 'workArea');
            if (workAreaOnly && dockService.shouldSuppressWorkAreaEvents()) return;

            if (displayMetricsTimer) clearTimeout(displayMetricsTimer);
            displayMetricsTimer = setTimeout(() => {
                displayMetricsTimer = null;
                if (!mainWindow || !dockState.isDocked) return;

                enqueueDockOperation(async () => {
                    const success = await dockService.repositionDockedAppBar('display metrics changed');
                    if (!success) {
                        console.error('Failed to reposition AppBar after display change');
                    }
                }).catch(error => {
                    console.error('Display-change AppBar reposition failed:', error);
                });
            }, CONSTANTS.TIMING.DISPLAY_METRICS_DEBOUNCE_MS);
        });

        // Floating windows: when a monitor is disconnected, Windows normally
        // moves the window onto a remaining display itself. If that does not
        // happen, the frameless window would sit stranded off-screen until
        // relaunch (startup re-centers, but that cannot help mid-session).
        // Give floating mode the same live safety net docked mode already
        // has: pull a stranded window back onto the nearest remaining
        // display — position only, the size is never touched (the OS's
        // per-DPI rescale and the user's chosen size are respected). Docked
        // geometry stays owned by the AppBar reposition path above.
        screen.on('display-removed', () => {
            if (!mainWindow || dockState.isDocked) return;
            if (displayRemovedTimer) clearTimeout(displayRemovedTimer);
            displayRemovedTimer = setTimeout(() => {
                displayRemovedTimer = null;
                if (!mainWindow || mainWindow.isDestroyed() || dockState.isDocked) return;
                // Maximized/minimized windows belong to the OS during display
                // changes; Windows relocates those itself.
                if (mainWindow.isMinimized() || mainWindow.isMaximized()) return;

                const bounds = mainWindow.getBounds();
                // Land on the display nearest the window's old position (the
                // laptop screen when an external monitor is disconnected);
                // fall back to the primary display if the point cannot be
                // resolved.
                let fallbackWorkArea = null;
                try {
                    fallbackWorkArea = screen.getDisplayNearestPoint({
                        x: bounds.x,
                        y: bounds.y
                    })?.workArea || null;
                } catch {
                    fallbackWorkArea = null;
                }
                if (!fallbackWorkArea) {
                    fallbackWorkArea = screen.getPrimaryDisplay()?.workArea || null;
                }

                const rescued = resolveStrandedWindowBounds(
                    bounds,
                    screen.getAllDisplays(),
                    fallbackWorkArea,
                    CONSTANTS.WINDOW_VISIBILITY_MARGIN
                );
                if (rescued) {
                    console.warn(
                        '[window] Display removed: relocating stranded floating window',
                        bounds,
                        '->',
                        rescued
                    );
                    mainWindow.setBounds(rescued);
                }
            }, CONSTANTS.TIMING.DISPLAY_REMOVED_RECOVERY_DELAY_MS);
        });

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });
}

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
    if (dockService.isAppBarRegistered()) {
        void dockService.forceReleaseWindowsAppBar();
    }
});

// ========================================
// WINDOW MANAGEMENT
// ========================================
function createWindow() {
    const primaryDisplay = screen.getPrimaryDisplay();
    
    const initialBounds = resolveInitialWindowBounds(
        currentSettings,
        primaryDisplay.workArea,
        screen.getAllDisplays(),
        CONSTANTS
    );
    const windowWidth = initialBounds.width;
    const windowHeight = initialBounds.height;
    const windowX = initialBounds.x;
    const windowY = initialBounds.y;

    // Use consistent minimum sizes from constants
    const minWidth = CONSTANTS.MIN_FLOATING_WIDTH || 240;
    const minHeight = CONSTANTS.MIN_FLOATING_HEIGHT || 320;
    
    let windowOptions = {
        width: windowWidth,
        height: windowHeight,
        minWidth: minWidth,  // Use constant
        minHeight: minHeight, // Use constant
        x: windowX,
        y: windowY,
        frame: false,
        transparent: true,
        // Created hidden: the window is shown only once the renderer can
        // respond (see showWhenReady below). A visible-but-not-ready window
        // silently drops the user's first keystrokes on a cold start.
        show: false,
        resizable: true,
        alwaysOnTop: currentSettings.floatingAlwaysOnTop,
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            // The preload script imports local shared modules such as
            // src/ipc-channels.js. Electron's sandboxed preload environment
            // cannot reliably require local files, so keep the renderer
            // isolated while allowing preload to use Node's module loader.
            sandbox: false,
            devTools: false,
            spellcheck: true
        },
        icon: path.join(__dirname, 'assets/sticky-notes.ico')
    };

    mainWindow = new BrowserWindow(windowOptions);

    // Show the window when the renderer is actually usable:
    // - 'ready-to-show' fires once the page has rendered.
    // - Transparent/frameless windows can skip 'ready-to-show' on some
    //   setups, so 'did-finish-load' is the deterministic fallback. By the
    //   time it fires, every startup script has run and the editor is mounted.
    const showWhenReady = () => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
            mainWindow.show();
        }
    };
    mainWindow.once('ready-to-show', showWhenReady);
    mainWindow.webContents.once('did-finish-load', showWhenReady);

    applyCaptureProtection();

    // Deny popups and any in-window navigation away from the app entry HTML.
    const appEntryHtml = path.join(__dirname, 'src', 'index.html');
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event, url) => {
        if (!isAllowedAppNavigation(url, appEntryHtml)) {
            event.preventDefault();
        }
    });

    // Spell check / edit context menu. Skipped when the renderer shows a custom menu
    // (e.g. table row/column actions) via suppressNativeContextMenu.
    mainWindow.webContents.on('context-menu', (_event, params) => {
        if (Date.now() <= suppressNativeContextMenuUntil) {
            suppressNativeContextMenuUntil = 0;
            return;
        }

        const { Menu, MenuItem } = require('electron');
        const menu = new Menu();

        // Add spelling suggestions
        if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
            params.dictionarySuggestions.forEach((suggestion) => {
                menu.append(new MenuItem({
                    label: suggestion,
                    click: () => {
                        mainWindow.webContents.replaceMisspelling(suggestion);
                    }
                }));
            });
            menu.append(new MenuItem({ type: 'separator' }));
        }

        // Add to dictionary option
        if (params.misspelledWord) {
            menu.append(new MenuItem({
                label: `Add "${params.misspelledWord}" to dictionary`,
                click: () => {
                    mainWindow.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord);
                }
            }));
            menu.append(new MenuItem({ type: 'separator' }));
        }

        // Standard edit menu items
        menu.append(new MenuItem({ role: 'cut' }));
        menu.append(new MenuItem({ role: 'copy' }));
        menu.append(new MenuItem({ role: 'paste' }));
        menu.append(new MenuItem({ role: 'selectAll' }));

        menu.popup();
    });

    mainWindow.loadFile(path.join(__dirname, 'src/index.html'));

    // Safe-close: ask renderer to flush pending saves before actually closing.
    // Force-close: second close attempt or FORCE_CLOSE_MS timeout if renderer never answers.
    const safeClose = createSafeCloseController({
        forceCloseTimeoutMs: CONSTANTS.TIMING.FORCE_CLOSE_MS,
        requestPrepareForClose: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send(IPC_CHANNELS.PREPARE_FOR_CLOSE);
            }
        },
        performCleanup: async () => {
            if (dockState.isDocked || dockService.isAppBarRegistered()) {
                await enqueueDockOperation(() => dockService.forceReleaseWindowsAppBar());
            }
        },
        allowClose: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.close();
            }
        },
        onForceClose: () => {
            console.warn('[close] Force-closing after hung or repeated close (best-effort AppBar release).');
        },
    });

    mainWindow.on('close', (e) => {
        safeClose.handleWindowClose(() => e.preventDefault());
    });

    // Avoid stacking listeners if createWindow is ever called again in-process.
    ipcMain.removeAllListeners(IPC_CHANNELS.CLOSE_READY);
    ipcMain.removeAllListeners(IPC_CHANNELS.CLOSE_CANCELLED);

    ipcMain.on(IPC_CHANNELS.CLOSE_READY, () => {
        safeClose.handleCloseReady();
    });

    ipcMain.on(IPC_CHANNELS.CLOSE_CANCELLED, () => {
        safeClose.handleCloseCancelled();
    });

    // Peek hover signals (re-registered per window like the close handshake).
    ipcMain.removeAllListeners(IPC_CHANNELS.PEEK_HOVER_START);
    ipcMain.removeAllListeners(IPC_CHANNELS.PEEK_HOVER_END);
    ipcMain.on(IPC_CHANNELS.PEEK_HOVER_START, () => peekService.handlePointerEnter());
    ipcMain.on(IPC_CHANNELS.PEEK_HOVER_END, () => peekService.handlePointerLeave());

    // Track the real cursor while peek mode can collapse/hover-expand.
    syncPeekPointerPolling();

    mainWindow.on('closed', () => {
        stopPeekPointerPolling();
        alwaysOnTopService.dispose();
        mainWindow = null;
    });

    mainWindow.on('maximize', () => {
            mainWindow.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, { isMaximized: true });
    });
    
    mainWindow.on('unmaximize', () => {
            mainWindow.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, { isMaximized: false });
    });

    // Peek mode: collapse on blur, expand on hover/focus. Separate listeners
    // (Electron allows several) so the renderer state broadcasts above stay as-is.
    mainWindow.on('blur', () => peekService.handleWindowBlur());
    mainWindow.on('focus', () => peekService.handleWindowFocus());
    mainWindow.on('minimize', () => peekService.handleMinimizeChanged());
    mainWindow.on('restore', () => peekService.handleMinimizeChanged());
    mainWindow.on('maximize', () => peekService.handleMaximizeChanged());
    mainWindow.on('unmaximize', () => peekService.handleMaximizeChanged());

    // Pinned window: whenever focus is lost (taskbar click, another app,
    // Start menu) the window re-claims its topmost seat, and it re-claims
    // again on focus/restore. Separate listeners so the peek handlers above
    // stay as-is.
    mainWindow.on('blur', () => alwaysOnTopService.handleWindowBlur());
    mainWindow.on('focus', () => alwaysOnTopService.handleWindowFocus());
    mainWindow.on('restore', () => alwaysOnTopService.handleWindowRestore());

    // The renderer only learns about peek state *changes*; push the current
    // state after every load so a freshly (re)loaded page restyles the strip.
    mainWindow.webContents.on('did-finish-load', () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(
                IPC_CHANNELS.PEEK_STATE_CHANGED,
                { collapsed: peekService.getState().collapsed }
            );
        }
    });

    // Save window position on move/resize (debounced)
    let savePositionTimer = null;
    const saveWindowPosition = () => {
        if (!mainWindow || dockState.isDocked) return;
        if (savePositionTimer) clearTimeout(savePositionTimer);
        savePositionTimer = setTimeout(() => {
            if (!mainWindow) return;
            const bounds = mainWindow.getBounds();
            currentSettings.windowX = bounds.x;
            currentSettings.windowY = bounds.y;
            // Best-effort: position is non-critical; avoid modal spam on every drag.
            if (!persistSettings(currentSettings)) {
                console.error('Window position not saved (settings write failed)');
            }
        }, CONSTANTS.TIMING.WINDOW_POSITION_SAVE_MS);
    };
    
    mainWindow.on('move', saveWindowPosition);
    mainWindow.on('resize', saveWindowPosition);

    // Apply the persisted pin with the strong Windows topmost level; the
    // service also re-claims the seat on blur/focus/restore (taskbar clicks
    // would otherwise cover the pinned window).
    alwaysOnTopService.apply();
}

// ========================================
// IPC HANDLERS - NOTES (HTML FILES)
// ========================================

registerIpcHandlers(ipcMain, {
    [IPC_CHANNELS.LOAD_NOTES]: () => noteRepository.loadNotes(),
    [IPC_CHANNELS.SAVE_NOTE]: (_event, note) => noteRepository.saveNote(note),
    [IPC_CHANNELS.DELETE_NOTE]: (_event, noteId) => noteRepository.deleteNote(noteId),
    [IPC_CHANNELS.RESTORE_NOTE]: (_event, noteId) => noteRepository.restoreNote(noteId),
    [IPC_CHANNELS.LOAD_CORRUPTED]: () => noteRepository.loadCorrupted(),
    [IPC_CHANNELS.RESTORE_CORRUPTED]: (_event, filename) => noteRepository.restoreCorrupted(filename),
    [IPC_CHANNELS.LOAD_TRASH]: () => noteRepository.loadTrash(),
    [IPC_CHANNELS.PERMANENT_DELETE]: (_event, noteId) => noteRepository.permanentDelete(noteId),
    [IPC_CHANNELS.EMPTY_TRASH]: () => noteRepository.emptyTrash(),
    [IPC_CHANNELS.CHECK_BACKUP_EXISTS]: (_event, backupDir) => backupService.exists(backupDir),
    [IPC_CHANNELS.CREATE_BACKUP]: (_event, dateStr) => backupService.create(dateStr),
    [IPC_CHANNELS.CLEANUP_OLD_BACKUPS]: (_event, keepDays) => backupService.cleanup(keepDays),
    [IPC_CHANNELS.GET_BACKUP_STATUS]: () => backupService.getLatestStatus(),
    [IPC_CHANNELS.CLEANUP_IMAGES]: () => imageService.cleanup(),
    [IPC_CHANNELS.SAVE_IMAGE]: (_event, buffer) => imageService.save(buffer),
    [IPC_CHANNELS.OPEN_IMAGE_EXTERNAL]: (_event, imageSrc) => imageService.openExternal(imageSrc)
});
// ========================================
// IPC HANDLERS - WINDOW & SETTINGS
// ========================================

// sendSync from renderer: must set returnValue so the DOM contextmenu handler
// finishes before Electron emits webContents 'context-menu'.
ipcMain.on(IPC_CHANNELS.SUPPRESS_NATIVE_CONTEXT_MENU, (event) => {
    suppressNativeContextMenuUntil = Date.now() + CONSTANTS.TIMING.SUPPRESS_CONTEXT_MENU_MS;
    event.returnValue = true;
});

ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    if (mainWindow) mainWindow.minimize();
});

ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => {
    if (mainWindow) mainWindow.close();
});

ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE, () => {
    if (mainWindow) {
        if (mainWindow.isMaximized()) {
            mainWindow.unmaximize();
            return { isMaximized: false };
        } else {
            mainWindow.maximize();
            return { isMaximized: true };
        }
    }
    return { isMaximized: false };
});

ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, () => {
    return currentSettings;
});

ipcMain.handle(IPC_CHANNELS.GET_DATA_PATH, () => {
    return {
        dataPath: NOTES_DIR,
        isPortable: false
    };
});

ipcMain.handle(IPC_CHANNELS.OPEN_DATA_FOLDER, async () => {
    try {
        await shell.openPath(NOTES_DIR);
        return { success: true };
    } catch (error) {
        console.error('Failed to open data folder:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle(IPC_CHANNELS.UPDATE_SETTINGS, async (_event, newSettings) => {
    return enqueueSettingsUpdate(async () => {
        const previousSettings = currentSettings;
        const previousDockSide = currentSettings.dockSide;
        const previousDockWidth = currentSettings.dockWidth;
        const merged = normalizeSettings({ ...currentSettings, ...newSettings });
        
        dockState.floatingAlwaysOnTop = merged.floatingAlwaysOnTop;
        // Assign before applying: alwaysOnTopService.apply() reads the live
        // settings, so the window pin must see the merged values.
        currentSettings = merged;

        if (!dockState.isDocked && mainWindow) {
            alwaysOnTopService.apply();
        }

        applyCaptureProtection();

        const dockGeometryChanged = previousDockSide !== currentSettings.dockSide
            || Number(previousDockWidth) !== Number(currentSettings.dockWidth);
        if (dockState.isDocked && dockGeometryChanged) {
            const repositioned = await enqueueDockOperation(
                () => dockService.repositionDockedAppBar('dock settings changed')
            );
            if (!repositioned) {
                currentSettings = previousSettings;
                dockState.floatingAlwaysOnTop = previousSettings.floatingAlwaysOnTop;
                applyCaptureProtection();
                await enqueueDockOperation(
                    () => dockService.repositionDockedAppBar('restore previous dock settings')
                );
                throw new Error('Failed to apply dock side/width while docked');
            }
        }

        if (!persistSettings(currentSettings)) {
            // Roll back in-memory settings so UI and disk stay aligned.
            currentSettings = previousSettings;
            dockState.floatingAlwaysOnTop = previousSettings.floatingAlwaysOnTop;
            if (!dockState.isDocked && mainWindow) {
                alwaysOnTopService.apply();
            }
            applyCaptureProtection();
            throw new Error('Could not save settings to disk. Check free space and folder permissions.');
        }

        // Keep the peek state machine in sync with the persisted setting.
        peekService.setMode(currentSettings.peekMode === true);
        syncPeekPointerPolling();

        return { settings: currentSettings, dockState };
    });
});

ipcMain.handle(IPC_CHANNELS.OPEN_EXTERNAL, async (_event, url) => {
    if (!isAllowedExternalUrl(url)) {
        if (url) {
            try {
                console.warn('Blocked external URL with protocol:', new URL(url).protocol);
            } catch {
                console.warn('Blocked invalid external URL');
            }
        }
        return false;
    }

    try {
        await shell.openExternal(url);
        return true;
    } catch (error) {
        console.error('Invalid URL for open-external:', error);
        return false;
    }
});

// Open the stored HTML note in the system browser.
ipcMain.handle(IPC_CHANNELS.OPEN_NOTE_FILE, async (_event, noteId) => {
    try {
        const match = await noteRepository.findActiveNote(noteId);
        if (!match) return { success: false, error: 'Note file not found' };

        await shell.openPath(match.filepath);
        return { success: true };
    } catch (error) {
        console.error('Failed to open note file:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle(IPC_CHANNELS.RESIZE_WINDOW, (_event, { width, height, position = 'center' }) => {
    if (!mainWindow || dockState.isDocked) return;
    try {
        const display = screen.getDisplayMatching(mainWindow.getBounds());
        const bounds = computeResizeBounds({
            workArea: display.workArea,
            width,
            height,
            position,
            currentBounds: position === 'current' ? mainWindow.getBounds() : null,
            constants: CONSTANTS
        });

        mainWindow.setBounds(bounds);
    } catch (error) {
        console.error('Failed to resize window:', error);
    }
});

// ========================================
// DOCK LOGIC
// ========================================
ipcMain.handle(IPC_CHANNELS.GET_SIDEBAR_MODE, () => {
    return dockState;
});

ipcMain.handle(IPC_CHANNELS.TOGGLE_SIDEBAR_MODE, async () => {
    const requestedMode = dockState.isDocked ? 'floating' : 'docked';
    console.log(`[dock] Toggle requested: ${dockState.isDocked ? 'docked -> floating' : 'floating -> docked'}`);

    await enqueueDockOperation(async () => {
        if (dockState.isDocked) {
            const success = await dockService.exitDockMode();
            if (!success) {
                throw new Error('Failed to exit dock mode');
            }
        } else {
            const success = await dockService.runDockAttempt();
            if (!success) {
                throw new Error('Failed to enter dock mode');
            }
        }
    });

    // Peek must not fight the AppBar: suspend/expand around dock changes.
    peekService.handleDockChanged();

    console.log(`[dock] Toggle completed: ${requestedMode}; state=`, dockState);
    return dockState;
});
