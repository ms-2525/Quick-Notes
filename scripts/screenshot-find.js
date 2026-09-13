/**
 * Visual validation harness for the Find-in-note bar.
 *
 * Launches the real app in an isolated temp data folder (same launch path as
 * the e2e suite) and captures screenshots of every find-bar state that
 * matters for UI review:
 *   1-bar-open-empty.png     bar just opened (placeholder, focus ring)
 *   2-matches-found.png      "sea" matches with the active highlight
 *   3-no-matches.png         the honest "No matches" state
 *   4-narrow-200px.png       narrowest floating window: nothing may clip
 *   5-narrow-reopen.png      find bar at 200px with a query and matches
 *
 * Run:  node scripts/screenshot-find.js
 * Shots land in  %TEMP%\quick-notes-find-shots\
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchQuickNotes } = require('../tests/helpers/app-session');

const OUT_DIR = path.join(os.tmpdir(), 'quick-notes-find-shots');

const EDITOR = '#editor [contenteditable="true"]';
const BAR = '#note-search-bar';
const INPUT = '#note-search-input';
const COUNT = '#note-search-count';

/** Same benign-error filter the e2e fixture uses (file:// pages ship no favicon). */
function unexpectedConsoleErrors(session) {
    return session.consoleErrors.filter((text) => !/favicon/i.test(text));
}

async function main() {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const session = await launchQuickNotes();
    const { page } = session;
    const shot = (name) => path.join(OUT_DIR, name);

    try {
        await page.waitForTimeout(800);

        // A note with plenty of "sea" hits (plus case variants).
        await session.createNote('Find UI review', 'sea search asea seaside SEA coastal');
        await page.locator(EDITOR).click();
        await page.keyboard.press('Control+End');

        // 1. Bar just opened: placeholder + focus ring on the input.
        await page.keyboard.press('Control+Shift+F');
        await page.locator(BAR).waitFor({ state: 'visible', timeout: 10_000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot('1-bar-open-empty.png') });

        // 2. Matches found with the active highlight on the first hit.
        await page.keyboard.type('sea');
        await page.locator(COUNT).filter({ hasText: ' of ' }).waitFor({ timeout: 10_000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot('2-matches-found.png') });

        // 3. The honest empty state.
        await page.keyboard.press('Control+a');
        await page.keyboard.type('zzz');
        await page.locator(COUNT).filter({ hasText: 'No matches' }).waitFor({ timeout: 10_000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot('3-no-matches.png') });
        await page.keyboard.press('Escape');

        // 4 + 5. Narrowest floating window (200px): open the bar twice —
        // empty and with a live query — nothing may clip or overflow.
        await session.electronApp.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows()[0].setBounds({ width: 200, height: 420 });
        });
        await page.waitForTimeout(800); // titlebar overflow re-measures
        await page.keyboard.press('Control+Shift+F');
        await page.locator(BAR).waitFor({ state: 'visible', timeout: 10_000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot('4-narrow-200px.png') });

        await page.keyboard.type('sea');
        await page.locator(COUNT).filter({ hasText: ' of ' }).waitFor({ timeout: 10_000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: shot('5-narrow-reopen.png') });

        // Overflow guard: report whether anything spills out of the bar.
        const overflow = await page.evaluate(() => {
            const bar = document.getElementById('note-search-bar');
            return {
                scrollWidth: bar.scrollWidth,
                clientWidth: bar.clientWidth,
                windowWidth: window.innerWidth,
            };
        });
        console.log(`[narrow] bar scrollWidth=${overflow.scrollWidth} clientWidth=${overflow.clientWidth} window=${overflow.windowWidth}`);

        const errors = unexpectedConsoleErrors(session);
        if (errors.length > 0) {
            throw new Error(`Renderer logged console errors: ${errors.join(' | ')}`);
        }

        console.log(`Done. Screenshots in ${OUT_DIR}`);
    } finally {
        await session.electronApp.close();
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});