/**
 * E2E: titlebar overflow (⋮) — the "never partially clipped" contract.
 *
 * Contract (src/renderer/titlebar-overflow.js + updateTitlebarOverflow in
 * src/app.js): every title-bar button is either FULLY visible or fully moved
 * into the ⋮ overflow menu. The collapse decision must fire BEFORE the
 * right-most window controls start sliding outside the visible title bar —
 * a partially hidden Close button is a bug, not a transition state.
 *
 * This spec sweeps the floating window from wide down to the 200px minimum,
 * one pixel at a time (and back up), and after every step asserts the
 * settled layout: the Close button's right edge stays inside the title bar.
 */
const { test, expect } = require('../helpers/fixtures');

// Sweep bounds: from a width where every button fits down to the floating
// minimum (MIN_FLOATING_WIDTH = 200 in src/constants.js) and back up.
const START_WIDTH = 480;
const MIN_WIDTH = 200;
const HEIGHT = 500;

/** Fractional-geometry epsilon: anything ≤ half a pixel is rounding noise. */
const CLIP_EPSILON_PX = 0.5;

/** In-page geometry snapshot of the title bar's right edge. */
function snapshot(page) {
    return page.evaluate(() => {
        const bar = document.getElementById('titlebar');
        const close = document.getElementById('close-btn');
        const overflowBtn = document.getElementById('titlebar-overflow-btn');
        const barRect = bar.getBoundingClientRect();
        const closeRect = close.getBoundingClientRect();
        return {
            innerWidth: window.innerWidth,
            barRight: barRect.right,
            closeRight: closeRect.right,
            overflowVisible: overflowBtn.classList.contains('is-visible'),
            collapsed: Array.from(bar.querySelectorAll('button.is-collapsed')).map(el => el.id),
            // Positive = the Close button sticks out past the title bar.
            clipPastBar: closeRect.right - barRect.right,
        };
    });
}

/**
 * Waits until the collapse decision stops changing across polls, then
 * returns the settled snapshot. The decision pipeline (ResizeObserver →
 * measure → apply classes) lands within a couple of animation frames.
 */
async function waitUntilSettled(page) {
    let previousKey = null;
    const deadline = Date.now() + 2_000;
    for (;;) {
        const snap = await snapshot(page);
        const key = `${snap.collapsed.join(',')}|${snap.overflowVisible ? 'v' : 'h'}`;
        if (key === previousKey) return snap;
        previousKey = key;
        if (Date.now() > deadline) return snap;
        await page.waitForTimeout(15);
    }
}

/** Resizes the floating window to `width` and returns the settled snapshot. */
async function settleAtWidth(page, width) {
    await page.evaluate(
        ({ w, h }) => window.electronAPI.resizeWindow({ width: w, height: h }),
        { w: width, h: HEIGHT }
    );
    return waitUntilSettled(page);
}

test.describe('Titlebar overflow clip guard', () => {
    test('Close button never clips while shrinking to the minimum floating width', async ({ session }) => {
        const { page } = session;

        // Start wide so every button is first measured at its standard
        // (non-compact) size — the same direction a user shrinks the window.
        const startSnap = await settleAtWidth(page, START_WIDTH);
        expect(startSnap.collapsed, 'everything fits at the start width').toEqual([]);

        const violations = [];
        let firstOverflowWidth = null;

        for (let width = START_WIDTH - 1; width >= MIN_WIDTH; width -= 1) {
            const snap = await settleAtWidth(page, width);
            if (firstOverflowWidth === null && snap.overflowVisible) {
                firstOverflowWidth = width;
            }
            if (snap.clipPastBar > CLIP_EPSILON_PX) {
                violations.push({ width, ...snap });
            }
        }

        // Surface the offending widths in the failure message for debugging.
        expect(
            violations.map(v => ({ width: v.width, clipPastBar: +v.clipPastBar.toFixed(2) })),
            'widths where the Close button is partially clipped'
        ).toEqual([]);

        // Sanity: the sweep actually exercised the overflow path.
        expect(firstOverflowWidth, '⋮ menu appeared somewhere in the sweep').not.toBeNull();
    });

    test('Close button never clips while growing back from the minimum width', async ({ session }) => {
        const { page } = session;

        await settleAtWidth(page, MIN_WIDTH);
        const violations = [];

        for (let width = MIN_WIDTH + 1; width <= START_WIDTH; width += 4) {
            const snap = await settleAtWidth(page, width);
            if (snap.clipPastBar > CLIP_EPSILON_PX) {
                violations.push({ width, clipPastBar: +snap.clipPastBar.toFixed(2) });
            }
        }

        expect(violations, 'widths where the Close button is partially clipped').toEqual([]);
    });
});
