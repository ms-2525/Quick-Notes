const assert = require('node:assert/strict');
const test = require('node:test');
const { createDockService } = require('../src/main/dock-service.js');

test('dock service initializes floating defaults from settings', () => {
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

    service.syncDockStateDefaults({
        dockSide: 'left',
        dockWidth: 400,
        floatingAlwaysOnTop: false,
    });

    const dockState = service.getDockState();
    assert.equal(dockState.dockSide, 'left');
    assert.equal(dockState.dockWidth, 400);
    assert.equal(dockState.floatingAlwaysOnTop, false);
    assert.equal(dockState.isDocked, false);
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