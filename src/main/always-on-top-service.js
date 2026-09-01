/**
 * Always-on-top service (main process).
 *
 * Windows keeps every "pinned" window in one topmost layer — and the taskbar
 * lives in that exact same layer. Inside the layer, whichever surface was
 * touched last draws on top. With Electron's default level ('floating'), a
 * pinned window that loses focus to a taskbar click stays buried underneath,
 * and re-pinning with the default level does NOT reclaim the front seat
 * (verified on Windows 11 / Electron 34). Re-asserting with the
 * 'screen-saver' level does reclaim it.
 *
 * So this service:
 *  - applies the pin with CONSTANTS.ALWAYS_ON_TOP_LEVEL ('screen-saver'),
 *    the same technique the docked AppBar mode already used;
 *  - re-asserts the pin shortly after the window loses focus — the exact
 *    moment the taskbar can steal the front seat — and immediately when
 *    focus is regained or the window is restored (the approach Microsoft's
 *    own PowerToys "Always on Top" uses).
 *
 * It never fights the docked AppBar (dock-service owns the z-order there)
 * and never touches a minimized window.
 */
function createAlwaysOnTopService({
    getWindow,
    getSettings,
    isDocked,
    getConstants,
}) {
    let reassertTimer = null;

    function pinned() {
        return getSettings()?.floatingAlwaysOnTop === true;
    }

    function level() {
        return getConstants()?.ALWAYS_ON_TOP_LEVEL || 'screen-saver';
    }

    function reassertDelayMs() {
        return getConstants()?.TIMING?.ALWAYS_ON_TOP_REASSERT_DELAY_MS || 80;
    }

    function cancelScheduledReassert() {
        if (reassertTimer) {
            clearTimeout(reassertTimer);
            reassertTimer = null;
        }
    }

    function canApply() {
        const win = getWindow();
        return Boolean(win && !win.isDestroyed() && !isDocked?.());
    }

    /**
     * Apply (or remove) the pin from the persisted settings. Called on
     * startup and whenever the setting changes. While docked the AppBar
     * owns the z-order, so this is a no-op there.
     */
    function apply() {
        if (!canApply()) return;
        getWindow().setAlwaysOnTop(pinned(), level());
    }

    /** Re-claim the front seat of Windows' topmost layer. */
    function reassertNow() {
        const win = getWindow();
        if (!win || win.isDestroyed()) return;
        if (!pinned() || isDocked?.() || win.isMinimized()) return;
        win.setAlwaysOnTop(true, level());
    }

    /**
     * The window lost focus — exactly when another topmost-band surface
     * (the taskbar, a Start-menu flyout) may jump in front of the pinned
     * window. Re-claim the seat after a short delay so the re-assert lands
     * after the shell has finished raising itself.
     */
    function handleWindowBlur() {
        if (!canApply() || !pinned()) return;
        if (getWindow().isMinimized()) return;
        cancelScheduledReassert();
        reassertTimer = setTimeout(() => {
            reassertTimer = null;
            reassertNow();
        }, reassertDelayMs());
    }

    /** Focus regained (or the window restored): reclaim immediately. */
    function handleWindowFocus() {
        cancelScheduledReassert();
        reassertNow();
    }

    function handleWindowRestore() {
        cancelScheduledReassert();
        reassertNow();
    }

    function dispose() {
        cancelScheduledReassert();
    }

    return {
        apply,
        handleWindowBlur,
        handleWindowFocus,
        handleWindowRestore,
        dispose,
    };
}

module.exports = { createAlwaysOnTopService };