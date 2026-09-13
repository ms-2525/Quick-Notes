const path = require('path');
const { parseAppBarRect } = require('./appbar-protocol.js');
const { buildAppBarArgs } = require('./appbar-args.js');
const {
    clampDockWidth,
    getDockedBounds,
    getFloatingBounds,
} = require('./dock-layout.js');
const { executePowerShellFile } = require('./powershell-runner.js');

function createDockService({
    getMainWindow,
    getSettings,
    getConstants,
    screenApi,
    dialogApi,
    scriptPath,
    onCaptureProtection,
    executeCommand = executePowerShellFile,
}) {
    let appBarRegistered = false;
    let appBarDisplayId = null;
    // A failed release leaves Windows' AppBar state unknown: a registration
    // may survive (timeout after the shell actually removed it, or before it
    // did). Until a release retry or a fresh register succeeds, the next
    // dock must redo the full unregister+register dance instead of trusting
    // a setpos against a pairing the shell may no longer track.
    let appBarReleaseFailed = false;
    let suppressWorkAreaEventsUntil = 0;
    // Runtime dock flags only. Dock geometry/pin (dockSide, dockWidth,
    // floatingAlwaysOnTop) live in settings and are composed into the
    // renderer-facing state at the IPC boundary — no second copy here.
    const dockState = {
        isDocked: false,
        captureProtectionEnabled: false,
    };

    function getTiming() {
        return getConstants().TIMING || {};
    }

    function getAppBarScriptPath() {
        return scriptPath.includes('app.asar')
            ? scriptPath.replace('app.asar', 'app.asar.unpacked')
            : scriptPath;
    }

    function getNativeWindowHandleValue() {
        const mainWindow = getMainWindow();
        if (!mainWindow) return '0';
        try {
            return mainWindow.getNativeWindowHandle().readBigUInt64LE(0).toString();
        } catch {
            return mainWindow.getNativeWindowHandle().readInt32LE(0).toString();
        }
    }

    function convertPhysicalRectToDip(rect) {
        if (
            process.platform === 'win32' &&
            typeof screenApi.screenToDipRect === 'function'
        ) {
            return screenApi.screenToDipRect(null, rect);
        }
        const display = screenApi.getDisplayMatching(rect);
        const scaleFactor = display.scaleFactor || 1;
        return {
            x: Math.round(rect.x / scaleFactor),
            y: Math.round(rect.y / scaleFactor),
            width: Math.round(rect.width / scaleFactor),
            height: Math.round(rect.height / scaleFactor),
        };
    }

    function applyApprovedAppBarBounds(physicalRect, display) {
        const mainWindow = getMainWindow();
        if (!mainWindow) return;
        const approvedDipBounds = convertPhysicalRectToDip(physicalRect);
        mainWindow.setBounds(getDockedBounds(approvedDipBounds, display.workArea));
    }

    function getDockDisplay() {
        const mainWindow = getMainWindow();
        if (appBarDisplayId !== null && appBarDisplayId !== undefined) {
            const registeredDisplay = screenApi
                .getAllDisplays()
                .find(display => display.id === appBarDisplayId);
            if (registeredDisplay) return registeredDisplay;
        }
        return mainWindow
            ? screenApi.getDisplayMatching(mainWindow.getBounds())
            : screenApi.getPrimaryDisplay();
    }

    async function runAppBarCommand(action, side, width, display) {
        const handle = getNativeWindowHandleValue();
        if (handle === '0') {
            console.error(`[dock] Cannot run AppBar ${action}: native window handle is 0`);
            return null;
        }

        const timing = getTiming();
        suppressWorkAreaEventsUntil =
            Date.now() + (timing.SUPPRESS_WORK_AREA_SETTLE_MS || 2000);
        const output = await executeCommand(
            getAppBarScriptPath(),
            buildAppBarArgs(action, { side, width, handle, display }, screenApi),
            timing.POWERSHELL_TIMEOUT_MS || 10000
        );
        suppressWorkAreaEventsUntil =
            Date.now() + (timing.SUPPRESS_WORK_AREA_COOLDOWN_MS || 1000);
        console.log(`AppBar ${action} output:`, output);

        const parsed = parseAppBarRect(output);
        if (!parsed) {
            console.error(
                `[dock] Could not parse AppBar ${action} output: ${output || '(empty output)'}`
            );
        }
        return parsed;
    }

    async function setAppBarPosition(side, width, display) {
        try {
            return await runAppBarCommand('setpos', side, width, display);
        } catch (error) {
            console.error('AppBar Position Error:', error);
            return null;
        }
    }

    async function registerAppBar(side, width, display) {
        try {
            if (appBarRegistered && !appBarReleaseFailed) {
                return setAppBarPosition(side, width, display);
            }
            if (appBarReleaseFailed) {
                // A previous release failed: Windows may still hold — or no
                // longer hold — the pairing, so a setpos could act on a
                // stale AppBar. Clean up what remains (best effort) and
                // register afresh; ABM_NEW keys on the window handle, so
                // this can never produce a second registration.
                console.warn(
                    '[dock] Previous AppBar release failed — performing a full unregister+register'
                );
                await forceReleaseWindowsAppBar();
            }
            const approvedBounds = await runAppBarCommand('register', side, width, display);
            if (approvedBounds) {
                appBarRegistered = true;
                appBarReleaseFailed = false;
            }
            return approvedBounds;
        } catch (error) {
            console.error('AppBar Register Error:', error);
            return null;
        }
    }

    async function forceReleaseWindowsAppBar() {
        const handle = getNativeWindowHandleValue();
        if (handle === '0') {
            appBarRegistered = false;
            appBarDisplayId = null;
            appBarReleaseFailed = false;
            return true;
        }

        try {
            const output = await executeCommand(
                getAppBarScriptPath(),
                ['-Action', 'unregister', '-Handle', handle],
                getTiming().POWERSHELL_TIMEOUT_MS || 10000
            );
            if (output.trim() !== 'Success') {
                throw new Error(`Unexpected AppBar unregister response: ${output}`);
            }
            appBarRegistered = false;
            appBarDisplayId = null;
            appBarReleaseFailed = false;
            suppressWorkAreaEventsUntil =
                Date.now() + (getTiming().SUPPRESS_WORK_AREA_COOLDOWN_MS || 1000);
            return true;
        } catch (error) {
            // The release outcome is unknown — a registration may survive.
            // Keep the registered flag truthful and remember to do a full
            // unregister+register before the next dock action.
            appBarReleaseFailed = true;
            console.error('AppBar Unregister Error:', error);
            return false;
        }
    }

    async function runDockAttempt() {
        const mainWindow = getMainWindow();
        const constants = getConstants();
        const currentSettings = getSettings();

        if (!mainWindow) {
            console.error('[dock] Cannot dock because mainWindow is not available');
            return false;
        }

        try {
            const display = screenApi.getDisplayMatching(mainWindow.getBounds());
            const dockWidth = clampDockWidth(currentSettings.dockWidth, constants);
            const side = currentSettings.dockSide || 'right';

            console.log(
                `[dock] Registering AppBar: side=${side}, width=${dockWidth}, ` +
                    `display=${display.id}, workArea=${JSON.stringify(display.workArea)}, bounds=${JSON.stringify(display.bounds)}`
            );

            const approvedBounds = await registerAppBar(side, dockWidth, display);

            if (approvedBounds) {
                dockState.isDocked = true;
                appBarDisplayId = display.id;

                mainWindow.setMinimumSize(
                    constants.MIN_DOCK_WIDTH_PX || 200,
                    constants.MIN_DOCK_HEIGHT || 100
                );
                applyApprovedAppBarBounds(approvedBounds, display);

                mainWindow.setAlwaysOnTop(true, constants.ALWAYS_ON_TOP_LEVEL || 'screen-saver');
                mainWindow.setResizable(false);
                onCaptureProtection?.();
                console.log(
                    `[dock] Docked successfully: approvedBounds=${JSON.stringify(approvedBounds)}`
                );
                return true;
            }

            await forceReleaseWindowsAppBar();
            console.error('[dock] AppBar registration returned no approved bounds');
            dialogApi.showErrorBox(
                'Dock Mode Failed',
                'Could not register the window as an AppBar.\n\nThis may be due to:\n' +
                    '- Windows Explorer not responding\n' +
                    '- Insufficient permissions\n' +
                    '- Another application blocking the dock position\n\n' +
                    'Please try again or restart the application.'
            );
            return false;
        } catch (error) {
            await forceReleaseWindowsAppBar();
            dockState.isDocked = false;
            onCaptureProtection?.();
            console.error('Dock attempt failed:', error);
            dialogApi.showErrorBox(
                'Dock Mode Error',
                `An unexpected error occurred while trying to dock:\n${error.message}`
            );
            return false;
        }
    }

    async function exitDockMode() {
        const mainWindow = getMainWindow();
        const constants = getConstants();
        const currentSettings = getSettings();

        if (!mainWindow) {
            console.error('[dock] Cannot undock because mainWindow is not available');
            return false;
        }

        try {
            console.log('[dock] Releasing AppBar');
            const released = await forceReleaseWindowsAppBar();
            if (!released) {
                throw new Error('Windows did not release the registered AppBar');
            }
            dockState.isDocked = false;
            onCaptureProtection?.();

            const display = screenApi.getDisplayMatching(mainWindow.getBounds());
            const minWidth = constants.MIN_FLOATING_WIDTH;
            const minHeight = constants.MIN_FLOATING_HEIGHT;
            const bounds = getFloatingBounds(display.workArea, currentSettings, constants);
            console.log(
                `Undocking: setting size to ${bounds.width}x${bounds.height} (min: ${minWidth}x${minHeight})`
            );

            mainWindow.setMinimumSize(minWidth, minHeight);
            mainWindow.setBounds(bounds);
            mainWindow.setAlwaysOnTop(
                currentSettings.floatingAlwaysOnTop,
                constants.ALWAYS_ON_TOP_LEVEL || 'screen-saver'
            );
            mainWindow.setResizable(true);

            console.log(`Undock complete: window bounds are`, mainWindow.getBounds());
            return true;
        } catch (error) {
            console.error('Exit dock mode failed:', error);
            return false;
        }
    }

    async function repositionDockedAppBar(reason) {
        const mainWindow = getMainWindow();
        const constants = getConstants();
        const currentSettings = getSettings();
        if (!mainWindow || !dockState.isDocked) return false;

        const display = getDockDisplay();
        const side = currentSettings.dockSide === 'left' ? 'left' : 'right';
        const width = clampDockWidth(currentSettings.dockWidth, constants);

        console.log(`Repositioning AppBar (${reason}) to ${side}, width ${width}`);
        const approvedBounds = appBarRegistered && !appBarReleaseFailed
            ? await setAppBarPosition(side, width, display)
            : await registerAppBar(side, width, display);
        if (!approvedBounds) return false;

        appBarDisplayId = display.id;
        applyApprovedAppBarBounds(approvedBounds, display);
        return true;
    }

    function isAppBarRegistered() {
        return appBarRegistered;
    }

    function shouldSuppressWorkAreaEvents() {
        return Date.now() <= suppressWorkAreaEventsUntil;
    }

    function getDockState() {
        return dockState;
    }

    return {
        dockState,
        exitDockMode,
        forceReleaseWindowsAppBar,
        getDockState,
        isAppBarRegistered,
        repositionDockedAppBar,
        runDockAttempt,
        shouldSuppressWorkAreaEvents,
    };
}

function resolveAppBarScriptPath(projectRoot) {
    return path.join(projectRoot, 'src/scripts/appbar.ps1');
}

module.exports = {
    createDockService,
    resolveAppBarScriptPath,
};
