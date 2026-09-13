/**
 * E2E: trash lifecycle — delete to trash, restore, permanent delete.
 *
 * Note: the app intentionally refuses to delete the LAST remaining note
 * (data-loss guard), so every scenario keeps at least one note alive.
 */
const { test, expect } = require('../helpers/fixtures');
const fs = require('node:fs');
const path = require('node:path');

const DAY_MS = 24 * 60 * 60 * 1000;

/** Backdates a file's last-modified time to prove retention-clock behaviour. */
async function backdateFile(filePath, days) {
    const past = new Date(Date.now() - days * DAY_MS);
    await fs.promises.utimes(filePath, past, past);
}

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

    test('empty trash asks for confirmation, then wipes the trash for good', async ({ session }) => {
        const { page } = session;

        await session.createNote('Keeper', 'stays in the list');
        await session.createNote('Doomed one', 'first to go');
        await session.createNote('Doomed two', 'second to go');

        await session.openNotesPanel();
        for (const title of ['Doomed one', 'Doomed two']) {
            const row = session.noteRow(title);
            await row.hover();
            await row.locator('[data-note-action="delete"]').click();
        }
        await expect(page.locator('#notes-count')).toHaveText('1');

        await session.openTrashPanel();
        await expect(page.locator('.trash-item')).toHaveCount(2);

        // The button rides the shared tooltip system: hover shows the app
        // tooltip (never a native title) with the button's own label.
        await page.locator('#empty-trash-btn').hover();
        await expect(page.locator('.app-tooltip')).toContainText('Empty Trash');

        // Cancelling the confirm must leave everything untouched.
        page.once('dialog', (dialog) => dialog.dismiss());
        await page.locator('#empty-trash-btn').click();
        await expect(page.locator('.trash-item')).toHaveCount(2);
        expect(session.listTrashFiles()).toHaveLength(2);

        // Accepting removes every trash file; active notes survive on disk.
        page.once('dialog', (dialog) => dialog.accept());
        await page.locator('#empty-trash-btn').click();
        await expect(page.locator('.trash-item')).toHaveCount(0);
        expect(session.listTrashFiles()).toHaveLength(0);
        expect(session.listNoteFiles()).toEqual(['Keeper.html']);

        // Clicking again is a friendly no-op: no confirm, no error toast.
        await page.locator('#empty-trash-btn').click();
        await expect(
            page.locator('.notification').filter({ hasText: 'already empty' })
        ).toBeVisible();
        await expect(page.locator('.trash-item')).toHaveCount(0);

        // Let the info toast clear so it cannot intercept the next clicks.
        await expect(page.locator('.notification')).toHaveCount(0, { timeout: 10_000 });

        // Closing and reopening the panel re-renders from disk: still empty.
        // The Trash button lives in the notes sidebar header, so the sidebar
        // must be opened again before the Trash panel can be reopened.
        await session.closeNotesPanel();
        await session.openNotesPanel();
        await session.openTrashPanel();
        await expect(page.locator('.trash-item')).toHaveCount(0);
        expect(session.listTrashFiles()).toHaveLength(0);
    });

    test('deleting a note last edited long ago keeps its full 35 days in Trash', async ({ session }) => {
        await session.createNote('Keeper', 'stays in the list');
        await session.createNote('Long-lived', 'edited long ago');

        // The active note is 40 days old on disk; only the deletion moment
        // matters for retention.
        await backdateFile(path.join(session.notesDir, 'Long-lived.html'), 40);

        await session.openNotesPanel();
        const row = session.noteRow('Long-lived');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();
        await expect(session.page.locator('#notes-count')).toHaveText('1');

        // The trash copy itself is stamped with the deletion time.
        const trashFiles = session.listTrashFiles();
        expect(trashFiles).toHaveLength(1);
        const trashFile = path.join(session.trashDir, trashFiles[0]);
        expect(Date.now() - fs.statSync(trashFile).mtimeMs).toBeLessThan(60_000);

        // Restart: the boot prune must keep the freshly deleted note.
        await session.restart();
        await session.openNotesPanel();
        await session.openTrashPanel();
        await expect(session.page.locator('.trash-item-title')).toHaveText('Long-lived');

        await session.page.locator('.trash-restore-btn').click();
        await expect(session.page.locator('#notes-count')).toHaveText('2');
        expect(session.listNoteFiles().sort()).toEqual(['Keeper.html', 'Long-lived.html']);
    });

    test('a Trash entry past its 35 days is pruned on the next launch', async ({ session }) => {
        await session.createNote('Keeper', 'stays in the list');
        await session.createNote('Expired', 'will be pruned');

        await session.openNotesPanel();
        const row = session.noteRow('Expired');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();
        await expect(session.page.locator('#notes-count')).toHaveText('1');

        const [trashFile] = session.listTrashFiles();
        expect(trashFile).toBeTruthy();
        await backdateFile(path.join(session.trashDir, trashFile), 40);

        await session.restart();
        await expect
            .poll(() => session.listTrashFiles().length, {
                timeout: 15_000,
                message: 'expired trash entry pruned on load',
            })
            .toBe(0);

        await session.openNotesPanel();
        await session.openTrashPanel();
        await expect(session.page.locator('.trash-item')).toHaveCount(0);
        await expect(session.page.locator('.trash-empty')).toHaveText('Trash is empty');
    });
});
