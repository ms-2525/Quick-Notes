const assert = require('node:assert/strict');
const test = require('node:test');
const {
    RESET_SIZE_POSITIONS,
    resolveResetSizePress,
} = require('../src/renderer/reset-size.js');

const WINDOW_MS = 10_000;

/** Runs one press and folds the returned state forward, like app.js does. */
function press(state, now) {
    const result = resolveResetSizePress({
        now,
        lastResetTime: state.lastResetTime,
        snapIndex: state.snapIndex,
        snapWindowMs: WINDOW_MS,
    });
    return {
        position: result.position,
        state: { lastResetTime: result.lastResetTime, snapIndex: result.snapIndex },
    };
}

test('reset-size positions cycle in the documented order', () => {
    assert.deepEqual(RESET_SIZE_POSITIONS, [
        'center',
        'top-left',
        'top-right',
        'bottom-left',
        'bottom-right',
    ]);
});

test('a fresh press resizes in place and stores a clean cycle state', () => {
    const { position, state } = press({ lastResetTime: 0, snapIndex: 3 }, 100_000);
    assert.equal(position, 'current');
    assert.equal(state.snapIndex, 0);
    assert.equal(state.lastResetTime, 100_000);
});

test('presses within the window cycle every screen position, then wrap to center', () => {
    let state = { lastResetTime: 0, snapIndex: 0 };
    let now = 100_000;

    ({ state } = press(state, now)); // fresh press, cycle reset
    const seen = [];
    for (let i = 0; i < RESET_SIZE_POSITIONS.length + 1; i++) {
        now += 1_000; // always inside the 10s window
        const result = press(state, now);
        seen.push(result.position);
        state = result.state;
    }
    assert.deepEqual(seen, [...RESET_SIZE_POSITIONS, 'center']);
});

test('REGRESSION: a pause longer than the window restarts the cycle at center', () => {
    // Old bug: the cycle index survived the pause, so the next burst resumed
    // mid-sequence (e.g. jumped to 'top-right') instead of restarting.
    let state = { lastResetTime: 0, snapIndex: 0 };
    let now = 100_000;
    const step = () => {
        const result = press(state, now);
        state = result.state;
        return result.position;
    };

    assert.equal(step(), 'current');   // fresh press
    now += 1_000;
    assert.equal(step(), 'center');
    now += 1_000;
    assert.equal(step(), 'top-left');  // burst ends mid-cycle (index = 2)
    now += 20_000;                     // pause well beyond the 10s window
    assert.equal(step(), 'current');   // fresh press again
    now += 1_000;
    assert.equal(step(), 'center');    // must restart at center, NOT 'top-right'
});

test('a press exactly on the window boundary still belongs to the current cycle', () => {
    // Boundary rule: the restart branch uses a strict "older than" comparison.
    const result = resolveResetSizePress({
        now: 110_000,
        lastResetTime: 100_000,
        snapIndex: 0,
        snapWindowMs: WINDOW_MS,
    });
    assert.equal(result.position, 'center');
});
