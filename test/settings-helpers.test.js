const assert = require('node:assert/strict');
const test = require('node:test');
const {
    createSettingsController,
    formatBackupStatus,
    formatCleanupImagesResult,
    pickSettings,
    settingsHaveChanges,
} = require('../src/renderer/settings-helpers.js');

const baseSettings = {
    transparency: 8,
    dockWidth: 320,
    dockSide: 'right',
    floatingAlwaysOnTop: true,
    fontSize: 14,
    defaultFontSize: 14,
    fontColor: '#e8e8f0',
    defaultWindowWidth: 360,
    defaultWindowHeight: 500,
    typewriterMode: false,
    hideDockedFromScreenShare: true,
};

test('settingsHaveChanges detects meaningful differences only', () => {
    assert.equal(settingsHaveChanges(baseSettings, { ...baseSettings }), false);
    assert.equal(settingsHaveChanges(baseSettings, { ...baseSettings, fontSize: 16 }), true);
});

test('pickSettings returns only known setting keys', () => {
    assert.deepEqual(
        pickSettings({ fontSize: 18, extra: true, transparency: 10 }),
        { fontSize: 18, transparency: 10 }
    );
});

test('formatCleanupImagesResult matches prior user-visible messages', () => {
    assert.deepEqual(formatCleanupImagesResult({ success: true, deleted: 0, total: 3 }), {
        text: 'No orphaned images found. All images are in use.',
        kind: 'info',
    });
    assert.deepEqual(formatCleanupImagesResult({ success: true, deleted: 2, total: 5 }), {
        text: 'Cleaned up 2 orphaned images out of 5 total.',
        kind: 'success',
    });
    assert.deepEqual(formatCleanupImagesResult({ success: true, deleted: 1, total: 1 }), {
        text: 'Cleaned up 1 orphaned image out of 1 total.',
        kind: 'success',
    });
    assert.equal(formatCleanupImagesResult({ success: false, error: 'disk' }).kind, 'error');
});

test('formatBackupStatus describes latest complete backup for Settings', () => {
    assert.deepEqual(formatBackupStatus({ success: true, hasBackup: false }), {
        text: 'No complete backup yet',
        kind: 'info',
    });
    assert.deepEqual(
        formatBackupStatus({ success: true, hasBackup: true, date: '2026-07-24', count: 3 }),
        { text: '2026-07-24 · 3 notes', kind: 'success' }
    );
    assert.deepEqual(
        formatBackupStatus({ success: true, hasBackup: true, date: '2026-07-24', count: 1 }),
        { text: '2026-07-24 · 1 note', kind: 'success' }
    );
    assert.equal(formatBackupStatus({ success: false, error: 'disk' }).kind, 'error');
});

test('createSettingsController update persists via remote and applies layout', async () => {
    let settings = { ...baseSettings };
    let remoteCalls = 0;
    let layoutCalls = 0;

    const controller = createSettingsController({
        getDom: () => ({}),
        getSettings: () => settings,
        setSettings: next => {
            settings = next;
        },
        isDocked: () => false,
        normalizeSettings: value => value,
        clampNumber: (v, min, max) => Math.min(max, Math.max(min, v)),
        transparencyLimits: { min: 0, max: 90 },
        minFloatingWidth: 240,
        minFloatingHeight: 200,
        updateSettingsRemote: async partial => {
            remoteCalls += 1;
            return { settings: { ...settings, ...partial } };
        },
        applyDockLayout: () => {
            layoutCalls += 1;
        },
        getCurrentNote: () => null,
        saveCurrentNote: async () => {},
        openDataFolder: async () => {},
        cleanupImages: async () => ({ success: true, deleted: 0, total: 0 }),
        getDataPath: async () => ({ dataPath: 'C:\\data' }),
        hasGetDataPath: () => true,
    });

    // Spy applyToUi by calling update; empty dom is fine for applyToUi fields
    await controller.update({ fontSize: 18 });
    assert.equal(remoteCalls, 1);
    assert.equal(settings.fontSize, 18);
    assert.equal(layoutCalls, 1);

    // No-op when unchanged still refreshes UI path (no remote)
    await controller.update({ fontSize: 18 });
    assert.equal(remoteCalls, 1);
});

test('createSettingsController update saves current note when font changes', async () => {
    let settings = { ...baseSettings };
    let saved = 0;
    const controller = createSettingsController({
        getDom: () => ({}),
        getSettings: () => settings,
        setSettings: next => {
            settings = next;
        },
        isDocked: () => false,
        normalizeSettings: value => value,
        clampNumber: (v, min, max) => Math.min(max, Math.max(min, v)),
        transparencyLimits: { min: 0, max: 90 },
        minFloatingWidth: 240,
        minFloatingHeight: 200,
        updateSettingsRemote: async partial => ({ settings: { ...settings, ...partial } }),
        applyDockLayout: () => {},
        getCurrentNote: () => ({ id: 1 }),
        saveCurrentNote: async () => {
            saved += 1;
        },
        openDataFolder: async () => {},
        cleanupImages: async () => ({ success: true, deleted: 0, total: 0 }),
        getDataPath: async () => null,
        hasGetDataPath: () => false,
    });

    await controller.update({ fontColor: '#ffffff' });
    assert.equal(saved, 1);
    await controller.update({ dockWidth: 400 });
    assert.equal(saved, 1);
});

test('createSettingsController reports a failed font-change note save without rejecting', async () => {
    let settings = { ...baseSettings };
    const failures = [];
    const controller = createSettingsController({
        getDom: () => ({}),
        getSettings: () => settings,
        setSettings: next => {
            settings = next;
        },
        isDocked: () => false,
        normalizeSettings: value => value,
        clampNumber: (v, min, max) => Math.min(max, Math.max(min, v)),
        transparencyLimits: { min: 0, max: 90 },
        minFloatingWidth: 240,
        minFloatingHeight: 200,
        updateSettingsRemote: async partial => ({ settings: { ...settings, ...partial } }),
        applyDockLayout: () => {},
        getCurrentNote: () => ({ id: 1 }),
        saveCurrentNote: async () => {
            throw new Error('simulated locked note');
        },
        openDataFolder: async () => {},
        cleanupImages: async () => ({ success: true, deleted: 0, total: 0 }),
        getDataPath: async () => null,
        hasGetDataPath: () => false,
        onNoteSaveError: error => failures.push(error.message),
    });

    await controller.update({ fontSize: 19 });
    assert.deepEqual(failures, ['simulated locked note']);
    assert.equal(settings.fontSize, 19);
});

test('createSettingsController keeps prior settings when remote save fails', async () => {
    let settings = { ...baseSettings };
    let errors = 0;
    const controller = createSettingsController({
        getDom: () => ({}),
        getSettings: () => settings,
        setSettings: next => {
            settings = next;
        },
        isDocked: () => false,
        normalizeSettings: value => value,
        clampNumber: (v, min, max) => Math.min(max, Math.max(min, v)),
        transparencyLimits: { min: 0, max: 90 },
        minFloatingWidth: 240,
        minFloatingHeight: 200,
        updateSettingsRemote: async () => {
            throw new Error('Could not save settings to disk');
        },
        applyDockLayout: () => {},
        getCurrentNote: () => null,
        saveCurrentNote: async () => {},
        openDataFolder: async () => {},
        cleanupImages: async () => ({ success: true, deleted: 0, total: 0 }),
        getDataPath: async () => null,
        hasGetDataPath: () => false,
        onUpdateError: () => {
            errors += 1;
        },
    });

    await controller.update({ fontSize: 22 });
    assert.equal(errors, 1);
    assert.equal(settings.fontSize, baseSettings.fontSize);
});

test('settingsHaveChanges detects peek collapsed style changes', () => {
    const withStyle = { ...baseSettings, peekStyle: 'strip' };
    assert.equal(settingsHaveChanges(withStyle, { ...withStyle, peekStyle: 'icon' }), true);
    assert.equal(settingsHaveChanges(withStyle, { ...withStyle, peekStyle: 'strip' }), false);
});

/** Minimal classList double for applyToUi assertions in Node. */
function makeClassList(set) {
    return {
        toggle(name, force) {
            const on = force === undefined ? !set.has(name) : Boolean(force);
            if (on) set.add(name);
            else set.delete(name);
        },
    };
}

test('applyToUi mirrors the peek collapsed style onto the select and app', () => {
    const appClasses = new Set();
    const peekStyleSelect = { value: '' };
    let settings = { ...baseSettings, peekStyle: 'icon' };
    const controller = createSettingsController({
        getDom: () => ({ app: { classList: makeClassList(appClasses) }, peekStyleSelect }),
        getSettings: () => settings,
        setSettings: next => {
            settings = next;
        },
        isDocked: () => false,
        normalizeSettings: value => value,
        clampNumber: (v, min, max) => Math.min(max, Math.max(min, v)),
        transparencyLimits: { min: 0, max: 100 },
        minFloatingWidth: 240,
        minFloatingHeight: 200,
    });

    controller.applyToUi();
    assert.equal(peekStyleSelect.value, 'icon');
    assert.equal(appClasses.has('peek-style-icon'), true);

    settings = { ...settings, peekStyle: 'strip' };
    controller.applyToUi();
    assert.equal(peekStyleSelect.value, 'strip');
    assert.equal(appClasses.has('peek-style-icon'), false);
});
