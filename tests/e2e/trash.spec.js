/**
 * E2E: trash lifecycle — delete to trash, restore, permanent delete.
 *
 * Note: the app intentionally refuses to delete the LAST remaining note
 * (data-loss guard), so every scenario keeps at least one note alive.
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Trash & recovery', () => {
    test('deleting a note moves it to Trash and restoring brings it back', async ({ session }) => {
        const { page } = session;

        await session.createNote('Keeper', 'stays in the list');
        await session.createNote('Trash me', 'temporary content');

        // Delete "Trash me" from the notes list (hover reveals the action).
        await session.openNotesPanel();
        const row = session.noteRow('Trash me');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();

        await expect(page.locator('#notes-count')).toHaveText('1');
        await expect(session.noteRow('Keeper')).toHaveCount(1);

        // The file really moved into the Trash folder on disk.
        expect(session.listNoteFiles()).toEqual(['Keeper.html']);
        expect(session.listTrashFiles()).toHaveLength(1);

        // The trash panel shows it; restoring puts it back everywhere.
        await session.openTrashPanel();
        await expect(page.locator('.trash-item-title')).toHaveText('Trash me');

        await page.locator('.trash-restore-btn').click();

        await expect(page.locator('#notes-count')).toHaveText('2');
        await expect(page.locator('.trash-item')).toHaveCount(0);
        expect(session.listTrashFiles()).toHaveLength(0);
        expect(session.listNoteFiles().sort()).toEqual(['Keeper.html', 'Trash me.html']);
    });

    test('permanent delete asks for confirmation and removes the file for good', async ({ session }) => {
        const { page } = session;

        await session.createNote('Survivor', 'still here');
        await session.createNote('Doomed', 'gone forever');

        await session.openNotesPanel();
        const row = session.noteRow('Doomed');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();
        await expect(page.locator('#notes-count')).toHaveText('1');

        await session.openTrashPanel();
        await expect(page.locator('.trash-item')).toHaveCount(1);

        // The app shows a native confirm() — accept it when it appears.
        page.once('dialog', (dialog) => dialog.accept());
        await page.locator('.trash-delete-btn').click();

        await expect(page.locator('.trash-item')).toHaveCount(0);
        expect(session.listTrashFiles()).toHaveLength(0);
        expect(session.readAllNoteText()).not.toContain('gone forever');
    });
});
