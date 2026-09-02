/**
 * E2E: window resize + dock (sidebar) mode.
 *
 * Covers the reported issue "resize does not work correctly when pressing it
 * multiple times":
 * - "Reset Window Size" pressed repeatedly cycles the screen positions in
 *   order through the real IPC path (the restart-after-pause rule is pinned
 *   by the unit tests in test/reset-size.test.js).
 * - The dock/sidebar toggle pressed through repeated dock/undock cycles
 *   always ends in a clean floating state: resizable again, default floating
 *   size restored, centered.
 * - Quick repeated dock clicks never corrupt the dock state.
 *
 * The dock tests drive the real Windows AppBar (appbar.ps1). Every test ends
 * undocked, and app exit releases the AppBar, so no registration is left on
 * the machine after a run.
 */
const { test, expect } = require('../helpers/fixtures');

const DOCK_TOGGLE_TIMEOUT = 20_000;
const DEFAULT_FLOATING_WIDTH = 360;
const DEFAULT_FLOATING_HEIGHT = 500;

/** Expected bounds for a window centered inside the work area. */
function expectedCenteredBounds(workArea, width, height) {
    return {
        x: workArea.x + Math.round((workArea.width - width) / 2),
        y: workArea.y + Math.round((workArea.height - height) / 2),
        width,
        height,
    };
}

/**
 * Polls until the window has fully settled into docked geometry, then returns
 * a fresh sample. The AppBar registration and the docked setBounds settle
 * asynchronously on Windows, so a one-shot read right after the toggle can
 * still observe the pre-dock size.
 */
async function pollDockedSettled(session, workArea, timeout) {
    await expect
        .poll(async () => {
            const geo = await session.getWindowGeometry();
            const touchesScreenEdge =
                Math.abs(geo.bounds.x - workArea.x) <= 2 ||
                Math.abs(geo.bounds.x + geo.bounds.width - (workArea.x + workArea.width)) <= 2;
            return {
                settled:
                    !geo.isResizable &&
                    Math.abs(geo.bounds.height - workArea.height) <= 2 &&
                    touchesScreenEdge,
            };
        }, { timeout, message: 'window settles into docked geometry' })
        .toEqual({ settled: true });
    return session.getWindowGeometry();
}

/** Polls until the floating geometry (default size) is fully restored, then returns a fresh sample. */
async function pollFloatingSettled(session, width, height, timeout) {
    await expect
        .poll(async () => {
            const geo = await session.getWindowGeometry();
            return { settled: geo.isResizable && geo.bounds.width === width && geo.bounds.height === height };
        }, { timeout, message: 'window settles into floating geometry' })
        .toEqual({ settled: true });
    return session.getWindowGeometry();
}

// When a dock test fails, dump what the app itself logged so intermittent
// AppBar failures can be diagnosed from the Playwright output alone.
test.afterEach(({ session }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) return;
    console.log(`--- main process errors (test failed: ${testInfo.title}) ---`);
    for (const line of session.mainProcessErrors) console.log('[APP-ERR]', line);
    console.log('--- recent main process logs ---');
    for (const line of session.getRecentMainProcessLogs()) console.log('[APP]', line);
});

/**
 * Presses the Reset Window Size action through the ⋮ overflow menu: at the
 * default 360px floating width the right-most buttons (reset-size, settings,
 * peek) collapse into the menu, and the menu item forwards the click to the
 * real (hidden) button — the same path a user takes at this window size.
 */
async function pressResetSize(page) {
    await page.locator('#titlebar-overflow-btn').click();
    await page
        .locator('#titlebar-overflow-popup [data-forward-target="#reset-size-btn-titlebar"]')
        .click();
}

test.describe('Resize & dock mode', () => {
    test('reset-size button: first press resizes in place, then presses cycle positions in order',
        async ({ session }) => {
            const { page } = session;

            const before = await session.getWindowGeometry();

            // 1st press: resize to the default size at the CURRENT position.
            await pressResetSize(page);
            await expect
                .poll(() => session.getWindowGeometry(), { timeout: 5_000, message: 'resize in place applied' })
                .toEqual(expect.objectContaining({ bounds: before.bounds }));
            expect((await session.getWindowGeometry()).isResizable).toBe(true);

            // 2nd press: window snaps to the center of the work area.
            await pressResetSize(page);
            const centered = expectedCenteredBounds(
                before.workArea,
                DEFAULT_FLOATING_WIDTH,
                DEFAULT_FLOATING_HEIGHT
            );
            await expect
                .poll(() => session.getWindowGeometry(), { timeout: 5_000, message: 'center snap applied' })
                .toEqual(expect.objectContaining({ bounds: expect.objectContaining(centered) }));

            // 3rd press: top-left corner.
            await pressResetSize(page);
            await expect
                .poll(() => session.getWindowGeometry(), { timeout: 5_000, message: 'top-left snap applied' })
                .toEqual(expect.objectContaining({
                    bounds: expect.objectContaining({
                        x: before.workArea.x,
                        y: before.workArea.y,
                    }),
                }));

            // 4th press: top-right corner.
            await pressResetSize(page);
            await expect
                .poll(() => session.getWindowGeometry(), { timeout: 5_000, message: 'top-right snap applied' })
                .toEqual(expect.objectContaining({
                    bounds: expect.objectContaining({
                        x: before.workArea.x + before.workArea.width - DEFAULT_FLOATING_WIDTH,
                        y: before.workArea.y,
                    }),
                }));

            // 5th press: bottom-left corner (cycle order preserved end to end).
            await pressResetSize(page);
            await expect
                .poll(() => session.getWindowGeometry(), { timeout: 5_000, message: 'bottom-left snap applied' })
                .toEqual(expect.objectContaining({
                    bounds: expect.objectContaining({
                        x: before.workArea.x,
                        y: before.workArea.y + before.workArea.height - DEFAULT_FLOATING_HEIGHT,
                    }),
                }));

            // Resizing never touches the always-on-top state.
            expect((await session.getWindowGeometry()).isAlwaysOnTop).toBe(true);
        });

    test('repeated dock/undock cycles always restore a resizable, centered floating window',
        async ({ session }) => {
            test.setTimeout(120_000);
            const { page } = session;
            const dockBtn = page.locator('#sidebar-toggle-btn');
            const appShell = page.locator('#app');

            const initial = await session.getWindowGeometry();
            const settings = session.settingsOnDisk();
            const floatingWidth = settings?.defaultWindowWidth || DEFAULT_FLOATING_WIDTH;
            const floatingHeight = settings?.defaultWindowHeight || DEFAULT_FLOATING_HEIGHT;

            for (let cycle = 1; cycle <= 2; cycle++) {
                // --- Dock: docked class + full-height edge strip + not resizable ---
                await dockBtn.click();
                const docked = await pollDockedSettled(session, initial.workArea, DOCK_TOGGLE_TIMEOUT);
                await expect(appShell, `cycle ${cycle}: docked class applied`)
                    .toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });

                expect(docked.isResizable, `cycle ${cycle}: docked window is not resizable`).toBe(false);
                expect(docked.isAlwaysOnTop, `cycle ${cycle}: docked is always on top`).toBe(true);
                expect(docked.bounds.width, `cycle ${cycle}: dock width inside clamp range`)
                    .toBeGreaterThanOrEqual(200);
                expect(docked.bounds.width, `cycle ${cycle}: dock width inside clamp range`)
                    .toBeLessThanOrEqual(900);
                expect(docked.bounds.height, `cycle ${cycle}: dock fills work-area height`)
                    .toBeGreaterThanOrEqual(initial.workArea.height - 2);
                expect(docked.bounds.x, `cycle ${cycle}: dock stays inside the work area`)
                    .toBeGreaterThanOrEqual(initial.workArea.x - 2);
                expect(docked.bounds.x + docked.bounds.width, `cycle ${cycle}: dock stays inside the work area`)
                    .toBeLessThanOrEqual(initial.workArea.x + initial.workArea.width + 2);

                // --- Undock: resizable again + default floating size, centered ---
                await dockBtn.click();
                const restored = await pollFloatingSettled(session, floatingWidth, floatingHeight, DOCK_TOGGLE_TIMEOUT);
                await expect(appShell, `cycle ${cycle}: docked class removed`)
                    .not.toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });

                expect(restored.bounds, `cycle ${cycle}: floating window centered`)
                    .toEqual(expect.objectContaining(
                        expectedCenteredBounds(initial.workArea, floatingWidth, floatingHeight)
                    ));
            }
        });

    test('pressing the dock button repeatedly in quick succession returns to a clean floating state',
        async ({ session }) => {
            test.setTimeout(90_000);
            const { page } = session;
            const dockBtn = page.locator('#sidebar-toggle-btn');
            const appShell = page.locator('#app');

            // Replays a user hammering the dock button: every press fires as
            // soon as the app allows it (the button disables while a toggle is
            // in flight). Each press waits only for the previous toggle to
            // settle — dock/undock teleports the window, so clicking mid-move
            // would land on stale coordinates and miss the button.
            const workArea = (await session.getWindowGeometry()).workArea;

            await dockBtn.click();
            await expect(appShell).toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });
            await pollDockedSettled(session, workArea, DOCK_TOGGLE_TIMEOUT);

            await dockBtn.click();
            await expect(appShell).not.toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });
            await pollFloatingSettled(
                session,
                DEFAULT_FLOATING_WIDTH,
                DEFAULT_FLOATING_HEIGHT,
                DOCK_TOGGLE_TIMEOUT
            );

            await dockBtn.click();
            await expect(appShell).toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });
            await pollDockedSettled(session, workArea, DOCK_TOGGLE_TIMEOUT);

            await dockBtn.click();
            await expect(appShell).not.toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });
            await pollFloatingSettled(
                session,
                DEFAULT_FLOATING_WIDTH,
                DEFAULT_FLOATING_HEIGHT,
                DOCK_TOGGLE_TIMEOUT
            );
        });

    /**
     * Regression test (the docked quick-menu bug): the Focus Mode quick menu
     * used to offer "Resize Window" (and other titlebar actions) even while
     * docked, where those actions are silent no-ops — the AppBar owns the
     * window geometry there. The contract being tested:
     *  - docked + focus mode: the menu hides the no-op actions entirely;
     *  - the divider goes too when its whole item group disappears;
     *  - actions that still work while docked stay usable.
     */
    test('focus mode quick menu hides actions that cannot work while docked',
        async ({ session }) => {
            test.setTimeout(90_000);
            const { page } = session;
            const dockBtn = page.locator('#sidebar-toggle-btn');
            const appShell = page.locator('#app');

            const initial = await session.getWindowGeometry();
            const settings = session.settingsOnDisk();
            const floatingWidth = settings?.defaultWindowWidth || DEFAULT_FLOATING_WIDTH;
            const floatingHeight = settings?.defaultWindowHeight || DEFAULT_FLOATING_HEIGHT;

            await dockBtn.click();
            await expect(appShell, 'docked class applied')
                .toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });
            await pollDockedSettled(session, initial.workArea, DOCK_TOGGLE_TIMEOUT);

            try {
                // Focus Mode on top of docked mode — the quick menu (⋮ in the
                // title row) is the only titlebar control left.
                await page.keyboard.press('F11');
                await expect(appShell).toHaveClass(/focus-mode/);

                await page.locator('#focus-menu-btn').click();
                await expect(page.locator('#focus-menu-popup')).toBeVisible();

                // Silent no-ops while docked: the menu must not offer them.
                await expect(page.locator(
                    '#focus-menu-popup [data-forward-target="#reset-size-btn-titlebar"]'
                )).toBeHidden();
                await expect(page.locator(
                    '#focus-menu-popup [data-forward-target="#floating-top-toggle-btn"]'
                )).toBeHidden();

                // Resize Window was the only item after the divider — with it
                // hidden, the divider must disappear as well.
                await expect(
                    page.locator('#focus-menu-popup .focus-menu-divider')
                ).toBeHidden();

                // Actions that still work while docked stay usable.
                await expect(page.locator(
                    '#focus-menu-popup [data-forward-target="#typewriter-toggle-btn"]'
                )).toBeVisible();
                await expect(page.locator(
                    '#focus-menu-popup [data-forward-target="#sidebar-toggle-btn"]'
                )).toBeVisible();

                await page.keyboard.press('Escape');
                await expect(page.locator('#focus-menu-popup')).toBeHidden();
                await expect(appShell).toHaveClass(/focus-mode/);
            } finally {
                // Suite contract: every dock test ends undocked and floating.
                // The dock button lives in the titlebar, which Focus Mode
                // hides — leave focus mode first when it is still on.
                const inFocusMode = await page.evaluate(
                    () => document.querySelector('#app')?.classList.contains('focus-mode')
                );
                if (inFocusMode) await page.keyboard.press('F11');
                await dockBtn.click();
                await expect(appShell).not.toHaveClass(/docked-mode/, { timeout: DOCK_TOGGLE_TIMEOUT });
                await pollFloatingSettled(session, floatingWidth, floatingHeight, DOCK_TOGGLE_TIMEOUT);
            }
        });
});
