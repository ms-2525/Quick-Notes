/**
 * E2E: image safety — a just-pasted image survives an immediate Clean Up,
 * and the read-only Trash preview refuses programmatic mutations (date
 * stamp, formatting, image paste) without writing image files.
 */
const { test, expect } = require('../helpers/fixtures');
const fs = require('node:fs');
const path = require('node:path');

const TINY_PNG_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** Dispatches a real paste event carrying a 1×1 PNG on the editor. */
async function pasteImage(page) {
    await page.evaluate(async base64 => {
        const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
        const file = new File([bytes], 'pixel.png', { type: 'image/png' });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        document.getElementById('editor').dispatchEvent(new ClipboardEvent('paste', {
            clipboardData: transfer,
            bubbles: true,
            cancelable: true,
        }));
    }, TINY_PNG_BASE64);
}

function countImageFiles(dir) {
    try {
        return fs.readdirSync(dir).filter(name => /\.(png|jpe?g|gif)$/i.test(name)).length;
    } catch {
        return 0;
    }
}

test.describe('Image safety', () => {
    test('a just-pasted image survives an immediate Clean Up', async ({ session }) => {
        const { page } = session;
        const imagesDir = path.join(session.notesDir, 'images');

        await session.createNote('Image note', 'has a picture');
        await page.locator('#editor [contenteditable="true"]').click();
        await pasteImage(page);

        await expect.poll(() => countImageFiles(imagesDir), {
            timeout: 10_000,
            message: 'pasted image written to disk',
        }).toBe(1);
        await expect(page.locator('#editor img')).toHaveCount(1);

        // Clean up IMMEDIATELY — the note reference is still in the debounce
        // window. The cleanup action must flush that save first.
        await page.evaluate(() => document.getElementById('cleanup-images-btn').click());

        await expect(page.locator('#cleanup-result')).toContainText('No orphaned images', {
            timeout: 10_000,
        });
        expect(countImageFiles(imagesDir)).toBe(1);
        await expect(page.locator('#editor img')).toHaveCount(1);
    });

    test('trash preview ignores date stamps, formatting and image pastes', async ({ session }) => {
        const { page } = session;

        await session.createNote('Doomed preview', 'Alpha text');
        await session.createNote('Keeper', 'stays in the list');

        await session.openNotesPanel();
        const row = session.noteRow('Doomed preview');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();

        await session.openTrashPanel();
        const [trashName] = session.listTrashFiles();
        const trashFile = path.join(session.trashDir, trashName);
        const before = fs.readFileSync(trashFile, 'utf8');
        const imagesDir = path.join(session.notesDir, 'images');

        // Open the read-only preview.
        await page.locator('.trash-item-title').click();
        await expect(page.locator('#app')).toHaveClass(/trash-preview/);
        const editorText = await page.locator('#editor .ProseMirror').innerText();

        // Programmatic mutation attempts — all must be ignored.
        await page.keyboard.press('Control+;'); // date/time stamp
        await page.keyboard.press('Control+b'); // bold
        await pasteImage(page);
        await page.waitForTimeout(600); // give any wrong async mutation time to land

        expect(await page.locator('#editor .ProseMirror').innerText()).toBe(editorText);
        expect(fs.readFileSync(trashFile, 'utf8')).toBe(before);
        expect(countImageFiles(imagesDir)).toBe(0);

        // Leaving the preview must not have changed the trash file either.
        await page.keyboard.press('Escape');
        await expect(page.locator('#app')).not.toHaveClass(/trash-preview/);
        expect(fs.readFileSync(trashFile, 'utf8')).toBe(before);
    });
});
