const assert = require('node:assert/strict');
const test = require('node:test');
const { createDockService } = require('../src/main/dock-service.js');

test('dock service starts floating with a runtime-flags-only dock state', () => {
    const service = createDockService({
        getMainWindow: () => null,
        getSettings: () => ({
            dockSide: 'left',
            dockWidth: 400,
            floatingAlwaysOnTop: false,
        }),
        getConstants: () => ({
            DEFAULT_SETTINGS: { dockSide: 'right', dockWidth: 320 },
            TIMING: {},
        }),
        screenApi: {},
        dialogApi: { showErrorBox() {} },
        scriptPath: 'C:/fake/appbar.ps1',
        onCaptureProtection: () => {},
    });

    const dockState = service.getDockState();
    // Runtime flags only: side/width/pin live in settings and are composed
    // at the IPC boundary — the bag must not grow a second settings copy.
    assert.equal(dockState.isDocked, false);
    assert.equal(dockState.captureProtectionEnabled, false);
    assert.equal('dockSide' in dockState, false);
    assert.equal('dockWidth' in dockState, false);
    assert.equal('floatingAlwaysOnTop' in dockState, false);
    assert.equal(service.isAppBarRegistered(), false);
    assert.equal(service.shouldSuppressWorkAreaEvents(), false);
});

test('runDockAttempt fails gracefully without a main window', async () => {
    const service = createDockService({
        getMainWindow: () => null,
        getSettings: () => ({ dockSide: 'right', dockWidth: 320 }),
        getConstants: () => ({ TIMING: {}, MIN_DOCK_WIDTH_PX: 200 }),
        screenApi: {},
        dialogApi: { showErrorBox() {} },
        scriptPath: 'C:/fake/appbar.ps1',
    });

    assert.equal(await service.runDockAttempt(), false);
    assert.equal(await service.exitDockMode(), false);
});

const DISPLAY = {
    id: 1,
    scaleFactor: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
};

/**
 * Dock service wired to fakes: a window double, one display and an injectable
 * PowerShell runner. `respond(action, attempt)` scripts the script output per
 * AppBar action ('register' | 'setpos' | 'unregister'); `attempt` counts how
 * many times that action has run.
 */
function createDockHarness({ respond } = {}) {
    const actions = [];
    const win = {
        bounds: { x: 100, y: 100, width: 360, height: 500 },
        getBounds() {
            return { ...win.bounds };
        },
        setBounds(next) {
            win.bounds = { ...next };
        },
        getNativeWindowHandle() {
            const buffer = Buffer.alloc(8);
            buffer.writeBigUInt64LE(0x1234n, 0);
            return buffer;
        },
        setMinimumSize() {},
        setAlwaysOnTop() {},
        setResizable() {},
    };
    const service = createDockService({
        getMainWindow: () => win,
        getSettings: () => ({ dockSide: 'right', dockWidth: 320 }),
        getConstants: () => ({
            TIMING: {},
            MIN_DOCK_WIDTH_PX: 200,
            MAX_DOCK_WIDTH: 900,
            DEFAULT_DOCK_WIDTH: 320,
            ALWAYS_ON_TOP_LEVEL: 'screen-saver',
        }),
        screenApi: {
            getDisplayMatching: () => DISPLAY,
            getAllDisplays: () => [DISPLAY],
        },
        dialogApi: { showErrorBox() {} },
        scriptPath: 'C:/fake/appbar.ps1',
        executeCommand: async (_scriptPath, args) => {
            const action = args[1];
            actions.push(action);
            const attempt = actions.filter((entry) => entry === action).length;
            return respond ? respond(action, attempt) : 'Success|1600|0|1920|1040';
        },
    });
    return { service, win, actions };
}

test('a register after a failed release performs a full unregister+register, never a setpos', async () => {
    const { service, actions } = createDockHarness({
        respond: (action, attempt) => {
            if (action === 'unregister' && attempt === 1) {
                // The shell refuses the release (timeout / Explorer hiccup):
                // Windows may still hold the registration.
                return 'Error: RPC timed out';
            }
            return 'Success|1600|0|1920|1040';
        },
    });

    assert.equal(await service.runDockAttempt(), true, 'first dock registers');
    assert.deepEqual(actions, ['register']);

    assert.equal(await service.forceReleaseWindowsAppBar(), false, 'the release fails');
    assert.equal(
        service.isAppBarRegistered(),
        true,
        'a failed release keeps the flag truthful — a registration may survive'
    );

    // Re-docking must redo the full dance: a setpos here could act on a
    // pairing the shell no longer tracks.
    assert.equal(await service.runDockAttempt(), true, 're-dock recovers');
    assert.deepEqual(actions, ['register', 'unregister', 'unregister', 'register']);
    assert.equal(actions.includes('setpos'), false, 'no setpos against a possibly-stale AppBar');
});