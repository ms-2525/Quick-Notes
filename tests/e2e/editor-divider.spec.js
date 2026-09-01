/**
 * E2E: divider (--- + Space) stress tests — the horizontal rule treated as a
 * whole element, the way a normal editor (Notion/Obsidian) behaves.
 *
 * Regression guards:
 * - Text typed before and after a divider survives; the divider can be
 *   inserted between two existing lines without touching either line.
 * - Deleting a divider that sits in the MIDDLE of a note takes ONE press:
 *   Backspace at the start of the line below, or Delete at the end of the
 *   line above, removes the rule. (ProseMirror's default is a silent
 *   two-step "select, then delete" that feels like a dead key.)
 * - Clicking a divider selects it visibly; Delete/typing then act on the
 *   selection like on any selected element.
 * - Look-alike input must NOT convert: `---` mid-sentence, `----`, and `---`
 *   inside a bullet list all stay literal text.
 * - Undo brings the dashes back; redo restores the rule; dividers survive
 *   save, note switching, and a full app restart.
 * - A divider under a heading stops the collapsible-heading fold: collapsing
 *   hides content above the rule only.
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

/** Creates a note holding [Alpha, divider, Beta] and returns the page. */
async function createAlphaDividerBeta(page, session, title) {
    await session.createNote(title, '');
    const editable = page.locator('#editor [contenteditable="true"]');
    await editable.click();
    await page.keyboard.type('Alpha');
    await page.keyboard.press('Enter');
    await page.keyboard.type('---');
    await page.keyboard.press('Space');
    await page.keyboard.type('Beta');
    return editable;
}

test.describe('Divider (horizontal rule) stress tests', () => {
    test('text survives before and after a mid-note divider', async ({ session }) => {
        const { page } = session;
        await createAlphaDividerBeta(page, session, 'Divider around text');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(3);
        expect(blocks[0]).toContain('Alpha');
        expect(blocks[1].startsWith('<hr')).toBe(true);
        expect(blocks[2]).toContain('Beta');
    });

    test('a divider can be inserted between two existing lines', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider between lines', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('First');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Second');

        // Caret to the end of "First", then create the divider on a new line
        // between the two existing lines.
        await page.locator('#editor p', { hasText: 'First' }).first().click();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.keyboard.type('---');
        await page.keyboard.press('Space');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(3);
        expect(blocks[0]).toContain('First');
        expect(blocks[1].startsWith('<hr')).toBe(true);
        // The divider command parks the caret at the start of the next line —
        // typing must continue that line, not create a stray one.
        await page.keyboard.type('X');
        const after = await getDocumentBlocks(page);
        expect(after).toHaveLength(3);
        expect(after[2]).toContain('XSecond');
    });

    test('Backspace at the start of the line below deletes the divider in one press', async ({ session }) => {
        const { page } = session;
        await createAlphaDividerBeta(page, session, 'Divider backspace');

        await page.locator('#editor p', { hasText: 'Beta' }).first().click();
        await page.keyboard.press('Home');
        await page.keyboard.press('Backspace');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[0]).toContain('Alpha');
        expect(blocks[1]).toContain('Beta');
        // "Beta" keeps its own line; the caret stays at its start.
        await page.keyboard.type('X');
        expect((await getDocumentBlocks(page))[1]).toContain('XBeta');
    });

    test('Delete at the end of the line above removes the divider in one press', async ({ session }) => {
        const { page } = session;
        await createAlphaDividerBeta(page, session, 'Divider delete key');

        await page.locator('#editor p', { hasText: 'Alpha' }).first().click();
        await page.keyboard.press('End');
        await page.keyboard.press('Delete');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[0]).toContain('Alpha');
        expect(blocks[1]).toContain('Beta');
        // The caret stays at the end of "Alpha" after the rule is gone.
        await page.keyboard.type('X');
        expect((await getDocumentBlocks(page))[0]).toContain('AlphaX');
    });

    test('clicking a divider selects it visibly and Delete removes it', async ({ session }) => {
        const { page } = session;
        await createAlphaDividerBeta(page, session, 'Divider click select');

        const divider = page.locator('#editor hr');
        await divider.click();
        // Visible selection feedback — otherwise the next Delete feels random.
        await expect(divider).toHaveClass(/ProseMirror-selectednode/);

        await page.keyboard.press('Delete');
        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(2);
        expect(blocks[0]).toContain('Alpha');
        expect(blocks[1]).toContain('Beta');
    });

    test('typing with a divider selected replaces it like any selection', async ({ session }) => {
        const { page } = session;
        await createAlphaDividerBeta(page, session, 'Divider type over');

        await page.locator('#editor hr').click();
        await page.keyboard.type('X');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(3);
        expect(blocks[1]).toContain('X');
        expect(blocks[0]).toContain('Alpha');
        expect(blocks[2]).toContain('Beta');
    });

    test('arrow keys step over the divider', async ({ session }) => {
        const { page } = session;
        await createAlphaDividerBeta(page, session, 'Divider arrows');

        await page.locator('#editor p', { hasText: 'Alpha' }).first().click();
        await page.keyboard.press('End');
        // Down from the line above lands ON the rule (selected, like an
        // image in Notion) — visible, and it can be deleted from there.
        await page.keyboard.press('ArrowDown');
        const divider = page.locator('#editor hr');
        await expect(divider).toHaveClass(/ProseMirror-selectednode/);
        // Down again moves past it into "Beta" — at the START of the line,
        // where typing continues the line.
        await page.keyboard.press('ArrowDown');
        await page.keyboard.type('Y');
        expect((await getDocumentBlocks(page))[2]).toContain('YBeta');
    });

    test('--- typed mid-sentence stays literal text', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider mid sentence', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        // The Typography extension rewrites `--` into an em dash as it is
        // typed, so mid-sentence dashes become `—-`. That autocorrect is by
        // design; what must NOT happen is a divider appearing mid-sentence.
        await page.keyboard.type('Price---');
        await page.keyboard.press('Space');

        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(1);
        expect(blocks[0]).toContain('Price—-');
    });

    test('four dashes stay literal text', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider four dashes', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('----');
        await page.keyboard.press('Space');

        // Only the exact `---` (+ Space) sequence makes a divider; four
        // dashes are autocorrected dash characters, never a rule.
        const blocks = await getDocumentBlocks(page);
        expect(blocks).toHaveLength(1);
        expect(blocks[0]).toContain('—');
    });

    test('--- inside a bullet list stays literal text and never corrupts the list', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider inside list', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('-');
        await page.keyboard.press('Space');
        await page.keyboard.type('Item');
        await page.keyboard.press('Enter');
        // Second (empty) list item: a divider here would render as a stray
        // line under a bullet — it must stay literal dashes instead.
        await page.keyboard.type('---');
        await page.keyboard.press('Space');

        await expect(page.locator('#editor hr')).toHaveCount(0);
        await expect(page.locator('#editor ul li')).toHaveCount(2);
        // The list stays fully functional afterwards.
        await page.keyboard.type('tail');
        const secondItem = page.locator('#editor ul li').nth(1);
        await expect(secondItem).toContainText('—-');
        await expect(secondItem).toContainText('tail');
    });

    test('two dividers in a row are allowed and stay typeable', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider double', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('---');
        await page.keyboard.press('Space');
        await page.keyboard.press('Enter');
        await page.keyboard.type('---');
        await page.keyboard.press('Space');
        await page.keyboard.type('End text');

        const blocks = await getDocumentBlocks(page);
        expect(blocks.filter((block) => block.startsWith('<hr'))).toHaveLength(2);
        expect(blocks[blocks.length - 1]).toContain('End text');
        // No parade of stray blank lines around the rules.
        expect(blocks.length).toBeLessThanOrEqual(4);
    });

    test('undo brings the dashes back; redo restores the divider', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider undo', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('Hi');
        await page.keyboard.press('Enter');
        // Human-paced dashes: ProseMirror groups transactions typed within
        // ~500 ms into ONE undo step. At robot speed the dashes and the
        // conversion merge, and a single Ctrl+Z wipes the whole line — not
        // what a person experiences. The pause keeps undo behaving like it
        // does for real typing.
        await page.keyboard.type('---', { delay: 120 });
        await page.waitForTimeout(600);
        await page.keyboard.press('Space');
        await expect(page.locator('#editor hr')).toHaveCount(1);

        await page.keyboard.press('Control+z');
        await expect(page.locator('#editor hr')).toHaveCount(0);
        // One undo restores the typed dashes (Typography shows them as `—-`)
        // — no extra presses needed to get rid of the rule.
        await expect(page.locator('#editor .ProseMirror')).toContainText('—-');

        await page.keyboard.press('Control+Shift+z');
        await expect(page.locator('#editor hr')).toHaveCount(1);
    });

    test('a divider under a heading stops the fold and stays visible when collapsed', async ({ session }) => {
        const { page } = session;
        await session.createNote('Divider fold boundary', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();

        await page.keyboard.type('##');
        await page.keyboard.press('Space');
        await page.keyboard.type('Section');
        await page.keyboard.press('Enter');
        await page.keyboard.type('para one');
        await page.keyboard.press('Enter');
        await page.keyboard.type('---');
        await page.keyboard.press('Space');
        await page.keyboard.type('after line');

        const heading = page.locator('#editor h2').first();
        const box = await heading.boundingBox();
        const foldClick = () =>
            page.mouse.click(box.x - 10, box.y + box.height / 2, { clickCount: 1 });

        // Natural click on the text first (keeps the fold-zone click reliable).
        await page.mouse.click(box.x + 60, box.y + box.height / 2, { clickCount: 1 });
        await foldClick();
        await expect(heading).toHaveClass(/collapsed/);

        // Only the paragraph above the rule hides; the divider and everything
        // after it stay visible — the rule is a fold boundary.
        const hiddenTags = await page.evaluate(() =>
            Array.from(document.querySelectorAll('#editor .heading-hidden')).map((el) => el.tagName)
        );
        expect(hiddenTags).toEqual(['P']);
        expect(
            await page.evaluate(
                () => getComputedStyle(document.querySelector('#editor hr')).display
            )
        ).not.toBe('none');

        // Expand again — everything comes back.
        await page.mouse.click(box.x + 60, box.y + box.height / 2, { clickCount: 1 });
        await foldClick();
        await expect(heading).not.toHaveClass(/collapsed/);
        await expect(page.locator('#editor .ProseMirror')).toContainText('after line');
    });

    test('a divider survives save, note switching, and a full app restart', async ({ session }) => {
        let { page } = session;
        await session.createNote('Divider persistence', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('Alpha');
        await page.keyboard.press('Enter');
        await page.keyboard.type('---');
        await page.keyboard.press('Space');
        await page.keyboard.type('Beta');
        await session.saveNow();

        // The rule is written to the note file on disk as real <hr> HTML.
        expect(session.readAllNoteText()).toContain('<hr');

        // A second note, then back to the first — the rule must reload intact.
        await session.createNote('Divider other note', 'Plain text');
        await session.openNotesPanel();
        await session.noteRow('Divider persistence').click();
        await expect(page.locator('#editor hr')).toHaveCount(1);
        await expect(page.locator('#editor .ProseMirror')).toContainText('Beta');

        // Full app restart against the same data folder.
        await session.restart();
        ({ page } = session); // restart() replaced the app window
        await session.openNotesPanel();
        await session.noteRow('Divider persistence').click();
        await expect(page.locator('#editor hr')).toHaveCount(1);
        await expect(page.locator('#editor .ProseMirror')).toContainText('Beta');
    });
});