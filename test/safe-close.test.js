const assert = require('node:assert/strict');
const test = require('node:test');
const { createSafeCloseController } = require('../src/main/safe-close.js');

function createHarness(overrides = {}) {
    const events = [];
    let timerId = 0;
    const timers = new Map();

    const controller = createSafeCloseController({
        forceCloseTimeoutMs: overrides.forceCloseTimeoutMs ?? 100,
        requestPrepareForClose: () => events.push('prepare'),
        performCleanup: async () => {
            events.push('cleanup');
            if (overrides.cleanupDelayMs) {
                await new Promise(resolve => setTimeout(resolve, overrides.cleanupDelayMs));
            }
            if (overrides.cleanupThrows) {
                throw new Error('cleanup failed');
            }
        },
        allowClose: () => events.push('allow-close'),
        setTimer: (fn, ms) => {
            const id = ++timerId;
            timers.set(id, { fn, ms });
            events.push(`timer-set:${ms}`);
            return id;
        },
        clearTimer: id => {
            if (timers.has(id)) {
                timers.delete(id);
                events.push('timer-cleared');
            }
        },
        onForceClose: () => events.push('force'),
    });

    return {
        controller,
        events,
        fireTimer() {
            const entries = [...timers.entries()];
            assert.ok(entries.length > 0, 'expected a force-close timer');
            const [id, { fn }] = entries[0];
            timers.delete(id);
            fn();
        },
        hasTimer() {
            return timers.size > 0;
        },
    };
}

test('first close requests prepare and does not close until close-ready', async () => {
    const h = createHarness();
    let prevented = false;

    h.controller.handleWindowClose(() => {
        prevented = true;
    });

    assert.equal(prevented, true);
    assert.deepEqual(h.events, ['prepare', 'timer-set:100']);
    assert.equal(h.controller.isWaitingForRenderer(), true);
    assert.equal(h.controller.isCloseReady(), false);

    h.controller.handleCloseReady();
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(h.controller.isCloseReady(), true);
    assert.equal(h.controller.isWaitingForRenderer(), false);
    assert.ok(h.events.includes('cleanup'));
    assert.ok(h.events.includes('allow-close'));
    assert.ok(h.events.includes('timer-cleared'));
    assert.ok(!h.events.includes('force'));
});

test('timeout force-closes after cleanup when renderer never answers', async () => {
    const h = createHarness({ forceCloseTimeoutMs: 50 });
    h.controller.handleWindowClose(() => {});

    h.fireTimer();
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(h.controller.isCloseReady(), true);
    assert.ok(h.events.includes('force'));
    assert.ok(h.events.includes('cleanup'));
    assert.ok(h.events.includes('allow-close'));
});

test('second close attempt while waiting force-closes', async () => {
    const h = createHarness();
    h.controller.handleWindowClose(() => {});
    assert.equal(h.controller.isWaitingForRenderer(), true);

    h.controller.handleWindowClose(() => {});
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(h.controller.isCloseReady(), true);
    assert.ok(h.events.includes('force'));
    assert.ok(h.events.includes('allow-close'));
    // Prepare only once on first attempt
    assert.equal(h.events.filter(e => e === 'prepare').length, 1);
});

test('close cancelled clears wait so the user can keep editing', () => {
    const h = createHarness();
    h.controller.handleWindowClose(() => {});
    assert.equal(h.controller.isWaitingForRenderer(), true);
    assert.equal(h.hasTimer(), true);

    h.controller.handleCloseCancelled();

    assert.equal(h.controller.isWaitingForRenderer(), false);
    assert.equal(h.controller.isCloseReady(), false);
    assert.equal(h.hasTimer(), false);
    assert.ok(!h.events.includes('allow-close'));
});

test('after cancel, a new close starts a fresh handshake', async () => {
    const h = createHarness();
    h.controller.handleWindowClose(() => {});
    h.controller.handleCloseCancelled();

    h.controller.handleWindowClose(() => {});
    assert.equal(h.events.filter(e => e === 'prepare').length, 2);
    assert.equal(h.controller.isWaitingForRenderer(), true);

    h.controller.handleCloseReady();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(h.controller.isCloseReady(), true);
    assert.ok(!h.events.includes('force'));
});

test('close-ready after already closed is a no-op', async () => {
    const h = createHarness();
    h.controller.handleWindowClose(() => {});
    h.controller.handleCloseReady();
    await new Promise(resolve => setTimeout(resolve, 0));

    const before = h.events.length;
    h.controller.handleCloseReady();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(h.events.length, before);
});

test('cleanup failure still allows close on force path', async () => {
    const h = createHarness({ cleanupThrows: true });
    h.controller.handleWindowClose(() => {});
    h.fireTimer();
    await new Promise(resolve => setTimeout(resolve, 0));

    assert.equal(h.controller.isCloseReady(), true);
    assert.ok(h.events.includes('force'));
    assert.ok(h.events.includes('allow-close'));
});
