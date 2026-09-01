/**
 * E2E: window controls — maximize, minimize, always-on-top, and the safe-close
 * handshake (closing the window must flush unsaved notes before exiting).
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Window controls', () => {
    test('maximize button maximizes the window and restore returns it', async ({ session }) => {
        const { page } = session;

        await page.locator('#maximize-btn').click();

        await session.expectWindowFlag(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized(),
            true,
            'window becomes maximized'
        );
        // The custom titlebar swaps the maximize icon for the restore icon.
        await expect(page.locator('#restore-icon')).toBeVisible();

        await page.locator('#maximize-btn').click();
        await session.expectWindowFlag(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMaximized(),
            false,
            'window leaves maximized state'
        );
        await expect(page.locator('#restore-icon')).toBeHidden();
    });

    test('minimize button minimizes the window', async ({ session }) => {
        await session.page.locator('#minimize-btn').click();
        await session.expectWindowFlag(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized(),
            true,
            'window becomes minimized'
        );
    });

    test('always-on-top toggle flips the OS window flag and persists', async ({ session }) => {
        const { page } = session;

        // The app starts always-on-top by default.
        await session.expectWindowFlag(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
            true,
            'starts always on top'
        );

        await page.locator('#floating-top-toggle-btn').click();
        await expect(page.locator('#floating-top-toggle-btn')).not.toHaveClass(/active/);
        await session.expectWindowFlag(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
            false,
            'always-on-top disabled'
        );
        await expect
            .poll(() => session.settingsOnDisk()?.floatingAlwaysOnTop, {
                message: 'floatingAlwaysOnTop persisted',
            })
            .toBe(false);

        // Toggling back on restores both the flag and the button state.
        await page.locator('#floating-top-toggle-btn').click();
        await expect(page.locator('#floating-top-toggle-btn')).toHaveClass(/active/);
        await session.expectWindowFlag(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
            true,
            'always-on-top enabled again'
        );
    });

    /**
     * Regression test (the ⋮-reveal bug): applyTitlebarOverflow used to show
     * the ⋮ button only while its popup was ALREADY open, but the popup could
     * only be opened by clicking the ⋮ — so collapsed buttons were stranded
     * with no way to reach them. The contract being tested:
     *  - the ⋮ button appears whenever buttons collapse (popup stays closed);
     *  - collapsed buttons disappear and their popup items mirror them;
     *  - picking an item forwards to the real (hidden) button and closes the
     *    popup, while the ⋮ itself stays;
     *  - widening the window reveals the real buttons and hides the ⋮.
     */
    test('titlebar collapses overflowing buttons into the ⋮ menu and forwards their actions', async ({ session }) => {
        const { page } = session;
        const overflowBtn = page.locator('#titlebar-overflow-btn');

        // At the default 360px floating width the button row overflows, so the
        // right-most buttons (reset-size, settings, peek) start collapsed and
        // the ⋮ affordance is shown. Nothing is hidden by accident: a 1px
        // re-measure reproduces the exact same set (idempotent decision).
        await expect(overflowBtn).toBeVisible();
        await expect(page.locator('#reset-size-btn-titlebar')).toBeHidden();
        await expect(page.locator('#titlebar-overflow-popup')).toBeHidden();

        // Narrow to 250px — below the ~250px fit budget but above the 240px
        // compact breakpoint (where every control shrinks and the math
        // changes): six buttons collapse, e.g. floating-top moves into the
        // menu. The popup stays closed until the user asks for it.
        await page.evaluate(() => window.electronAPI.resizeWindow({ width: 250, height: 500 }));
        await expect(overflowBtn).toBeVisible();
        await expect(page.locator('#floating-top-toggle-btn')).toBeHidden();
        await expect(page.locator('#titlebar-overflow-popup')).toBeHidden();

        // Opening the menu shows exactly the collapsed buttons as items.
        await overflowBtn.click();
        await expect(page.locator('#titlebar-overflow-popup')).toBeVisible();
        await expect(page.locator('#titlebar-overflow-popup [data-forward-target="#settings-btn"]')).toBeVisible();

        // Picking an item forwards the click to the real (hidden) button —
        // the settings panel opens — and closes the popup. The ⋮ button stays
        // visible because buttons are still collapsed.
        await page.locator('#titlebar-overflow-popup [data-forward-target="#settings-btn"]').click();
        await expect(page.locator('#settings-panel')).toHaveClass(/visible/);
        await expect(page.locator('#titlebar-overflow-popup')).toBeHidden();
        await expect(overflowBtn).toBeVisible();

        // Clean up the settings panel so the final assertions are pure resize.
        await page.keyboard.press('Escape');
        await expect(page.locator('#settings-panel')).not.toHaveClass(/visible/);

        // Widening past the all-visible budget reveals the real buttons and
        // retires the ⋮ affordance entirely.
        await page.evaluate(() => window.electronAPI.resizeWindow({ width: 560, height: 500 }));
        await expect(page.locator('#reset-size-btn-titlebar')).toBeVisible();
        await expect(overflowBtn).toBeHidden();
    });

    test('close button runs the safe-close handshake: flushes the note, then exits', async ({ session }) => {
        const { page } = session;
        const pendingText = 'typed right before closing';

        await session.createNote('Close flush', '');
        await page.locator('#editor [contenteditable="true"]').click();
        // Deliberately do NOT press Ctrl+S — the close handshake must flush this.
        await page.keyboard.type(pendingText);

        await page.locator('#close-btn').click();
        await session.waitForAppExit();

        // The pending edit reached disk before the app was allowed to quit.
        expect(session.readAllNoteText()).toContain(pendingText);
    });
});
