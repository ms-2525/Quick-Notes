/**
 * Pure decision logic for the "Reset Window Size" action (titlebar button,
 * bottom-bar button and Ctrl+Shift+R all share this).
 *
 * Behaviour contract:
 * - The first press — or any press after `snapWindowMs` of inactivity —
 *   resizes the window to the configured default size at its CURRENT
 *   position and restarts the screen-position cycle from the beginning.
 * - Presses within `snapWindowMs` of the previous press cycle the window
 *   through RESET_SIZE_POSITIONS in order, wrapping back to 'center'.
 *
 * Keeping this logic pure keeps app.js a thin DOM layer and lets the unit
 * suite pin the exact press sequence, including the restart-after-pause rule.
 */

const RESET_SIZE_POSITIONS = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];

/**
 * Resolves one press of the reset-size action.
 *
 * @param {object} input
 * @param {number} input.now - Current timestamp (ms).
 * @param {number} input.lastResetTime - Timestamp of the previous press (0 = never pressed).
 * @param {number} input.snapIndex - Cycle index carried over from previous presses.
 * @param {number} input.snapWindowMs - Inactivity window that starts a new cycle.
 * @returns {{ position: string, lastResetTime: number, snapIndex: number }}
 *     `position` is sent to the resize-window IPC; the other two values are
 *     the new state the caller must store.
 */
function resolveResetSizePress({ now, lastResetTime, snapIndex, snapWindowMs }) {
    if (now - lastResetTime > snapWindowMs) {
        // Fresh press: resize in place and restart the position cycle.
        return { position: 'current', lastResetTime: now, snapIndex: 0 };
    }
    return {
        position: RESET_SIZE_POSITIONS[snapIndex % RESET_SIZE_POSITIONS.length],
        lastResetTime: now,
        snapIndex: (snapIndex + 1) % RESET_SIZE_POSITIONS.length,
    };
}

module.exports = { RESET_SIZE_POSITIONS, resolveResetSizePress };
