const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlwaysOnTopService } = require('../src/main/always-on-top-service.js');

const CONSTANTS = {
    ALWAYS_ON_TOP_LEVEL: 'screen-saver',
    TIMING: { ALWAYS_ON_TOP_REASSERT_DELAY_MS: 10 },
};

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Minimal BrowserWindow double covering everything the service touches. */
function fakeWindow({ minimized = false } = {}) {
    const calls = [];
    const win = {
        minimized,
        destroyed: false,
        isDestroyed: () => win.destroyed,
        isMinimized: () => win.minimized,
        setAlwaysOnTop: (flag, level) => calls.push({ flag, level }),
    };
    return { win, calls };
}

function makeService({ pinned = true, docked = false, minimized = false } = {}) {
    const { win, calls } = fakeWindow({ minimized });
    // Mutable fakes so tests can model "setting changed" / "dock engaged"
    // after the service was created — mirroring the real update flow.
    const settings = { floatingAlwaysOnTop: pinned };
    const flags = { docked };
    const service = createAlwaysOnTopService({
        getWindow: () => win,
        getSettings: () => settings,
        isDocked: () => flags.docked,
        getConstants: () => CONSTANTS,
    });
    return { win, calls, service, settings, flags };
}

test('apply pins with the strong topmost level', () => {
    const { service, calls } = makeService();
    service.apply();
    assert.deepEqual(calls, [{ flag: true, level: 'screen-saver' }]);
});

test('apply unpins when the setting is off', () => {
    const { service, calls } = makeService({ pinned: false });
    service.apply();
    assert.deepEqual(calls, [{ flag: false, level: 'screen-saver' }]);
});

test('blur re-claims the topmost seat after the grace delay', async () => {
    const { service, calls } = makeService();
    service.handleWindowBlur();
    assert.equal(calls.length, 0, 'not re-asserted before the delay');
    await sleep(40);
    assert.deepEqual(calls, [{ flag: true, level: 'screen-saver' }]);
});

test('blur does nothing when the pin is off', async () => {
    const { service, calls } = makeService({ pinned: false });
    service.handleWindowBlur();
    await sleep(40);
    assert.deepEqual(calls, []);
});

test('blur does nothing while docked (AppBar owns the z-order)', async () => {
    const { service, calls } = makeService({ docked: true });
    service.handleWindowBlur();
    await sleep(40);
    assert.deepEqual(calls, []);
});

test('blur does nothing while minimized', async () => {
    const { service, calls } = makeService({ minimized: true });
    service.handleWindowBlur();
    await sleep(40);
    assert.deepEqual(calls, []);
});

test('focus re-claims the seat immediately and cancels the pending blur re-assert', async () => {
    const { service, calls } = makeService();
    service.handleWindowBlur();
    service.handleWindowFocus();
    assert.deepEqual(calls, [{ flag: true, level: 'screen-saver' }]);
    await sleep(40);
    assert.equal(calls.length, 1, 'the delayed blur re-assert must have been cancelled');
});

test('restore re-claims the seat immediately', () => {
    const { service, calls } = makeService();
    service.handleWindowRestore();
    assert.deepEqual(calls, [{ flag: true, level: 'screen-saver' }]);
});

test('focus does not pin when the setting is off', () => {
    const { service, calls } = makeService({ pinned: false });
    service.handleWindowFocus();
    assert.deepEqual(calls, []);
});

test('a destroyed window is safe when the blur timer fires', async () => {
    const { win, service, calls } = makeService();
    service.handleWindowBlur();
    win.destroyed = true;
    await sleep(40);
    assert.deepEqual(calls, []);
});

test('a missing window is safe for apply and blur', async () => {
    const service = createAlwaysOnTopService({
        getWindow: () => null,
        getSettings: () => ({ floatingAlwaysOnTop: true }),
        isDocked: () => false,
        getConstants: () => CONSTANTS,
    });
    assert.doesNotThrow(() => service.apply());
    assert.doesNotThrow(() => service.handleWindowBlur());
    await sleep(40);
});

test('dispose cancels a pending blur re-assert', async () => {
    const { service, calls } = makeService();
    service.handleWindowBlur();
    service.dispose();
    await sleep(40);
    assert.deepEqual(calls, []);
});