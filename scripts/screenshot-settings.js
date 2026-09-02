/**
 * Visual validation harness for the Settings popup.
 *
 * Launches the real app in an isolated temp data folder (same launch path as
 * the e2e suite), opens the Settings popup, and captures screenshots of the
 * states that matter for the redesign review:
 *   1-open-top.png      window with the popup open (entrance animation settled)
 *   2-panel-top.png     popup element only, scrolled to top
 *   3-stepper-hover.png hover state on a stepper button
 *   4-input-focus.png   focus ring on a text input
 *   5-toggle-on.png     typewriter toggle switched on
 *   6-docking-select.png popup scrolled to the Docking card (select chevrons)
 *   7-panel-bottom.png  popup scrolled to Data Storage / Note Recovery / Maintenance
 *   8-compact-window.png whole window resized below the 260px breakpoint
 *   9-compact-panel.png  popup element at compact size
 *
 * It also functionally exercises the new default width/height stepper
 * buttons (+10 / -10) and reports what was persisted to settings.json.
 *
 * Run:  node scripts/screenshot-settings.js
 * Shots land in  %TEMP%\quick-notes-settings-shots\
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchQuickNotes } = require('../tests/helpers/app-session');

const OUT_DIR = path.join(os.tmpdir(), 'quick-notes-settings-shots');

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
        // Let the window settle: first paint, fonts, titlebar measuring.
        await page.waitForTimeout(800);

        // 1 + 2. Open the popup and let the entrance animation finish.
        await session.toggleSettingsPanel();
        await page.locator('#settings-panel.visible').waitFor({ timeout: 10_000 });
        await page.waitForTimeout(400);
        await page.screenshot({ path: shot('1-open-top.png') });
        await page.locator('#settings-panel').screenshot({ path: shot('2-panel-top.png') });

        // 3. Functional check: the new default-width stepper (+10).
        const widthBefore = Number(await page.locator('#default-width-input').inputValue());
        await page.locator('#default-width-step-up').click();
        await page.waitForTimeout(300);
        const widthAfter = Number(await page.locator('#default-width-input').inputValue());
        if (widthAfter !== widthBefore + 10) {
            throw new Error(`Width stepper broken: ${widthBefore} -> ${widthAfter}`);
        }

        // ...and the new default-height stepper (-10).
        const heightBefore = Number(await page.locator('#default-height-input').inputValue());
        await page.locator('#default-height-step-down').click();
        await page.waitForTimeout(300);
        const heightAfter = Number(await page.locator('#default-height-input').inputValue());
        if (heightAfter !== heightBefore - 10) {
            throw new Error(`Height stepper broken: ${heightBefore} -> ${heightAfter}`);
        }
        const persisted = session.settingsOnDisk();
        console.log(
            `[steppers] width ${widthBefore} -> ${widthAfter}, ` +
            `height ${heightBefore} -> ${heightAfter}; ` +
            `persisted defaultWindowWidth=${persisted?.defaultWindowWidth} defaultWindowHeight=${persisted?.defaultWindowHeight}`
        );
        await page.locator('#settings-panel').screenshot({ path: shot('3-stepper-hover.png') });

        // 4. Focus ring on a number input.
        await page.locator('#transparency-input').focus();
        await page.waitForTimeout(300);
        await page.locator('#settings-panel').screenshot({ path: shot('4-input-focus.png') });

        // 5. Toggle on via its label row (the whole row is the click target).
        await page.locator('label[for="typewriter-mode-toggle"]').click();
        await page.waitForTimeout(300);
        await page.locator('#settings-panel').screenshot({ path: shot('5-toggle-on.png') });
        console.log(`[toggle] typewriterMode persisted=${session.settingsOnDisk()?.typewriterMode}`);
        // Put it back so the remaining shots show the default look.
        await page.locator('label[for="typewriter-mode-toggle"]').click();
        await page.waitForTimeout(200);

        // 6. Scroll the Docking card into view (custom select chevron styling).
        await page.locator('#dock-side-select').evaluate((el) => {
            el.closest('.settings-section').scrollIntoView({ block: 'start' });
        });
        await page.waitForTimeout(400);
        await page.locator('#settings-panel').screenshot({ path: shot('6-docking-select.png') });

        // 7. Scroll to the bottom cards (sticky header must stay pinned).
        await page.locator('#settings-panel').evaluate((el) => {
            el.scrollTop = el.scrollHeight;
        });
        await page.waitForTimeout(400);
        await page.locator('#settings-panel').screenshot({ path: shot('7-panel-bottom.png') });

        // 8 + 9. Compact window below the 260px breakpoint.
        await session.electronApp.evaluate(({ BrowserWindow }, bounds) => {
            BrowserWindow.getAllWindows()[0].setBounds(bounds);
        }, { width: 230, height: 560 });
        await page.waitForTimeout(800); // titlebar overflow re-measures
        await page.screenshot({ path: shot('8-compact-window.png') });
        await page.locator('#settings-panel').screenshot({ path: shot('9-compact-panel.png') });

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
