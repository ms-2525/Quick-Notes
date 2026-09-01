/**
 * E2E: editor building blocks — divider lines, collapsible headings,
 * numbered-list numbering, quote/code styling, and the Ctrl+; date stamp.
 *
 * Regression guards:
 * - The divider (--- + Space) must leave the caret in a typeable paragraph
 *   BELOW the rule (Tiptap inserts one when the rule ends the note), also
 *   in typewriter mode.
 * - Collapsing a heading must never leak into the next note: the editor is
 *   reused across notes, so fold state is cleared when note content swaps.
 *   Before the fix, a heading folded in note A auto-hid the content typed
 *   under the heading in note B (same document position).
 * - Blockquotes and code blocks get themed styles (they used to render with
 *   raw browser defaults on the charcoal theme).
 * - Ctrl+; inserts a date/time stamp at the caret — even when the editor is
 *   not focused — and keeps the typewriter anchor.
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

/** Midpoint of the caret's line (last block) measured inside the editor. */
async function measureCaretLine(page) {
    return page.evaluate(() => {
        const editor = document.getElementById('editor');
        const rect = editor.getBoundingClientRect();
        const last = editor.querySelector('.ProseMirror > *:last-child');
        const lineRect = last ? last.getBoundingClientRect() : null;
        return {
            lineMidFromTop: lineRect ? lineRect.top + lineRect.height / 2 - rect.top : null,
            editorHeight: rect.height,
            tailPadding: parseFloat(editor.style.paddingBottom) || 0,
        };
    });
}

async function toggleTypewriter(page) {
    await page.locator('#typewriter-toggle-btn').click();
    await expect(page.locator('#typewriter-toggle-btn')).toHaveClass(/active/);
}

test.describe('Editor building blocks', () => {
    test('--- + Space creates a divider and the caret can type on the line below', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider basics', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('Above the line');
        await page.keyboard.press('Enter');
        await page.keyboard.type('---');
        await page.keyboard.press('Space');

        const blocks = await getDocumentBlocks(page);
        const hrIndex = blocks.findIndex((block) => block.startsWith('<hr'));
        expect(hrIndex).toBeGreaterThan(0);
        expect(blocks[hrIndex - 1]).toContain('Above the line');
        // Exactly one typeable paragraph below the rule — no stray blanks.
        expect(blocks).toHaveLength(3);

        // The caret must sit in a paragraph BELOW the rule, ready to type.
        await page.keyboard.type('Below the line');
        const after = await getDocumentBlocks(page);
        expect(after).toHaveLength(3);
        expect(after[hrIndex + 1]).toContain('Below the line');
    });

    test('a divider as the very first block still leaves a typeable line under it', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider first', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('---');
        await page.keyboard.press('Space');
        await page.keyboard.type('Text after the rule');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[0].startsWith('<hr')).toBe(true);
        expect(blocks[1]).toContain('Text after the rule');
    });


    test('typewriter mode keeps the caret anchored when a divider is created', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider typewriter', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await toggleTypewriter(page);
        // Reclaim focus — the titlebar toggle steals it.
        await editable.click();

        for (let i = 1; i <= 20; i += 1) {
            await page.keyboard.type(`Divider line ${i}`);
            await page.keyboard.press('Enter');
        }
        await page.keyboard.type('---');
        await page.keyboard.press('Space');

        const caretLine = await measureCaretLine(page);
        // The paragraph below the rule parks at the 40% anchor (±40px)...
        expect(Math.abs(caretLine.lineMidFromTop - caretLine.editorHeight * 0.4)).toBeLessThan(40);
        // ...which needs the typewriter tail padding to be present.
        expect(caretLine.tailPadding).toBeGreaterThanOrEqual(caretLine.editorHeight * 0.5);
    });


    test('collapsing a heading hides the list and paragraphs below; expanding restores them', async ({ session }) => {
        const { page } = session;
        await session.createNote('Collapse basics', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('##');
        await page.keyboard.press('Space');
        await page.keyboard.type('Section');
        await page.keyboard.press('Enter');
        await page.keyboard.type('1.');
        await page.keyboard.press('Space');
        await page.keyboard.type('First item');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Second item');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter'); // leave the list
        await page.keyboard.type('Tail paragraph');

        const heading = page.locator('#editor h2').first();
        const box = await heading.boundingBox();
        // clickCount: 1 keeps Playwright's rapid clicks from accumulating
        // into double/triple clicks (ProseMirror routes those elsewhere and
        // the fold toggle would never fire).
        const foldClick = () =>
            page.mouse.click(box.x - 10, box.y + box.height / 2, { clickCount: 1 });

        // Click the fold zone (the 20px gutter left of the heading text).
        await foldClick();
        await expect(heading).toHaveClass(/collapsed/);

        const hiddenTags = await page.evaluate(() =>
            Array.from(document.querySelectorAll('#editor .heading-hidden')).map((el) => el.tagName)
        );
        expect(hiddenTags).toEqual(['OL', 'P']);
        expect(
            await page.evaluate(
                () => getComputedStyle(document.querySelector('#editor ol')).display
            )
        ).toBe('none');

        // Expand again — content and numbering come back untouched.
        // The caret is still inside the (now hidden) content after folding;
        // a normal text click first is what a user does naturally and keeps
        // the next fold-zone click from being swallowed by the browser's
        // selection handling of display:none content.
        await page.mouse.click(box.x + 60, box.y + box.height / 2, { clickCount: 1 });
        await foldClick();
        await expect(heading).not.toHaveClass(/collapsed/);
        expect(
            await page.evaluate(
                () => getComputedStyle(document.querySelector('#editor ol')).display
            )
        ).toBe('block');
        await expect(page.locator('#editor ol li')).toHaveCount(2);
    });

    test('folding a heading never leaks into the next note (regression)', async ({ session }) => {
        const { page } = session;
        await session.createNote('Fold source', '');
        let editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('##');
        await page.keyboard.press('Space');
        await page.keyboard.type('Section');
        await page.keyboard.press('Enter');
        await page.keyboard.type('1.');
        await page.keyboard.press('Space');
        await page.keyboard.type('Only item');

        const heading = page.locator('#editor h2').first();
        const box = await heading.boundingBox();
        await page.mouse.click(box.x - 10, box.y + box.height / 2, { clickCount: 1 });
        await expect(heading).toHaveClass(/collapsed/);

        // A brand-new note reuses the same editor. The old fold position
        // must NOT hide content in the new note.
        await session.createNote('Fold target', '');
        editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('##');
        await page.keyboard.press('Space');
        await page.keyboard.type('Fresh');
        await page.keyboard.press('Enter');
        await page.keyboard.type('1.');
        await page.keyboard.press('Space');
        await page.keyboard.type('Visible item');

        const freshHeading = page.locator('#editor h2').first();
        await expect(freshHeading).not.toHaveClass(/collapsed/);
        expect(
            await page.evaluate(
                () => getComputedStyle(document.querySelector('#editor ol')).display
            )
        ).toBe('block');
        await expect(page.locator('#editor ol li')).toHaveText('Visible item');
    });

    test('numbered lists start at the typed number and keep counting', async ({ session }) => {
        const { page } = session;
        await session.createNote('List numbering', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('3.');
        await page.keyboard.press('Space');
        await page.keyboard.type('Third');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Fourth');

        await expect(page.locator('#editor ol').first()).toHaveAttribute('start', '3');
        await expect(page.locator('#editor ol li')).toHaveCount(2);
    });

    test('quotes and code blocks render with themed styles', async ({ session }) => {
        const { page } = session;
        await session.createNote('Quote and code', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('> Quoted wisdom');
        const quote = page.locator('#editor blockquote');
        await expect(quote).toHaveText('Quoted wisdom');
        const quoteBorder = await quote.evaluate(
            (el) => parseFloat(getComputedStyle(el).borderLeftWidth)
        );
        expect(quoteBorder).toBeGreaterThanOrEqual(2);

        // Leave the quote (Enter on the empty quote line lifts the caret out).
        await page.keyboard.press('Enter');
        await page.keyboard.press('Enter');
        await page.keyboard.type('```');
        await page.keyboard.press('Space'); // converts to a code block
        await page.keyboard.type('const answer = 42;');

        const codeBlock = page.locator('#editor pre');
        await expect(codeBlock).toContainText('const answer = 42;');
        const codeBackground = await codeBlock.evaluate(
            (el) => getComputedStyle(el).backgroundColor
        );
        expect(codeBackground).not.toBe('rgba(0, 0, 0, 0)');
    });

    test('Ctrl+; inserts a date/time stamp right at the caret', async ({ session }) => {
        const { page } = session;
        await session.createNote('Date stamp', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('Meeting notes ');
        await page.keyboard.press('Control+;');

        await expect(page.locator('#editor .ProseMirror')).toContainText(
            /Meeting notes \d{1,2} \w{3} \d{2}, \d{1,2}:\d{2} (am|pm)/
        );

        // The caret sits directly after the stamp.
        await page.keyboard.type('!');
        await expect(page.locator('#editor .ProseMirror')).toContainText(/(am|pm)!/);
    });

    test('Ctrl+; works even when the editor is not focused', async ({ session }) => {
        const { page } = session;
        await session.createNote('Stamp unfocused', '');
        await page.locator('#note-title-input').click();

        await page.keyboard.press('Control+;');

        // The stamp goes into the note body (the editor takes focus).
        await expect(page.locator('#editor .ProseMirror')).toContainText(
            /\d{1,2} \w{3} \d{2}, \d{1,2}:\d{2} (am|pm)/
        );
    });

    test('Ctrl+; in typewriter mode keeps the caret at its anchor', async ({ session }) => {
        const { page } = session;
        await session.createNote('Stamp typewriter', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await toggleTypewriter(page);
        await editable.click();

        for (let i = 1; i <= 20; i += 1) {
            await page.keyboard.type(`Journal entry line ${i}`);
            await page.keyboard.press('Enter');
        }
        await page.keyboard.press('Control+;');

        const caretLine = await measureCaretLine(page);
        expect(Math.abs(caretLine.lineMidFromTop - caretLine.editorHeight * 0.4)).toBeLessThan(40);
        await expect(page.locator('#editor .ProseMirror')).toContainText(
            /\d{1,2} \w{3} \d{2}, \d{1,2}:\d{2} (am|pm)/
        );
    });
});

