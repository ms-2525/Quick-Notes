/**
 * Settings: pure comparison helpers + panel bindings / live apply controller.
 * Persistence and dock layout side effects are injected by the app.
 */

const SETTINGS_COMPARE_KEYS = [
    'transparency',
    'dockWidth',
    'dockSide',
    'floatingAlwaysOnTop',
    'fontSize',
    'defaultFontSize',
    'fontColor',
    'defaultWindowWidth',
    'defaultWindowHeight',
    'typewriterMode',
    'peekMode',
    'peekStyle',
    'hideDockedFromScreenShare',
];

function settingsHaveChanges(current, proposed, keys = SETTINGS_COMPARE_KEYS) {
    if (!current || !proposed) {
        return true;
    }

    return keys.some(key => current[key] !== proposed[key]);
}

/** The note title is rendered one step larger than the body text. */
const NOTE_TITLE_FONT_OFFSET_PX = 1;

function pickSettings(source, keys = SETTINGS_COMPARE_KEYS) {
    const result = {};
    for (const key of keys) {
        if (source && Object.prototype.hasOwnProperty.call(source, key)) {
            result[key] = source[key];
        }
    }
    return result;
}

/**
 * Format cleanup-images API result for the settings panel status line.
 * Returns { text, kind } where kind is 'success' | 'info' | 'error'.
 */
function formatCleanupImagesResult(result) {
    if (!result?.success) {
        return {
            text: `Failed to cleanup images: ${result?.error || 'Unknown error'}`,
            kind: 'error',
        };
    }
    if (result.deleted === 0) {
        return {
            text: 'No orphaned images found. All images are in use.',
            kind: 'info',
        };
    }
    const plural = result.deleted !== 1 ? 's' : '';
    return {
        text: `Cleaned up ${result.deleted} orphaned image${plural} out of ${result.total} total.`,
        kind: 'success',
    };
}

/**
 * Human-readable file size for corrupted recovery rows.
 */
function formatByteSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size < 0) {
        return '';
    }
    if (size < 1024) {
        return `${size} B`;
    }
    if (size < 1024 * 1024) {
        return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Format getBackupStatus API result for the Settings "Last daily backup" line.
 * Returns { text, kind } where kind is 'success' | 'info' | 'error'.
 */
function formatBackupStatus(status) {
    if (!status || status.success === false) {
        return {
            text: status?.error
                ? `Could not read backup status: ${status.error}`
                : 'Could not read backup status',
            kind: 'error',
        };
    }
    if (!status.hasBackup || !status.date) {
        return {
            text: 'No complete backup yet',
            kind: 'info',
        };
    }
    if (Number.isFinite(Number(status.count))) {
        const count = Number(status.count);
        const plural = count !== 1 ? 's' : '';
        return {
            text: `${status.date} · ${count} note${plural}`,
            kind: 'success',
        };
    }
    return {
        text: String(status.date),
        kind: 'success',
    };
}

function createSettingsController({
    getDom,
    getSettings,
    setSettings,
    isDocked,
    normalizeSettings,
    clampNumber,
    transparencyLimits,
    minFloatingWidth,
    minFloatingHeight,
    updateSettingsRemote,
    applyDockState,
    applyDockLayout,
    getCurrentNote,
    saveCurrentNote,
    openDataFolder,
    cleanupImages,
    getDataPath,
    hasGetDataPath,
    getBackupStatus,
    hasGetBackupStatus,
    loadCorruptedNotes,
    hasLoadCorrupted,
    restoreCorruptedNote,
    onCorruptedRestored,
    onUpdateError,
    onOpenDataFolderError,
    onCleanupError,
    onLoadDataPathError,
    onLoadBackupStatusError,
    onLoadCorruptedError,
    onRestoreCorruptedError,
}) {
    function dom() {
        return getDom() || {};
    }

    function applyTransparency(transparency) {
        const limits = transparencyLimits || { min: 0, max: 100 };
        const fallback = Number.isFinite(getSettings()?.transparency)
            ? getSettings().transparency
            : 8;
        const clamped = clampNumber(
            transparency,
            limits.min,
            limits.max,
            fallback
        );
        const alpha = Math.max(0.05, 1 - clamped / 100);
        if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.style.setProperty('--bg-alpha', alpha.toFixed(2));
        }
    }

    function updateFloatingTopToggleUi() {
        const d = dom();
        if (!d.floatingTopToggleBtn) {
            return;
        }

        const settings = getSettings() || {};
        const docked = Boolean(isDocked?.());
        const isFloatingOnTop = settings.floatingAlwaysOnTop !== false;
        d.floatingTopToggleBtn.classList.toggle('is-hidden', docked);
        d.floatingTopToggleBtn.classList.toggle('active', !docked && isFloatingOnTop);
        // Tooltip label carries the on/off state; the Ctrl+Shift+T chip comes
        // from the button's static data-shortcut.
        const floatingTopLabel = isFloatingOnTop ? 'Always on top: on' : 'Always on top: off';
        d.floatingTopToggleBtn.dataset.tooltip = floatingTopLabel;
        d.floatingTopToggleBtn.setAttribute('aria-label', `${floatingTopLabel} (Ctrl+Shift+T)`);
    }

    function applyToUi() {
        const d = dom();
        const settings = getSettings() || {};

        if (d.transparencyInput) {
            d.transparencyInput.value = String(settings.transparency);
        }
        if (d.dockWidthInput) {
            d.dockWidthInput.value = String(settings.dockWidth);
        }
        if (d.dockSideSelect) {
            d.dockSideSelect.value = settings.dockSide;
        }
        if (d.peekStyleSelect) {
            d.peekStyleSelect.value = settings.peekStyle === 'icon' ? 'icon' : 'strip';
        }
        if (d.hideDockedFromScreenShareToggle) {
            d.hideDockedFromScreenShareToggle.checked = settings.hideDockedFromScreenShare !== false;
        }

        if (d.defaultFontSizeInput) {
            d.defaultFontSizeInput.value = String(settings.defaultFontSize);
        }
        if (d.defaultWidthInput) {
            d.defaultWidthInput.value = String(settings.defaultWindowWidth);
        }
        if (d.defaultHeightInput) {
            d.defaultHeightInput.value = String(settings.defaultWindowHeight);
        }

        const fontSizePx = `${settings.fontSize}px`;
        const fontColor = settings.fontColor;

        if (d.editor) {
            d.editor.style.fontSize = fontSizePx;
            d.editor.style.color = fontColor;
        }
        if (d.noteTitleInput) {
            // The note title reads one step larger than the body text, on
            // top of whatever font size the user has set.
            d.noteTitleInput.style.fontSize = `${settings.fontSize + NOTE_TITLE_FONT_OFFSET_PX}px`;
            d.noteTitleInput.style.color = fontColor;
        }

        if (d.fontSizeDisplay) {
            d.fontSizeDisplay.textContent = Math.round(settings.fontSize);
        }

        if (d.colorIndicator) {
            d.colorIndicator.style.backgroundColor = fontColor;
        }

        if (d.colorPalette) {
            d.colorPalette.forEach(btn => {
                const btnColor = btn.getAttribute('data-color');
                if (btnColor && btnColor.toLowerCase() === String(fontColor || '').toLowerCase()) {
                    btn.style.border = '2px solid #fff';
                    btn.style.transform = 'scale(1.1)';
                } else {
                    btn.style.border = '1px solid rgba(255,255,255,0.1)';
                    btn.style.transform = '';
                }
            });
        }

        if (d.typewriterModeToggle) {
            d.typewriterModeToggle.checked = settings.typewriterMode === true;
        }
        if (d.typewriterToggleBtn) {
            d.typewriterToggleBtn.classList.toggle('active', settings.typewriterMode === true);
            d.typewriterToggleBtn.dataset.tooltip = settings.typewriterMode
                ? 'Typewriter Mode: On'
                : 'Typewriter Mode: Off';
        }
        if (d.peekToggleBtn) {
            const peekOn = settings.peekMode === true;
            // Peek is suspended while docked, so hide the toggle there too
            // (same convention as the always-on-top button).
            d.peekToggleBtn.classList.toggle('is-hidden', Boolean(isDocked?.()));
            d.peekToggleBtn.classList.toggle('active', peekOn);
            d.peekToggleBtn.setAttribute('aria-pressed', peekOn ? 'true' : 'false');
            d.peekToggleBtn.dataset.tooltip = peekOn ? 'Peek Mode: On' : 'Peek Mode';
        }
        if (d.app) {
            d.app.classList.toggle('typewriter-mode', settings.typewriterMode === true);
            // "App icon" peek presentation: the collapsed window shows only
            // the app icon (see layout.css). Keyed to the setting, NOT to the
            // collapsed flag — the main process owns that flag and broadcasts
            // it separately (peek-state-changed).
            d.app.classList.toggle('peek-style-icon', settings.peekStyle === 'icon');
        }
        // Typewriter scroll padding is managed by the editor's scroll logic;
        // drop it immediately when the mode is switched off.
        if (d.editor && settings.typewriterMode !== true && d.editor.style.paddingBottom) {
            d.editor.style.paddingBottom = '';
        }

        applyTransparency(settings.transparency);
        updateFloatingTopToggleUi();
    }

    async function update(partialSettings) {
        const current = getSettings() || {};
        const proposed = normalizeSettings({ ...current, ...(partialSettings || {}) });
        if (!settingsHaveChanges(current, proposed)) {
            applyToUi();
            return;
        }

        let persisted = false;
        try {
            const response = await updateSettingsRemote(partialSettings);
            if (response?.settings) {
                setSettings(normalizeSettings(response.settings));
            } else {
                setSettings(proposed);
            }

            if (response?.dockState) {
                applyDockState?.(response.dockState);
            }
            persisted = true;
        } catch (error) {
            // Keep previous settings in memory; main already rolled back on disk failure.
            onUpdateError?.(error);
            setSettings(current);
        }

        applyToUi();
        applyDockLayout?.();

        if (!persisted) {
            return;
        }

        const note = getCurrentNote?.();
        if (note && (partialSettings?.fontSize || partialSettings?.fontColor)) {
            await saveCurrentNote?.();
        }
    }

    function bindClampedNumberSetting(on, input, settingKey, minimum) {
        if (!input) {
            return;
        }
        on(input, 'change', () => {
            const value = Number.parseInt(input.value, 10);
            if (!Number.isFinite(value)) {
                return;
            }

            const clamped = Math.max(value, minimum);
            input.value = String(clamped);
            void update({ [settingKey]: clamped });
        });
    }

    function nudgeNumberSetting(inputEl, delta, settingKey) {
        if (!inputEl) {
            return;
        }
        const min = Number(inputEl.min);
        const max = Number(inputEl.max);
        const current = Number(inputEl.value);
        const fallback = Number.isFinite(current) ? current : Number(min);
        const next = clampNumber(fallback + delta, min, max, fallback);
        inputEl.value = String(next);
        void update({ [settingKey]: next });
    }

    function nudgeDefaultFontSize(delta) {
        const d = dom();
        const inputEl = d.defaultFontSizeInput;
        if (!inputEl) {
            return;
        }

        const min = Number(inputEl.min);
        const max = Number(inputEl.max);
        const current = Number(inputEl.value);
        const fallback = Number.isFinite(current) ? current : Number(min);
        const next = clampNumber(fallback + delta, min, max, fallback);
        inputEl.value = String(next);

        void update({
            defaultFontSize: next,
            fontSize: next,
        });
    }

    function showCleanupResult(resultEl, { text, kind }) {
        if (!resultEl) {
            return;
        }
        resultEl.classList.remove('hidden', 'success', 'error', 'info');
        resultEl.classList.add(kind);
        resultEl.textContent = text;
    }

    function applyBackupStatusToUi(status) {
        const d = dom();
        if (!d.backupStatus) {
            return;
        }
        const formatted = formatBackupStatus(status);
        d.backupStatus.textContent = formatted.text;
        d.backupStatus.title = formatted.text;
        d.backupStatus.classList.remove('success', 'info', 'error');
        d.backupStatus.classList.add(formatted.kind);
    }

    async function loadBackupStatus() {
        const d = dom();
        if (!d.backupStatus) {
            return;
        }

        try {
            if (!hasGetBackupStatus?.()) {
                applyBackupStatusToUi({
                    success: false,
                    error: 'app bridge not loaded',
                });
                return;
            }

            const status = await getBackupStatus();
            applyBackupStatusToUi(status);
        } catch (error) {
            onLoadBackupStatusError?.(error);
            applyBackupStatusToUi({
                success: false,
                error: error?.message || 'Failed to load backup status',
            });
        }
    }

    async function loadDataLocation() {
        const d = dom();
        if (!d.dataLocationPath) {
            return;
        }

        try {
            if (!hasGetDataPath?.()) {
                d.dataLocationPath.textContent = 'Unavailable - app bridge not loaded';
                d.dataLocationPath.title = 'The Electron preload API did not expose getDataPath.';
                return;
            }

            const result = await getDataPath();
            if (result?.dataPath) {
                d.dataLocationPath.textContent = result.dataPath;
                d.dataLocationPath.title = result.dataPath;
                return;
            }

            d.dataLocationPath.textContent = 'Unable to determine';
            d.dataLocationPath.title = 'The app did not return a notes/settings folder path.';
        } catch (error) {
            onLoadDataPathError?.(error);
            d.dataLocationPath.textContent = 'Unable to determine';
            d.dataLocationPath.title = error?.message || 'Failed to load notes/settings folder path.';
        }
    }

    function renderCorruptedList(entries) {
        const d = dom();
        if (!d.corruptedList) {
            return;
        }

        d.corruptedList.innerHTML = '';
        const list = Array.isArray(entries) ? entries : [];

        if (list.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'corrupted-empty';
            empty.textContent = 'No corrupted notes';
            d.corruptedList.appendChild(empty);
            return;
        }

        const fragment = document.createDocumentFragment();
        list.forEach(entry => {
            const row = document.createElement('div');
            row.className = 'corrupted-item';
            row.dataset.filename = entry.filename || '';

            const meta = document.createElement('div');
            meta.className = 'corrupted-item-meta';

            const name = document.createElement('div');
            name.className = 'corrupted-item-name';
            name.textContent = entry.filename || 'Unknown file';
            name.title = entry.filename || '';

            const detail = document.createElement('div');
            detail.className = 'corrupted-item-detail';
            const sizeText = formatByteSize(entry.size);
            const recoverable = entry.recovered !== false;
            detail.textContent = [
                sizeText,
                recoverable ? 'Can restore' : (entry.error || 'Cannot restore'),
            ].filter(Boolean).join(' · ');

            meta.appendChild(name);
            meta.appendChild(detail);

            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'setting-btn';
            button.dataset.corruptedAction = 'restore';
            button.textContent = 'Restore';
            button.disabled = !recoverable || !entry.filename;
            button.title = recoverable
                ? 'Restore this note into your notes list'
                : 'This file cannot be restored automatically';

            row.appendChild(meta);
            row.appendChild(button);
            fragment.appendChild(row);
        });
        d.corruptedList.appendChild(fragment);
    }

    async function loadCorruptedList() {
        const d = dom();
        if (!d.corruptedList) {
            return;
        }

        try {
            if (!hasLoadCorrupted?.()) {
                d.corruptedList.innerHTML = '';
                const empty = document.createElement('div');
                empty.className = 'corrupted-empty';
                empty.textContent = 'Recovery unavailable (app bridge not loaded)';
                d.corruptedList.appendChild(empty);
                return;
            }

            const entries = await loadCorruptedNotes();
            renderCorruptedList(entries);
        } catch (error) {
            onLoadCorruptedError?.(error);
            d.corruptedList.innerHTML = '';
            const empty = document.createElement('div');
            empty.className = 'corrupted-empty';
            empty.textContent = 'Could not load corrupted notes list';
            d.corruptedList.appendChild(empty);
        }
    }

    async function handleRestoreCorrupted(filename, button) {
        if (!filename || !restoreCorruptedNote) {
            return;
        }
        if (button) {
            button.disabled = true;
            button.textContent = 'Restoring...';
        }
        try {
            const result = await restoreCorruptedNote(filename);
            if (!result?.success) {
                throw new Error(result?.error || 'Restore failed');
            }
            await onCorruptedRestored?.(result);
            await loadCorruptedList();
        } catch (error) {
            onRestoreCorruptedError?.(error);
            if (button) {
                button.disabled = false;
                button.textContent = 'Restore';
            }
        }
    }

    function bindEvents(on) {
        const d = dom();

        if (d.transparencyInput) {
            on(d.transparencyInput, 'change', () => {
                void update({ transparency: d.transparencyInput.value });
            });
        }

        if (d.defaultFontSizeInput) {
            on(d.defaultFontSizeInput, 'change', () => {
                const val = Number.parseInt(d.defaultFontSizeInput.value, 10);
                if (!Number.isNaN(val)) {
                    void update({
                        defaultFontSize: val,
                        fontSize: val,
                    });
                }
            });

            if (d.defaultFontSizeStepUp) {
                on(d.defaultFontSizeStepUp, 'click', () => {
                    nudgeDefaultFontSize(1);
                });
            }
            if (d.defaultFontSizeStepDown) {
                on(d.defaultFontSizeStepDown, 'click', () => {
                    nudgeDefaultFontSize(-1);
                });
            }
        }

        bindClampedNumberSetting(on, d.defaultWidthInput, 'defaultWindowWidth', minFloatingWidth);
        bindClampedNumberSetting(on, d.defaultHeightInput, 'defaultWindowHeight', minFloatingHeight);

        if (d.typewriterModeToggle) {
            on(d.typewriterModeToggle, 'change', () => {
                void update({ typewriterMode: d.typewriterModeToggle.checked });
            });
        }

        if (d.hideDockedFromScreenShareToggle) {
            on(d.hideDockedFromScreenShareToggle, 'change', () => {
                void update({
                    hideDockedFromScreenShare: d.hideDockedFromScreenShareToggle.checked,
                });
            });
        }

        if (d.openDataFolderBtn) {
            on(d.openDataFolderBtn, 'click', async () => {
                try {
                    await openDataFolder();
                } catch (error) {
                    onOpenDataFolderError?.(error);
                }
            });
        }

        if (d.cleanupImagesBtn) {
            on(d.cleanupImagesBtn, 'click', async () => {
                try {
                    d.cleanupImagesBtn.disabled = true;
                    d.cleanupImagesBtn.textContent = 'Cleaning...';

                    const result = await cleanupImages();
                    showCleanupResult(d.cleanupResult, formatCleanupImagesResult(result));
                } catch (error) {
                    onCleanupError?.(error);
                    showCleanupResult(d.cleanupResult, {
                        text: 'Failed to cleanup images',
                        kind: 'error',
                    });
                } finally {
                    d.cleanupImagesBtn.disabled = false;
                    d.cleanupImagesBtn.textContent = 'Clean Up';
                }
            });
        }

        if (d.dockWidthInput) {
            on(d.dockWidthInput, 'keydown', event => {
                if (event.key !== 'Enter') {
                    return;
                }
                event.preventDefault();
                void update({ dockWidth: d.dockWidthInput.value });
                d.dockWidthInput.blur();
            });

            on(d.dockWidthInput, 'change', () => {
                void update({ dockWidth: d.dockWidthInput.value });
            });
        }

        if (d.dockSideSelect) {
            on(d.dockSideSelect, 'change', () => {
                void update({ dockSide: d.dockSideSelect.value });
            });
        }

        if (d.peekStyleSelect) {
            on(d.peekStyleSelect, 'change', () => {
                void update({ peekStyle: d.peekStyleSelect.value });
            });
        }

        if (d.transparencyStepUp) {
            on(d.transparencyStepUp, 'click', () => {
                nudgeNumberSetting(d.transparencyInput, 5, 'transparency');
            });
        }
        if (d.transparencyStepDown) {
            on(d.transparencyStepDown, 'click', () => {
                nudgeNumberSetting(d.transparencyInput, -5, 'transparency');
            });
        }
        if (d.dockWidthStepUp) {
            on(d.dockWidthStepUp, 'click', () => {
                nudgeNumberSetting(d.dockWidthInput, 10, 'dockWidth');
            });
        }
        if (d.dockWidthStepDown) {
            on(d.dockWidthStepDown, 'click', () => {
                nudgeNumberSetting(d.dockWidthInput, -10, 'dockWidth');
            });
        }
        if (d.defaultWidthStepUp) {
            on(d.defaultWidthStepUp, 'click', () => {
                nudgeNumberSetting(d.defaultWidthInput, 10, 'defaultWindowWidth');
            });
        }
        if (d.defaultWidthStepDown) {
            on(d.defaultWidthStepDown, 'click', () => {
                nudgeNumberSetting(d.defaultWidthInput, -10, 'defaultWindowWidth');
            });
        }
        if (d.defaultHeightStepUp) {
            on(d.defaultHeightStepUp, 'click', () => {
                nudgeNumberSetting(d.defaultHeightInput, 10, 'defaultWindowHeight');
            });
        }
        if (d.defaultHeightStepDown) {
            on(d.defaultHeightStepDown, 'click', () => {
                nudgeNumberSetting(d.defaultHeightInput, -10, 'defaultWindowHeight');
            });
        }

        if (d.corruptedList) {
            on(d.corruptedList, 'click', event => {
                const button = event.target.closest('[data-corrupted-action="restore"]');
                if (!button || !d.corruptedList.contains(button)) {
                    return;
                }
                const row = button.closest('.corrupted-item');
                const filename = row?.dataset?.filename;
                if (!filename) {
                    return;
                }
                void handleRestoreCorrupted(filename, button);
            });
        }
    }

    return {
        applyBackupStatusToUi,
        applyToUi,
        bindEvents,
        loadBackupStatus,
        loadCorruptedList,
        loadDataLocation,
        nudgeDefaultFontSize,
        nudgeNumberSetting,
        update,
        updateFloatingTopToggleUi,
    };
}

module.exports = {
    SETTINGS_COMPARE_KEYS,
    createSettingsController,
    formatBackupStatus,
    formatByteSize,
    formatCleanupImagesResult,
    pickSettings,
    settingsHaveChanges,
};
