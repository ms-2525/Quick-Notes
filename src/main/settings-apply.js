/**
 * Settings application pipeline (main process).
 *
 * Owns everything a settings change must do to become real, in one place:
 * merge + normalize, window pin, capture protection, docked AppBar
 * reposition, disk persist, peek resync — and rolling every applied step
 * back when a later one fails, so memory, disk and the window always agree.
 *
 * Rollback behaviour (identical to the pre-extraction inline handler):
 * - Dock reposition failure while docked: restore previous settings,
 *   re-apply capture protection, reposition the AppBar back, throw the
 *   dock-apply error.
 * - Persist failure: restore previous settings, re-apply the pin (floating
 *   only — the AppBar owns the z-order while docked), re-apply capture
 *   protection, throw the disk error. Peek is never touched on failure.
 *
 * Queue ownership stays in main.js: the IPC handler serializes calls through
 * the settings queue, and dock repositions ride the dock queue. Settings →
 * dock is the only nesting direction (never dock → settings), so the queues
 * cannot deadlock. This module must stay queue-free.
 *
 * The renderer-facing `{ settings, dockState }` shape is unchanged. Dock
 * geometry/pin (`dockSide`, `dockWidth`, `floatingAlwaysOnTop`) is composed
 * from the live settings at the IPC boundary — the dockState bag stores only
 * runtime flags, so settings.json stays the single source of truth.
 */

const SETTINGS_ERRORS = {
    dockApply: 'Failed to apply dock side/width while docked',
    persist: 'Could not save settings to disk. Check free space and folder permissions.',
};

function createSettingsApplier({
    getSettings,
    setSettings,
    normalizeSettings,
    persistSettings,
    dockState,
    applyAlwaysOnTop,
    repositionDockedAppBar,
    applyCaptureProtection,
    setPeekMode,
    syncPeekPointerPolling,
}) {
    function rollbackTo(previousSettings) {
        // Restore the previous settings reference and re-apply everything the
        // window derives from settings. While docked the pin is a no-op (the
        // AppBar owns the z-order), matching the old inline rollback exactly.
        setSettings(previousSettings);
        if (!dockState.isDocked) {
            applyAlwaysOnTop();
        }
        applyCaptureProtection();
    }

    async function applySettings(newSettings) {
        const previousSettings = getSettings();
        const previousDockSide = previousSettings.dockSide;
        const previousDockWidth = previousSettings.dockWidth;
        const merged = normalizeSettings({ ...previousSettings, ...newSettings });

        // Assign before applying: the pin and capture helpers read the live
        // settings, so the window must see the merged values first.
        setSettings(merged);

        if (!dockState.isDocked) {
            applyAlwaysOnTop();
        }
        applyCaptureProtection();

        const dockGeometryChanged = previousDockSide !== merged.dockSide
            || Number(previousDockWidth) !== Number(merged.dockWidth);
        if (dockState.isDocked && dockGeometryChanged) {
            const repositioned = await repositionDockedAppBar('dock settings changed');
            if (!repositioned) {
                rollbackTo(previousSettings);
                await repositionDockedAppBar('restore previous dock settings');
                throw new Error(SETTINGS_ERRORS.dockApply);
            }
        }

        if (!persistSettings(merged)) {
            // Roll back in-memory settings so UI and disk stay aligned.
            rollbackTo(previousSettings);
            throw new Error(SETTINGS_ERRORS.persist);
        }

        // Keep the peek state machine in sync with the persisted setting.
        setPeekMode();
        syncPeekPointerPolling();

        return { settings: merged, dockState };
    }

    return { applySettings };
}

module.exports = { createSettingsApplier, SETTINGS_ERRORS };
