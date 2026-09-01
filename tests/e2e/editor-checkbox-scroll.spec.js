/**
 * E2E: toggling a task checkbox must never move the scroll position.
 *
 * Regression guard for the "checking a box scrolls to the end of the note"
 * bug. Two scroll sources were both triggered by a checkbox click:
 *
 * 1. The renderer auto-scrolled to the caret after every editor update, and
 *    the caret usually sat at the end of the note from the last typing
 *    session — so checking a box at the top yanked the view to the bottom.
 * 2. Tiptap focuses the editor one animation frame after a checkbox click,
 *    and Chromium then scrolls the caret back into view (same destination).
 *
 * Both scenarios (editor focused / editor unfocused) are covered here.
 */
const { test, expect } = require('../helpers/fixtures');

/** Enough filler paragraphs that the note is taller than the editor. */
const FILLER_LINES = Array.from(
    { length: 30 },
    (_, index) => `Filler line ${index + 1}`
).join('\n');

/** Scrolls the editor container to the top and waits until it settles there. */
async function scrollToTop(page) {
    await page.evaluate(() => {
        document.querySelector('#editor').scrollTop = 0;
    });
    await expect
        .poll(() => page.evaluate(() => document.querySelector('#editor').scrollTop))
        .toBe(0);
}

/**
 * Clicks the first task checkbox, then waits long enough for every delayed
 * scroll attempt (Tiptap's focus runs one animation frame after the change
 * event) to have fired before the test asserts on the scroll position.
 */
async function toggleFirstCheckbox(page) {
    await page
        .locator('#editor ul[data-type="taskList"] input[type="checkbox"]')
        .first()
        .click();
    await page.waitForTimeout(300);
}

test.describe('Task checkbox toggling keeps the scroll position', () => {
    test('toggling a checkbox while the editor is focused does not scroll to the caret', async ({ session }) => {
        const { page } = session;

        // Task item at the top, then filler lines so the note scrolls.
        // Typing leaves the caret at the very end of the note.
        await session.createNote('Checkbox scroll focused', `[ ] First task\n\n${FILLER_LINES}\n`);
        const editor = page.locator('#editor');

        await scrollToTop(page);
        await toggleFirstCheckbox(page);

        const scrollTop = await editor.evaluate((element) => element.scrollTop);
        // The bug scrolled to the caret (thousands of px down); the checkbox
        // toggle itself never changes layout, so the view must not move.
        expect(scrollTop).toBeLessThanOrEqual(40);

        // The toggle itself must still have worked.
        await expect(
            page.locator('#editor ul[data-type="taskList"] li').first()
        ).toHaveAttribute('data-checked', 'true');
    });

    test('toggling a checkbox in an unfocused editor does not scroll to the caret', async ({ session }) => {
        const { page } = session;

        await session.createNote('Checkbox scroll unfocused', `[ ] First task\n\n${FILLER_LINES}\n`);
        const editor = page.locator('#editor');

        // Move focus to the title input, like a user who clicked elsewhere.
        // Tiptap will re-focus the editor on the checkbox click, and Chromium
        // then tries to scroll the caret (at the end) back into view.
        await page.locator('#note-title-input').focus();
        await scrollToTop(page);
        await toggleFirstCheckbox(page);

        const scrollTop = await editor.evaluate((element) => element.scrollTop);
        expect(scrollTop).toBeLessThanOrEqual(40);
    });
});