const test = require('node:test');
const assert = require('node:assert/strict');
const {
    CONSTANTS,
    normalizeSettings
} = require('../src/constants.js');

test('normalizeSettings returns defaults for missing input', () => {
    assert.deepEqual(normalizeSettings(), CONSTANTS.DEFAULT_SETTINGS);
});

test('constants expose timing retention and layout limits used by the app', () => {
    assert.equal(CONSTANTS.TIMING.SAVE_DEBOUNCE_MS, 1500);
    assert.equal(CONSTANTS.TIMING.FORCE_CLOSE_MS, 8000);
    assert.equal(CONSTANTS.TRASH_RETENTION_DAYS, 35);
    assert.equal(CONSTANTS.BACKUP_RETENTION_DAYS, 10);
    assert.equal(CONSTANTS.MAX_NOTE_TITLE_LENGTH, 120);
    assert.equal(CONSTANTS.DOCK_SPLIT.MIN_EDITOR_PX, 90);
    assert.equal(CONSTANTS.MAX_IMAGE_BYTES, 10 * 1024 * 1024);
});

test('normalizeSettings clamps values and preserves window coordinates', () => {
    const settings = normalizeSettings({
        transparency: 500,
        dockWidth: 10,
        dockSide: 'invalid',
        fontSize: 100,
        defaultFontSize: 1,
        defaultWindowWidth: 1,
        defaultWindowHeight: 5000,
        floatingAlwaysOnTop: false,
        typewriterMode: true,
        hideDockedFromScreenShare: false,
        windowX: 123,
        windowY: 456
    });

    assert.equal(settings.transparency, 100);
    assert.equal(settings.dockWidth, CONSTANTS.MIN_DOCK_WIDTH_PX);
    assert.equal(settings.dockSide, 'right');
    assert.equal(settings.fontSize, 32);
    assert.equal(settings.defaultFontSize, 10);
    assert.equal(settings.defaultWindowWidth, CONSTANTS.MIN_FLOATING_WIDTH);
    assert.equal(settings.defaultWindowHeight, 2000);
    assert.equal(settings.floatingAlwaysOnTop, false);
    assert.equal(settings.typewriterMode, true);
    assert.equal(settings.hideDockedFromScreenShare, false);
    assert.equal(settings.windowX, 123);
    assert.equal(settings.windowY, 456);
});

test('normalizeSettings coerces the peek collapsed style to strip or icon', () => {
    assert.equal(CONSTANTS.DEFAULT_SETTINGS.peekStyle, 'strip');
    assert.equal(normalizeSettings({ peekStyle: 'icon' }).peekStyle, 'icon');
    assert.equal(normalizeSettings({ peekStyle: 'strip' }).peekStyle, 'strip');
    assert.equal(normalizeSettings({ peekStyle: 'diamond' }).peekStyle, 'strip');
    assert.equal(normalizeSettings({}).peekStyle, 'strip');
});
