/**
 * E2E: note CRUD — create, type, save, list, search, navigate, pin, restart.
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Note CRUD', () => {
    test('creates a note, types title and content, saves via Ctrl+S to disk', async ({ session }) => {
        const { page } = session;
        const content = 'Buy oat milk and coffee beans';

        await session.startNewNote();

        // Typing the title marks the note unsaved (red dot) until saved.
        await page.locator('#note-title-input').fill('Grocery list');
        await expect(page.locator('#title-char-counter')).toHaveText(`${'Grocery list'.length}/120`);
        await expect(page.locator('#save-dot')).toHaveClass(/\bunsaved\b/);

        // Ctrl+S saves now; the dot turns green and the file exists on disk.
        await session.saveNow();
        expect(session.listNoteFiles()).toEqual(['Grocery list.html']);

        // Typing the body marks the note unsaved again; the 1.5s auto-save
        // then lands the content on disk without any manual save.
        await page.locator('#editor [contenteditable="true"]').click();
        await page.keyboard.type(content);
        await expect(page.locator('#meta-chars')).toHaveText(`${content.length} chars`);
        await expect
            .poll(() => session.readAllNoteText(), {
                message: 'auto-save reached disk',
                timeout: 10_000,
            })
            .toContain(content);
        await expect(page.locator('#save-dot')).toHaveClass(/\bsaved\b/);
    });

    test('keeps the saved note after the app is closed and reopened', async ({ session }) => {
        let { page } = session;

        await session.createNote('Restart persistence', 'This text survives restarts');

        // Quit the real app and launch it again against the same data folder.
        await session.restart();

        // restart() replaced the app window — refresh the page reference.
        ({ page } = session);

        await expect(page.locator('#note-title-input')).toHaveValue('Restart persistence', { timeout: 15_000 });
        await expect(page.locator('#editor')).toContainText('This text survives restarts');

        // The notes list knows about the note too.
        await session.openNotesPanel();
        await expect(page.locator('#notes-count')).toHaveText('1');
        await expect(session.noteRow('Restart persistence')).toHaveCount(1);
    });

    test('supports multiple notes with search filtering and prev/next navigation', async ({ session }) => {
        const { page } = session;

        await session.createNote('First note', 'Alpha content');
        await session.createNote('Second note', 'Beta content');

        await session.openNotesPanel();
        await expect(page.locator('#notes-count')).toHaveText('2');
        await expect(page.locator('.note-item')).toHaveCount(2);

        // Search matches titles and note bodies.
        await page.locator('#search-input').fill('Beta');
        await expect(page.locator('.note-item')).toHaveCount(1);
        await expect(page.locator('.note-item-name')).toHaveText('Second note');

        await page.locator('#search-input').fill('no-such-thing');
        await expect(page.locator('.notes-empty')).toHaveText('No search results');

        await page.locator('#search-input').fill('');
        await expect(page.locator('.note-item')).toHaveCount(2);

        // Bottom-bar arrows walk the newest-first list: from the newest note
        // "next" moves to the older note, and "prev" comes back.
        await expect(page.locator('#note-title-input')).toHaveValue('Second note');
        await page.locator('#next-note-btn').click();
        await expect(page.locator('#note-title-input')).toHaveValue('First note');
        await page.locator('#prev-note-btn').click();
        await expect(page.locator('#note-title-input')).toHaveValue('Second note');
    });

    test('pins a note from its list row', async ({ session }) => {
        const { page } = session;

        await session.createNote('Pinned candidate', 'star me');
        await session.createNote('Other note', 'filler');

        await session.openNotesPanel();
        const row = session.noteRow('Pinned candidate');

        // Row actions appear on hover (CSS-revealed buttons).
        await row.hover();
        await row.locator('[data-note-action="pin"]').click();

        await expect(row).toHaveClass(/pinned/);
        await expect(row.locator('.note-pin-btn')).toHaveText('★');
    });

    test('pinning right after typing keeps both the star and the text on disk', async ({ session }) => {
        let { page } = session;

        await session.createNote('Pin race', 'start');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.press('End');
        await page.keyboard.type(' typed'); // debounce pending when the pin is clicked

        await session.openNotesPanel();
        const row = session.noteRow('Pin race');
        await row.hover();
        await row.locator('[data-note-action="pin"]').click();
        await expect(row).toHaveClass(/pinned/);

        // Both writes settle on one path: restart and verify disk state.
        await session.restart();
        ({ page } = session);
        await session.openNotesPanel();
        await expect(session.noteRow('Pin race')).toHaveClass(/pinned/, { timeout: 15_000 });
        await session.noteRow('Pin race').click();
        await expect(page.locator('#editor .ProseMirror')).toContainText('start typed');
    });

    test('deleting the only note keeps it and explains why', async ({ session }) => {
        const { page } = session;
        await session.createNote('Only note', 'keep me');

        await session.openNotesPanel();
        const row = session.noteRow('Only note');
        await row.hover();
        await row.locator('[data-note-action="delete"]').click();

        // Visible info toast instead of a dead click, and nothing was deleted.
        await expect(page.locator('.notification')).toHaveText(
            'Cannot delete the only note — create another note first.'
        );
        await expect(page.locator('.note-item')).toHaveCount(1);
        expect(session.listNoteFiles()).toContain('Only note.html');
    });

    test('the empty-state title hint yields to Note Title once a note exists', async ({ session }) => {
        const { page } = session;
        const titleInput = page.locator('#note-title-input');

        // A fresh profile starts with zero notes → the empty-state hint.
        await expect(titleInput).toHaveAttribute('placeholder', 'No notes - Press Ctrl+N to create');

        await session.startNewNote();
        await expect(titleInput).toHaveAttribute('placeholder', 'Note Title');
    });
});
