/**
 * E2E: note recovery — a file that is not a note at all is moved aside on the
 * next launch, the boot toast points to recovery, and Settings → Note
 * recovery lists it as not restorable.
 */
const { test, expect } = require('../helpers/fixtures');
const fs = require('node:fs');
const path = require('node:path');

test.describe('Note recovery', () => {
    test('a garbage note file is moved to recovery and warned about at boot', async ({ session }) => {
        await session.createNote('Keeper', 'stays in the list');

        // A file that cannot be a note: no HTML structure at all.
        fs.writeFileSync(path.join(session.notesDir, 'junk.html'), 'just plain words, no tags');

        await session.restart();
        const page = session.page;

        // Boot warning points the user at recovery.
        await expect(
            page.locator('.notification').filter({ hasText: 'could not be loaded' })
        ).toBeVisible({ timeout: 10_000 });

        // The file left the notes folder and landed in Corrupted.
        const corruptedDir = path.join(session.notesDir, 'Corrupted');
        await expect
            .poll(() => fs.readdirSync(corruptedDir).filter(name => name.endsWith('.html')).length, {
                timeout: 10_000,
                message: 'garbage file moved into the Corrupted folder',
            })
            .toBe(1);
        expect(session.listNoteFiles()).toEqual(['Keeper.html']);

        // Settings → Note recovery lists it honestly: visible, not restorable.
        await session.toggleSettingsPanel();
        await expect(page.locator('#settings-panel')).toHaveClass(/visible/);
        await expect(page.locator('.corrupted-item')).toHaveCount(1);
        await expect(page.locator('.corrupted-item-name')).toHaveText('junk.html');
        await expect(
            page.locator('.corrupted-item [data-corrupted-action="restore"]')
        ).toBeDisabled();
        await expect(page.locator('.corrupted-item-detail')).toContainText('Not an HTML note file');
    });
});
