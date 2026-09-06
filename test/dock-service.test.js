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