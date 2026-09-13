/**
 * E2E: find in note (Ctrl+Shift+F) — substring matching, wrap-around
 * navigation, the "N of M" count, highlight decorations, and the safety
 * invariant that searching never changes the note text or writes to disk
 * (highlights are ProseMirror decorations, never document content).
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('../helpers/fixtures');

const EDITOR = '#editor [contenteditable="true"]';
const BAR = '#note-search-bar';
const INPUT = '#note-search-input';
const COUNT = '#note-search-count';
const TOGGLE = '#note-search-btn';
const CLOSE = '#note-search-close-btn';

test.describe('Find in note', () => {
    test('Ctrl+Shift+F opens the bar, "sea" finds search/asea/aseaaas, Enter and Shift+Enter wrap around', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find basics', 'search asea aseaaas');
        await page.locator(EDITOR).click();
        await page.keyboard.press('Control+End'); // deterministic caret: end of the note

        await page.keyboard.press('Control+Shift+F');
        await expect(page.locator(BAR)).toBeVisible();
        // Keyboard-first: focus lands in the input; the toggle reflects state.
        await expect(page.locator(INPUT)).toBeFocused();
        await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'true');

        // The caret is past the last match, so the first active match wraps
        // around to the beginning: "1 of 3" on "search".
        await page.keyboard.type('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 3');
        await expect(page.locator('.search-match')).toHaveCount(3);
        // Each highlight wraps exactly the matched substring ("sea" inside
        // search/asea/aseaaas) — never the whole word.
        await expect(page.locator('.search-match')).toHaveText(['sea', 'sea', 'sea']);
        await expect(page.locator('.search-match-active')).toHaveCount(1);
        // The caret is past the last match → the first match is active.
        await expect(page.locator('.search-match').nth(0)).toHaveClass(/search-match-active/);

        // Enter walks the active emphasis forward through the spans...
        await page.keyboard.press('Enter');
        await expect(page.locator(COUNT)).toHaveText('2 of 3');
        await expect(page.locator('.search-match').nth(1)).toHaveClass(/search-match-active/);
        await page.keyboard.press('Enter');
        await expect(page.locator(COUNT)).toHaveText('3 of 3');
        await expect(page.locator('.search-match').nth(2)).toHaveClass(/search-match-active/);
        // ...and wraps: the match after the last is the first again.
        await page.keyboard.press('Enter');
        await expect(page.locator(COUNT)).toHaveText('1 of 3');
        await expect(page.locator('.search-match').nth(0)).toHaveClass(/search-match-active/);

        // Shift+Enter walks backwards, also wrapping past the first match.
        await page.keyboard.press('Shift+Enter');
        await expect(page.locator(COUNT)).toHaveText('3 of 3');
        await expect(page.locator('.search-match').nth(2)).toHaveClass(/search-match-active/);
        await page.keyboard.press('Shift+Enter');
        await expect(page.locator(COUNT)).toHaveText('2 of 3');
        await expect(page.locator('.search-match').nth(1)).toHaveClass(/search-match-active/);

        // The count announces updates to screen readers.
        await expect(page.locator(COUNT)).toHaveAttribute('aria-live', 'polite');
    });

    test('matching is case-insensitive, literal for regex characters, and shows "No matches" honestly', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find literal', 'Sea the sEa a.b axb (x) 100%');
        await page.locator(EDITOR).click();
        await page.keyboard.press('Control+End');

        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('sea'); // case-insensitive: Sea + sEa
        await expect(page.locator(COUNT)).toHaveText('1 of 2');

        // The input keeps focus — Ctrl+A selects the query, typing replaces it.
        await page.keyboard.press('Control+a');
        await page.keyboard.type('a.b'); // literal dot: "a.b", never "axb"
        await expect(page.locator(COUNT)).toHaveText('1 of 1');
        await expect(page.locator('.search-match-active')).toHaveText('a.b');

        await page.keyboard.press('Control+a');
        await page.keyboard.type('(x)'); // parentheses are literal
        await expect(page.locator(COUNT)).toHaveText('1 of 1');
        await expect(page.locator('.search-match-active')).toHaveText('(x)');

        await page.keyboard.press('Control+a');
        await page.keyboard.type('100%'); // % is literal
        await expect(page.locator(COUNT)).toHaveText('1 of 1');

        await page.keyboard.press('Control+a');
        await page.keyboard.type('zzz'); // honest empty state
        await expect(page.locator(COUNT)).toHaveText('No matches');
        await expect(page.locator('.search-match')).toHaveCount(0);
        // Navigating with no matches is a safe no-op.
        await page.keyboard.press('Enter');
        await page.keyboard.press('Shift+Enter');
        await expect(page.locator(COUNT)).toHaveText('No matches');
        await expect(page.locator('.search-match')).toHaveCount(0);
    });

    test('highlights recompute live while typing in the note', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find live', 'search asea');
        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 2');

        // Type another "sea" into the note while the bar stays open — the
        // count and highlights must follow the edit immediately.
        await page.locator(EDITOR).click();
        await page.keyboard.press('Control+Home');
        await page.keyboard.type('sea ');
        await expect(page.locator(COUNT)).toHaveText('1 of 3');
        await expect(page.locator('.search-match')).toHaveCount(3);
    });

    test('Esc and the × button close the bar and clear every highlight; Esc restores editor focus; reopening keeps the query', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find close', 'search asea');
        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 2');

        // Esc closes, drops all yellow, and hands focus back to the editor.
        await page.keyboard.press('Escape');
        await expect(page.locator(BAR)).toBeHidden();
        await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('.search-match')).toHaveCount(0);
        await expect(page.locator(EDITOR)).toBeFocused();

        // Reopening re-runs the kept query — no retyping.
        await page.keyboard.press('Control+Shift+F');
        await expect(page.locator(INPUT)).toHaveValue('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 2');

        // The × button closes too (focus policy: plain close, no restore).
        await page.locator(CLOSE).click();
        await expect(page.locator(BAR)).toBeHidden();
        await expect(page.locator('.search-match')).toHaveCount(0);

        // The magnifier button toggles: open, then close with focus restored.
        await page.locator(TOGGLE).click();
        await expect(page.locator(BAR)).toBeVisible();
        await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator(INPUT)).toBeFocused();
        await page.locator(TOGGLE).click();
        await expect(page.locator(BAR)).toBeHidden();
        await expect(page.locator(EDITOR)).toBeFocused();
        await expect(page.locator('.search-match')).toHaveCount(0);
    });

    test('searching never changes the note text and never writes to disk (decorations only)', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find safety', 'search asea aseaaas');
        await session.saveNow(); // flush everything → a clean baseline on disk

        const noteFiles = session.listNoteFiles();
        expect(noteFiles).toHaveLength(1);
        const notePath = path.join(session.notesDir, noteFiles[0]);
        const fileBefore = fs.readFileSync(notePath, 'utf8');
        const mtimeBefore = fs.statSync(notePath).mtimeMs;
        const htmlBefore = await page.locator(EDITOR).innerHTML();
        const textBefore = await page.locator(EDITOR).textContent();

        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 3');
        // Walk forward six times (two full wrap-around cycles) and back three.
        for (let i = 0; i < 6; i += 1) await page.keyboard.press('Enter');
        for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+Enter');
        await expect(page.locator(COUNT)).toHaveText('1 of 3');
        await expect(page.locator('.search-match')).toHaveCount(3);

        // The rendered text is identical — highlights are overlays, not content.
        expect(await page.locator(EDITOR).textContent()).toBe(textBefore);

        // Closing removes the decoration spans: the DOM is byte-identical
        // to the pre-search markup.
        await page.keyboard.press('Escape');
        await expect(page.locator(BAR)).toBeHidden();
        expect(await page.locator(EDITOR).innerHTML()).toBe(htmlBefore);

        // Give any phantom debounced save (1.5s) time to misfire, then prove
        // the note file was never touched by the search.
        await page.waitForTimeout(2_600);
        expect(fs.statSync(notePath).mtimeMs).toBe(mtimeBefore);
        const fileAfter = fs.readFileSync(notePath, 'utf8');
        expect(fileAfter).toBe(fileBefore);
        expect(fileAfter).not.toContain('search-match');
    });

    test('switching notes closes the search and clears highlights', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find switch A', 'search asea');
        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 2');

        // Creating a second note swaps the editor content — the find bar
        // must not survive the switch (highlights belong to ONE note).
        await session.createNote('Find switch B', 'unrelated text');
        await expect(page.locator(BAR)).toBeHidden();
        await expect(page.locator(TOGGLE)).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('.search-match')).toHaveCount(0);
        await expect(page.locator(COUNT)).toHaveText('');
    });

    test('an empty note reports No matches and navigation is a safe no-op', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find empty', '');
        // Focus is still in the title input — the shortcut works from anywhere.
        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('anything');
        await expect(page.locator(COUNT)).toHaveText('No matches');
        await expect(page.locator('.search-match')).toHaveCount(0);

        await page.keyboard.press('Enter');
        await page.keyboard.press('Shift+Enter');
        await expect(page.locator(COUNT)).toHaveText('No matches');

        // Clearing the query returns the label to the blank state.
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Delete');
        await expect(page.locator(COUNT)).toHaveText('');
        await expect(page.locator('.search-match')).toHaveCount(0);
    });

    test('the bar stays intact at the narrowest floating width (200px)', async ({ session }) => {
        const { page } = session;

        await session.createNote('Find narrow', 'sea search asea seaside SEA coastal');
        await page.locator(EDITOR).click();
        await page.keyboard.press('Control+End');
        await page.keyboard.press('Control+Shift+F');
        await page.keyboard.type('sea');
        await expect(page.locator(COUNT)).toHaveText('1 of 5');

        // Shrink to the floating minimum: the input absorbs the squeeze, the
        // count label may ellipsize, but nothing may spill out of the bar.
        await session.electronApp.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].setBounds({ width: 200, height: 420 });
        });
        await page.waitForTimeout(600); // titlebar overflow re-measures
        await expect(page.locator(BAR)).toBeVisible();
        await expect(page.locator(INPUT)).toBeVisible();

        const layout = await page.evaluate(() => {
            const bar = document.getElementById('note-search-bar');
            const right = (id) => document.getElementById(id).getBoundingClientRect().right;
            return {
                overflow: bar.scrollWidth - bar.clientWidth,
                windowWidth: window.innerWidth,
                nextRight: right('note-search-next-btn'),
                closeRight: right('note-search-close-btn'),
            };
        });
        expect(layout.overflow).toBeLessThanOrEqual(1);
        expect(layout.nextRight).toBeLessThanOrEqual(layout.windowWidth);
        expect(layout.closeRight).toBeLessThanOrEqual(layout.windowWidth);

        // And it still works at that width: Enter steps to the next match.
        await page.keyboard.press('Enter');
        await expect(page.locator(COUNT)).toHaveText('2 of 5');
    });
});