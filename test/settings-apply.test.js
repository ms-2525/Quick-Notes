const test = require('node:test');
const assert = require('node:assert/strict');
const { CONSTANTS, normalizeSettings } = require('../src/constants.js');
const {
    createSettingsApplier,
    SETTINGS_ERRORS,
} = require('../src/main/settings-apply.js');

/**
 * Fake harness: records every applied step in `calls` so tests can assert
 * the exact pipeline order and the rollback behaviour without Electron.
 */
function createHarness({
    initialSettings = normalizeSettings({}),
    docked = false,
    persistFails = false,
    repositionFails = false,
} = {}) {
    let currentSettings = initialSettings;
    const dockState = { isDocked: docked, captureProtectionEnabled: false };
    const calls = [];

    const applier = createSettingsApplier({
        getSettings: () => currentSettings,
        setSettings: next => {
            calls.push(['setSettings', next]);
            currentSettings = next;
        },
        normalizeSettings,
        persistSettings: settings => {
            calls.push(['persistSettings', settings]);
            return !persistFails;
        },
        dockState,
        applyAlwaysOnTop: () => calls.push(['applyAlwaysOnTop']),
        repositionDockedAppBar: reason => {
            calls.push(['repositionDockedAppBar', reason]);
            return Promise.resolve(!repositionFails);
        },
        applyCaptureProtection: () => calls.push(['applyCaptureProtection']),
        setPeekMode: () => calls.push(['setPeekMode']),
        syncPeekPointerPolling: () => calls.push(['syncPeekPointerPolling']),
    });

    return { applier, dockState, calls, getSettings: () => currentSettings };
}

test('a floating settings change runs the full pipeline in order', async () => {
    const h = createHarness({
        initialSettings: normalizeSettings({ floatingAlwaysOnTop: true }),
    });

    const result = await h.applier.applySettings({ peekMode: true });

    assert.deepEqual(h.calls.map(call => call[0]), [
        'setSettings',
        'applyAlwaysOnTop',
        'applyCaptureProtection',
        'persistSettings',
        'setPeekMode',
        'syncPeekPointerPolling',
    ]);
    assert.equal(result.settings.peekMode, true);
    // The returned settings are the live ones the services now read.
    assert.equal(h.getSettings(), result.settings);
    assert.equal(result.dockState, h.dockState);
});

test('partial settings merge with the live settings and are normalized', async () => {
    const h = createHarness({
        initialSettings: normalizeSettings({ dockSide: 'right', dockWidth: 320 }),
    });

    const result = await h.applier.applySettings({ dockWidth: 10, transparency: 500 });

    // Real normalizer rules apply: clamp + coerce + keep untouched values.
    assert.equal(result.settings.dockWidth, CONSTANTS.MIN_DOCK_WIDTH_PX);
    assert.equal(result.settings.dockSide, 'right');
    assert.equal(result.settings.transparency, 100);
    const persisted = h.calls.find(call => call[0] === 'persistSettings');
    assert.equal(persisted[1], result.settings);
});

test('undocked geometry changes never touch the dock queue', async () => {
    const h = createHarness({
        docked: false,
        initialSettings: normalizeSettings({ dockSide: 'right', dockWidth: 320 }),
    });

    await h.applier.applySettings({ dockSide: 'left' });

    assert.equal(h.calls.some(call => call[0] === 'repositionDockedAppBar'), false);
    assert.equal(h.getSettings().dockSide, 'left');
});

test('a docked geometry change repositions the AppBar and persists', async () => {
    const h = createHarness({
        docked: true,
        initialSettings: normalizeSettings({ dockSide: 'right', dockWidth: 320 }),
    });

    const result = await h.applier.applySettings({ dockWidth: 450 });

    assert.deepEqual(
        h.calls.filter(call => call[0] === 'repositionDockedAppBar').map(call => call[1]),
        ['dock settings changed']
    );
    assert.equal(result.settings.dockWidth, 450);
    assert.equal(h.getSettings().dockWidth, 450);
});

test('a failed dock reposition rolls back and repositions the AppBar back', async () => {
    const h = createHarness({
        docked: true,
        repositionFails: true,
        initialSettings: normalizeSettings({ dockSide: 'right', dockWidth: 320 }),
    });
    const previous = h.getSettings();

    await assert.rejects(
        () => h.applier.applySettings({ dockSide: 'left' }),
        { message: SETTINGS_ERRORS.dockApply }
    );

    // The exact previous settings reference is restored (memory === disk).
    assert.equal(h.getSettings(), previous);
    assert.deepEqual(
        h.calls.filter(call => call[0] === 'repositionDockedAppBar').map(call => call[1]),
        ['dock settings changed', 'restore previous dock settings']
    );
    assert.equal(h.calls.some(call => call[0] === 'persistSettings'), false);
    assert.equal(h.calls.some(call => call[0] === 'setPeekMode'), false);
    // While docked the pin is owned by the AppBar — never re-applied here.
    assert.equal(h.calls.some(call => call[0] === 'applyAlwaysOnTop'), false);
    // Capture protection is re-derived from the restored settings.
    assert.equal(h.calls.filter(call => call[0] === 'applyCaptureProtection').length, 2);
});

test('a failed persist rolls back pin and capture and throws the disk error', async () => {
    const h = createHarness({
        docked: false,
        persistFails: true,
        initialSettings: normalizeSettings({ floatingAlwaysOnTop: false }),
    });
    const previous = h.getSettings();

    await assert.rejects(
        () => h.applier.applySettings({ floatingAlwaysOnTop: true }),
        { message: SETTINGS_ERRORS.persist }
    );

    assert.equal(h.getSettings(), previous);
    assert.equal(h.getSettings().floatingAlwaysOnTop, false);
    // Pin applied for the merged settings, then re-applied for the rollback.
    assert.equal(h.calls.filter(call => call[0] === 'applyAlwaysOnTop').length, 2);
    assert.equal(h.calls.filter(call => call[0] === 'applyCaptureProtection').length, 2);
    // Peek is never touched on a failed persist.
    assert.equal(h.calls.some(call => call[0] === 'setPeekMode'), false);
    assert.equal(h.calls.some(call => call[0] === 'syncPeekPointerPolling'), false);
});

test('a failed persist while docked never re-applies the floating pin', async () => {
    const h = createHarness({ docked: true, persistFails: true });
    const previous = h.getSettings();

    await assert.rejects(
        () => h.applier.applySettings({ transparency: 80 }),
        { message: SETTINGS_ERRORS.persist }
    );

    assert.equal(h.getSettings(), previous);
    assert.equal(h.calls.some(call => call[0] === 'applyAlwaysOnTop'), false);
    assert.equal(h.calls.filter(call => call[0] === 'applyCaptureProtection').length, 2);
});

test('unchanged dock geometry while docked skips the reposition', async () => {
    const h = createHarness({
        docked: true,
        initialSettings: normalizeSettings({ dockWidth: 320 }),
    });

    await h.applier.applySettings({ transparency: 80 });

    assert.equal(h.calls.some(call => call[0] === 'repositionDockedAppBar'), false);
    assert.equal(h.getSettings().transparency, 80);
});

