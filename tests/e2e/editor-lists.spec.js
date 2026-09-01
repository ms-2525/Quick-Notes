/**
 * E2E: list conversion behaviour in the rich editor.
 *
 * Guards against the "stray blank paragraph" bug: converting an otherwise
 * empty line into a list used to leave an invisible empty paragraph right
 * after the list. That blank line made Enter look like it added two line
 * breaks and made plain clicks appear to insert a line break (the caret
 * silently landed on the invisible paragraph).
 *
 * Every rule below types a space shortcut at the start of a line and then
 * counts the top-level blocks of the Tiptap document — the stray paragraph
 * shows up as one extra top-level <p> after the list.
 */
const { test, expect } = require('../helpers/fixtures');

/** Returns the top-level blocks of the ProseMirror document as outer HTML. */
async function getDocumentBlocks(page) {
    return page.evaluate(() =>
        Array.from(document.querySelector('#editor .ProseMirror').children).map(
            (element) => element.outerHTML
        )
    );
}

test.describe('List conversions', () => {
    test('[ ] + Space converts a line into a task list with no stray blank paragraph', async ({ session }) => {
        const { page } = session;

        await session.createNote('Task list conversion', '');

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('Before');
        await page.keyboard.press('Enter');
        await page.keyboard.type('[ ]');
        await page.keyboard.press('Space');

        // Exactly two blocks: the paragraph and the task list.
        await expect(page.locator('#editor ul[data-type="taskList"] li')).toHaveCount(1);
        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[1]).toContain('data-type="taskList"');

        // Typing still lands inside the new task item.
        await page.keyboard.type('Buy oat milk');
        await expect(
            page.locator('#editor ul[data-type="taskList"] li div p')
        ).toHaveText('Buy oat milk');
    });

    test('[x] + Space creates a pre-checked task item without a stray blank paragraph', async ({ session }) => {
        const { page } = session;

        await session.createNote('Checked task', '');

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('[x]');
        await page.keyboard.press('Space');
        await page.keyboard.type('Already done');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(1);
        expect(blocks[0]).toContain('data-checked="true"');
        await expect(
            page.locator('#editor ul[data-type="taskList"] li div p')
        ).toHaveText('Already done');
    });

    test('- and 1. shortcuts leave no stray blank paragraph either', async ({ session }) => {
        const { page } = session;

        await session.createNote('Bullet and numbered', '');

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        // Fresh note: the only block is one empty paragraph. Converting it to
        // a bullet list must not leave an extra empty paragraph behind.
        await page.keyboard.type('- First item');
        let blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(1);
        expect(blocks[0]).toContain('<ul');

        // Enter adds an item; Enter on the empty item exits the list with a
        // single new paragraph (the old bug produced an extra blank line).
        await page.keyboard.press('Enter');
        await page.keyboard.type('Second item');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[0]).toContain('<ul');
        expect(blocks[1]).toMatch(/^<p/);

        // The exited paragraph becomes a numbered list with no stray block.
        await page.keyboard.type('1. First step');
        blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[1]).toContain('<ol');
    });

    test('Enter on an empty task item leaves the list with a single blank line', async ({ session }) => {
        const { page } = session;

        await session.createNote('Task exit', '');

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('[ ] Task one');
        await page.keyboard.press('Enter'); // creates a second, empty item
        await page.keyboard.press('Enter'); // exits the list

        const blocks = await getDocumentBlocks(page);
        // One list + exactly ONE paragraph. The bug produced two blank
        // paragraphs here — the reported "double line break".
        expect(blocks).toHaveLength(2);
        expect(blocks[0]).toContain('data-type="taskList"');
        expect(blocks[1]).toMatch(/^<p/);
    });

    test('clicking around the editor never inserts new blocks or line breaks', async ({ session }) => {
        const { page } = session;

        await session.createNote('Click probe', 'First line');
        const editable = page.locator('#editor [contenteditable="true"]');
        const box = await editable.boundingBox();
        await editable.click();
        const before = await getDocumentBlocks(page);

        // Click low inside the editor (below the text) at two horizontal
        // positions — the caret may move, but no block may be created.
        await editable.click({ position: { x: 10, y: box.height - 4 } });
        expect(await getDocumentBlocks(page)).toEqual(before);

        await editable.click({
            position: { x: Math.min(300, box.width - 10), y: box.height - 4 },
        });
        expect(await getDocumentBlocks(page)).toEqual(before);
    });

    test('task checkbox is vertically centred on the first text line', async ({ session }) => {
        const { page } = session;

        await session.createNote('Checkbox alignment', '');

        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('[ ] Align me');

        const metrics = await page.evaluate(() => {
            const checkbox = document.querySelector(
                '#editor ul[data-type="taskList"] input[type="checkbox"]'
            );
            const text = document.querySelector(
                '#editor ul[data-type="taskList"] li > div > p'
            );
            const checkboxBox = checkbox.getBoundingClientRect();
            const textBox = text.getBoundingClientRect();
            return {
                checkboxCenterY: checkboxBox.top + checkboxBox.height / 2,
                textCenterY: textBox.top + textBox.height / 2,
            };
        });

        // The bug pushed the text ~7px below the checkbox centre.
        expect(Math.abs(metrics.checkboxCenterY - metrics.textCenterY)).toBeLessThanOrEqual(2);
    });
});
