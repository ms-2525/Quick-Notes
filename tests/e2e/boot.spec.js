/**
 * E2E: app boot, first-run state and data isolation.
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('../helpers/fixtures');

test.describe('App boot & first run', () => {
    test('launches the real desktop window with editor, titlebar and empty state', async ({ session }) => {
        const { page } = session;

        // Core shell is rendered.
        await expect(page.locator('#app')).toBeVisible();
        await expect(page.locator('#titlebar')).toBeVisible();
        await expect(page.locator('#editor')).toBeVisible();

        // The Tiptap rich editor actually mounted as the editable surface.
        await expect(page.locator('#editor [contenteditable="true"]')).toBeVisible();

        // First run: no notes yet, editor invites creating one.
        await expect(page.locator('#note-title-input')).toHaveValue('');
        await expect(page.locator('#note-title-input')).toHaveAttribute(
            'placeholder',
            'No notes - Press Ctrl+N to create'
        );

        // The notes sidebar starts hidden in floating mode.
        await expect(page.locator('#notes-panel')).not.toHaveClass(/visible/);

        // The window really exists at OS level with a sane floating size.
        const bounds = await session.electronApp.evaluate(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()
        );
        expect(bounds.width).toBeGreaterThanOrEqual(200);
        expect(bounds.height).toBeGreaterThanOrEqual(320);
    });

    test('stores all data inside the isolated test folder, never real user data', async ({ session }) => {
        const { page } = session;

        // The boot routine created the notes folder inside the test data dir.
        expect(fs.existsSync(session.notesDir)).toBe(true);

        // The settings panel shows exactly that location to the user.
        await session.toggleSettingsPanel();
        await expect(page.locator('#settings-panel')).toHaveClass(/visible/);
        await expect(page.locator('#data-location-path')).toContainText(path.basename(session.dataDir));
    });
});
