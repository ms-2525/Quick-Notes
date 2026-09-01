/**
 * E2E: close-time data integrity — the regression suite for the reported
 * "my note lost content even though the save dot was green" bug.
 *
 * Every scenario types content (or a title) and closes the app through the
 * REAL quit path (X button or a full app quit, which both run the app's
 * close/save handshake), then relaunches against the SAME data folder and
 * proves the content survived on disk.
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Close-time data integrity', () => {
    test('green-dot note survives closing via the X button and reopening', async ({ session }) => {
        let { page } = session;

        await session.startNewNote();
        await page.locator('#note-title-input').fill('Green dot close');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('Paragraph before the list');
        await page.keyboard.press('Enter');
        await page.keyboard.type('[ ] Buy oat milk');
        await session.saveNow(); // auto-save dot turns green

        // Close through the app's own titlebar button (same handshake as Alt+F4).
        await page.locator('#close-btn').click();
        await session.restart();
        // restart() replaced the app window — refresh the page reference.
        ({ page } = session);

        await expect(page.locator('#note-title-input')).toHaveValue('Green dot close', {
            timeout: 15_000,
        });
        await expect(page.locator('#editor .ProseMirror')).toContainText(
            'Paragraph before the list'
        );
        await expect(page.locator('#editor ul[data-type="taskList"] li div p')).toHaveText(
            'Buy oat milk'
        );
    });

    test('one character typed after the green dot still lands when the app closes right away', async ({ session }) => {
        let { page } = session;

        await session.createNote('Immediate close', 'first');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.press('End');
        await page.keyboard.type('X'); // dirty again — the 1.5s auto-save is still pending

        // No Ctrl+S, no waiting — close straight away, like the reported bug.
        await session.restart();
        // restart() replaced the app window — refresh the page reference.
        ({ page } = session);

        await expect(page.locator('#editor .ProseMirror')).toContainText('firstX', {
            timeout: 15_000,
        });
    });

    test('switching notes inside the auto-save window keeps both notes', async ({ session }) => {
        let { page } = session;

        await session.createNote('First note', 'Alpha content');
        await session.startNewNote(); // switches to a fresh Untitled note

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('Beta content'); // debounce timer now running

        // Switch back INSIDE the 1.5s auto-save window.
        await session.openNotesPanel();
        await session.noteRow('First note').click();
        await expect(page.locator('#editor .ProseMirror')).toContainText('Alpha content');

        // And forward again, then close straight away.
        await session.openNotesPanel();
        await session.noteRow('Untitled').click();
        await expect(page.locator('#editor .ProseMirror')).toContainText('Beta content');

        await session.restart();
        // restart() replaced the app window — refresh the page reference.
        ({ page } = session);

        await expect(page.locator('#editor .ProseMirror')).toContainText('Beta content', {
            timeout: 15_000,
        });
        await session.openNotesPanel();
        await session.noteRow('First note').click();
        await expect(page.locator('#editor .ProseMirror')).toContainText('Alpha content');
    });

    test('title typed right before closing is saved', async ({ session }) => {
        let { page } = session;

        await session.startNewNote();
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('body text');
        await page.locator('#note-title-input').fill('Brand new title'); // title debounce pending

        await session.restart(); // close within the title debounce window
        // restart() replaced the app window — refresh the page reference.
        ({ page } = session);

        await expect(page.locator('#note-title-input')).toHaveValue('Brand new title', {
            timeout: 15_000,
        });
        await expect(page.locator('#editor .ProseMirror')).toContainText('body text');
    });
});
