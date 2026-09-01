/**
 * E2E: notes sidebar toggle, help panel, settings panel + persistence.
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Panels & settings', () => {
    test('notes view toggle opens the sidebar and returns to the editor', async ({ session }) => {
        const { page } = session;

        await session.createNote('Sidebar test', 'panel body');

        await page.locator('#notes-view-btn').click();
        await expect(page.locator('#notes-panel')).toHaveClass(/visible/);
        await expect(page.locator('#notes-view-btn')).toHaveClass(/active/);
        await expect(page.locator('#editor')).toBeHidden();

        await page.locator('#notes-view-btn').click();
        await expect(page.locator('#notes-panel')).not.toHaveClass(/visible/);
        await expect(page.locator('#editor')).toBeVisible();
    });

    test('returning to the editor lands long notes scrolled to the bottom', async ({ session }) => {
        const { page } = session;

        // A note tall enough to overflow the editor viewport.
        await session.startNewNote();
        await page.locator('#note-title-input').fill('Long scroll note');
        await page.locator('#editor [contenteditable="true"]').click();
        const filler = Array.from(
            { length: 60 },
            (_, i) => `Paragraph ${i + 1} keeps this note taller than the window.`
        ).join('\n');
        await page.keyboard.type(filler);
        await session.saveNow();

        // A second note so the notes list actually has a selection to make.
        await session.createNote('Short note', 'tiny body');

        const bottomOverflow = () => page.evaluate(() => {
            const editor = document.querySelector('.editor');
            return editor.scrollHeight - editor.scrollTop - editor.clientHeight;
        });

        // Picking a note from the list returns to the editor (selection
        // closes the notes view) and must land at the end of the document.
        await session.openNotesPanel();
        await session.noteRow('Long scroll note').click();
        await expect(page.locator('#editor')).toBeVisible();

        await expect
            .poll(bottomOverflow, { message: 'picked note opens at the bottom' })
            .toBeLessThanOrEqual(2);

        // Toggling the notes view closed returns to the editor too — the
        // scroll position must survive that round trip as well.
        await page.locator('#notes-view-btn').click();
        await expect(page.locator('#editor')).toBeHidden();
        await page.locator('#notes-view-btn').click();
        await expect(page.locator('#editor')).toBeVisible();

        await expect
            .poll(bottomOverflow, { message: 'returning from the notes view lands at the bottom' })
            .toBeLessThanOrEqual(2);

        // Sanity guard: the note really overflows, otherwise the assertion
        // above would pass trivially on a 0-height viewport (0 - 0 - 0 = 0).
        expect(await page.evaluate(() => {
            const editor = document.querySelector('.editor');
            return editor.scrollHeight - editor.clientHeight;
        })).toBeGreaterThan(100);
    });

    test('keyboard shortcuts open from the settings header and close with its button or Escape', async ({ session }) => {
        const { page } = session;

        // The shortcuts button moved out of the titlebar into the settings
        // panel header: shortcuts are reference material, so they live with
        // the other settings.
        await session.toggleSettingsPanel();
        await expect(page.locator('#settings-panel')).toHaveClass(/visible/);

        await page.locator('#help-btn').click();
        await expect(page.locator('#help-panel')).toHaveClass(/visible/);
        await expect(page.locator('#help-panel')).toContainText('Keyboard Shortcuts');

        await page.locator('#close-help-btn').click();
        await expect(page.locator('#help-panel')).not.toHaveClass(/visible/);

        // Reopen path: opening help closes the settings panel, so bring the
        // settings (and with it the help button) back first.
        await session.toggleSettingsPanel();
        await page.locator('#help-btn').click();
        await expect(page.locator('#help-panel')).toHaveClass(/visible/);
        await page.keyboard.press('Escape');
        await expect(page.locator('#help-panel')).not.toHaveClass(/visible/);
    });

    test('settings changes are applied and persisted to settings.json on disk', async ({ session }) => {
        const { page } = session;

        await session.toggleSettingsPanel();
        await expect(page.locator('#settings-panel')).toHaveClass(/visible/);

        // Typewriter mode toggle (settings panel) mirrors the titlebar button.
        await page.locator('label[for="typewriter-mode-toggle"]').click();
        await expect(page.locator('#typewriter-toggle-btn')).toHaveClass(/active/);
        await expect
            .poll(() => session.settingsOnDisk()?.typewriterMode, {
                message: 'typewriterMode persisted',
            })
            .toBe(true);

        // Transparency number input persists on change (blur the field).
        await page.locator('#transparency-input').fill('40');
        await page.keyboard.press('Tab');
        await expect
            .poll(() => session.settingsOnDisk()?.transparency, {
                message: 'transparency persisted',
            })
            .toBe(40);

        // The same button closes the panel again.
        await session.toggleSettingsPanel();
        await expect(page.locator('#settings-panel')).not.toHaveClass(/visible/);
    });

    test('typewriter mode stays enabled after an app restart', async ({ session }) => {
        let { page } = session;

        await page.locator('#typewriter-toggle-btn').click();
        await expect(page.locator('#typewriter-toggle-btn')).toHaveClass(/active/);
        await expect
            .poll(() => session.settingsOnDisk()?.typewriterMode, {
                message: 'typewriterMode persisted',
            })
            .toBe(true);

        await session.restart();
        // restart() replaced the app window — refresh the page reference.
        ({ page } = session);
        await expect(page.locator('#typewriter-toggle-btn')).toHaveClass(/active/, { timeout: 15_000 });
    });
});
