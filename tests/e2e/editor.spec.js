/**
 * E2E: rich editor behaviour — markdown shortcuts, bold, tables, font size.
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Rich editor', () => {
    test('typing markdown creates bullet lists, and Ctrl+B writes bold text', async ({ session }) => {
        const { page } = session;

        await session.createNote('Formatting tricks', '');

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        // "- " at the start of a line turns into a bullet list item.
        await page.keyboard.type('- First item');
        await expect(page.locator('#editor ul li')).toHaveCount(1);
        await expect(page.locator('#editor ul li')).toHaveText('First item');

        // Enter continues the list.
        await page.keyboard.press('Enter');
        await page.keyboard.type('Second item');
        await expect(page.locator('#editor ul li')).toHaveCount(2);

        // Enter on an empty list item leaves the list; then Ctrl+B toggles bold.
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Control+b');
        await page.keyboard.type('bold text');
        await expect(page.locator('#editor strong')).toHaveText('bold text');
        await expect(page.locator('#editor ul li')).toHaveCount(2);
    });

    test('insert-table button adds a 3x3 table to the note', async ({ session }) => {
        const { page } = session;

        await session.createNote('Tables', '');

        await page.locator('#editor [contenteditable="true"]').click();
        await page.locator('#insert-table-btn').click();

        await expect(page.locator('#editor table')).toBeVisible();
        await expect(page.locator('#editor table tr')).toHaveCount(3);
        await expect(
            page.locator('#editor table tr').first().locator('td, th')
        ).toHaveCount(3);
    });

    test('font size buttons step the editor font size up and down', async ({ session }) => {
        const { page } = session;

        await session.createNote('Font size', 'resize me');

        const display = page.locator('#font-size-display');
        const before = Number((await display.textContent()).trim());

        await page.locator('#font-size-up-btn').click();
        await expect(display).toHaveText(String(before + 1));

        await page.locator('#font-size-down-btn').click();
        await page.locator('#font-size-down-btn').click();
        await expect(display).toHaveText(String(before - 1));
    });

    test('typewriter mode keeps the caret in the upper half while typing at the end of a note', async ({ session }) => {
        const { page } = session;

        await session.createNote('Typewriter', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        // Enable typewriter mode from the titlebar, like a real user would.
        await page.locator('#typewriter-toggle-btn').click();
        await expect(page.locator('#typewriter-toggle-btn')).toHaveClass(/active/);

        // Clicking the titlebar button moved keyboard focus to the button —
        // click back into the note, like a user returning to their writing.
        await editable.click();

        // Playwright evaluates in an isolated world where Selection methods
        // are unreliable, so measure the caret's LINE (its paragraph) instead.
        const measure = (index) =>
            page.evaluate((idx) => {
                const editor = document.getElementById('editor');
                const rect = editor.getBoundingClientRect();
                const paragraphs = editor.querySelectorAll('p');
                const line =
                    idx === 'last'
                        ? paragraphs[paragraphs.length - 1]
                        : paragraphs[idx];
                const lineRect = line ? line.getBoundingClientRect() : null;
                return {
                    lineMidFromTop: lineRect
                        ? lineRect.top + lineRect.height / 2 - rect.top
                        : null,
                    editorHeight: rect.height,
                    tailPadding: parseFloat(editor.style.paddingBottom) || 0,
                };
            }, index);

        // Type well past the visible area so the caret ends on the final
        // line — the case that used to pin it against the bottom edge.
        for (let i = 1; i <= 40; i += 1) {
            await page.keyboard.type(`Line ${i} of the typewriter regression note.`);
            await page.keyboard.press('Enter');
        }

        const end = await measure('last');
        // Tail padding exists so the last line can scroll up to the anchor...
        expect(end.tailPadding).toBeGreaterThanOrEqual(end.editorHeight * 0.5);
        // ...and the caret sits near the 40% anchor, never near the bottom.
        expect(end.lineMidFromTop).toBeLessThan(end.editorHeight * 0.5);
        expect(Math.abs(end.lineMidFromTop - end.editorHeight * 0.4)).toBeLessThan(40);

        // Clicking back into the middle of the note re-anchors the caret too.
        await page.locator('#editor p').nth(20).click();
        await page.keyboard.type('mid');
        const mid = await measure(20);
        expect(Math.abs(mid.lineMidFromTop - mid.editorHeight * 0.4)).toBeLessThan(40);
    });
});
