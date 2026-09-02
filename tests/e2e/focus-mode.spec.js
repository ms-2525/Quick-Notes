/**
 * E2E: Focus Mode (F11 / titlebar toggle) — distraction-free writing view.
 *
 * Covers the chrome-hiding behavior, every toggle path (F11, titlebar button,
 * Escape, exit button), the titlebar button staying in sync, and a regression
 * guard for the fixed-padding bug that used to leave a ~200px text column on
 * the small floating window.
 */
const { test, expect } = require('../helpers/fixtures');

test.describe('Focus mode', () => {
    test('F11 hides the chrome, shows the exit button, and toggles back', async ({ session }) => {
        const { page } = session;

        await session.createNote('Focus target', 'focus body');

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);
        await expect(page.locator('#titlebar')).toBeHidden();
        await expect(page.locator('.bottom-bar')).toBeHidden();
        await expect(page.locator('#status-bar')).toBeHidden();
        await expect(page.locator('#editor')).toBeVisible();
        await expect(page.locator('#focus-mode-exit-btn')).toBeVisible();

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).not.toHaveClass(/focus-mode/);
        await expect(page.locator('#titlebar')).toBeVisible();
        await expect(page.locator('#focus-mode-exit-btn')).toBeHidden();
    });

    test('titlebar button enters focus mode and the exit button leaves it', async ({ session }) => {
        const { page } = session;

        await page.locator('#focus-toggle-btn').click();
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);
        await expect(page.locator('#focus-mode-exit-btn')).toBeVisible();
        await expect(page.locator('#editor [contenteditable="true"]')).toBeVisible();

        await page.locator('#focus-mode-exit-btn').click();
        await expect(page.locator('#app')).not.toHaveClass(/focus-mode/);
        await expect(page.locator('#titlebar')).toBeVisible();
    });

    test('Escape exits focus mode', async ({ session }) => {
        const { page } = session;

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        await page.keyboard.press('Escape');
        await expect(page.locator('#app')).not.toHaveClass(/focus-mode/);
    });

    test('button active state mirrors F11 toggling in both directions', async ({ session }) => {
        const { page } = session;

        await page.keyboard.press('F11');
        await expect(page.locator('#focus-toggle-btn')).toHaveClass(/active/);

        await page.keyboard.press('F11');
        await expect(page.locator('#focus-toggle-btn')).not.toHaveClass(/active/);
    });

    test('focus mode keeps the text column usable on the small floating window', async ({ session }) => {
        const { page } = session;

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        // Regression 1: focus mode used fixed 60px/80px padding, which left a
        // ~200px text column inside the 360px floating window.
        // Regression 2: it then scaled down but still framed the text; the
        // user asked for virtually no frame, so BOTH spacing layers (the
        // editor-area padding and the editor's own padding) must be
        // near-zero, governed by --focus-mode-edge-gap.
        const metrics = await page.evaluate(() => {
            const area = document.querySelector('.editor-area');
            const editor = document.querySelector('.editor');
            const areaStyle = getComputedStyle(area);
            const editorStyle = getComputedStyle(editor);
            const paddingLeft = parseFloat(areaStyle.paddingLeft);
            const paddingRight = parseFloat(areaStyle.paddingRight);
            return {
                windowWidth: window.innerWidth,
                areaPaddingLeft: paddingLeft,
                editorPaddingLeft: parseFloat(editorStyle.paddingLeft),
                textColumnWidth: area.clientWidth - paddingLeft - paddingRight,
            };
        });

        expect(metrics.areaPaddingLeft, 'focus mode area padding is near-zero').toBeLessThanOrEqual(8);
        expect(metrics.editorPaddingLeft, 'focus mode editor padding is near-zero').toBeLessThanOrEqual(8);
        expect(
            metrics.textColumnWidth,
            'text column keeps most of the window width'
        ).toBeGreaterThan(metrics.windowWidth * 0.6);
    });

    test('heading fold toggles stay visible and clickable in focus mode', async ({ session }) => {
        const { page } = session;

        await session.createNote('Focus folds', '');
        const editable = page.locator('#editor [contenteditable="true"]');
        await editable.click();
        await page.keyboard.type('#');
        await page.keyboard.press('Space');
        await page.keyboard.type('Section');
        await page.keyboard.press('Enter');
        await page.keyboard.type('Body under the heading');

        const heading = page.locator('#editor h1').first();
        const normalBox = await heading.boundingBox();

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        // Invariant: the text start never moves sideways when F11 toggles —
        // the focus-mode gutter reproduces normal mode's 22px text offset,
        // so the fold tabs sit at the same spot in both modes.
        const focusBox = await heading.boundingBox();
        expect(
            Math.abs(focusBox.x - normalBox.x),
            'text start is identical with focus mode on and off'
        ).toBeLessThanOrEqual(1);

        // Regression: the fold toggle hangs 16px LEFT of the heading text, so
        // the collapsed 4px focus frame used to clip it (and its 20px click
        // zone) outside the window — no way to see or use the toggles. The
        // focus-mode left gutter must keep both reachable.
        const box = focusBox;
        await page.mouse.click(box.x - 10, box.y + box.height / 2, { clickCount: 1 });
        await expect(heading).toHaveClass(/collapsed/);
        await expect(page.locator('#editor .heading-hidden')).toHaveCount(1);

        // Expand again: a text click first (see editor-elements.spec.js for
        // why), then the fold zone.
        await page.mouse.click(box.x + 60, box.y + box.height / 2, { clickCount: 1 });
        await page.mouse.click(box.x - 10, box.y + box.height / 2, { clickCount: 1 });
        await expect(heading).not.toHaveClass(/collapsed/);
        await expect(page.locator('#editor .heading-hidden')).toHaveCount(0);
    });

    test('quick menu mirrors toggle state and forwards actions to the titlebar buttons', async ({ session }) => {
        const { page } = session;

        await session.createNote('Menu check', 'focus menu body');
        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        await page.locator('#focus-menu-btn').click();
        await expect(page.locator('#focus-menu-popup')).toBeVisible();

        // Panels are hidden by design in Focus Mode, so the actions that
        // would open them (Settings, Show All Notes) must not be offered at
        // all — forwarding their clicks used to open them invisibly, and
        // Show All Notes even blanked the window.
        await expect(
            page.locator('#focus-menu-popup [data-forward-target="#settings-btn"]')
        ).toHaveCount(0);
        await expect(
            page.locator('#focus-menu-popup [data-forward-target="#notes-view-btn"]')
        ).toHaveCount(0);

        // Typewriter starts off: no dot. Picking it flips the REAL titlebar
        // button (one implementation of the action) and closes the menu.
        // Scoped to #focus-menu-popup: the titlebar ⋮ overflow menu hosts a
        // mirrored copy of the same items.
        const typewriterItem = page.locator(
            '#focus-menu-popup .focus-menu-item[data-forward-target="#typewriter-toggle-btn"]'
        );
        await expect(typewriterItem).not.toHaveClass(/is-on/);
        await typewriterItem.click();

        await expect(page.locator('#typewriter-toggle-btn')).toHaveClass(/active/);
        await expect(page.locator('#focus-menu-popup')).toBeHidden();

        // Reopening shows the new state as a lit dot.
        await page.locator('#focus-menu-btn').click();
        await expect(page.locator('#focus-menu-popup')).toBeVisible();
        await expect(typewriterItem).toHaveClass(/is-on/);

        // Escape closes just the menu — focus mode itself stays on.
        await page.keyboard.press('Escape');
        await expect(page.locator('#focus-menu-popup')).toBeHidden();
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);
    });

    test('title row touches the body and hosts the exit ✕ and quick-menu ⋮', async ({ session }) => {
        const { page } = session;

        await session.createNote('Row check', 'focus row body');
        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        // The old 30px gap under the title is gone: title and body touch and
        // the wrapper's 1px border-bottom is the only divider.
        const metrics = await page.evaluate(() => {
            const style = getComputedStyle(document.querySelector('.note-title-wrapper'));
            return {
                marginBottom: parseFloat(style.marginBottom),
                borderBottomWidth: parseFloat(style.borderBottomWidth),
            };
        });
        expect(metrics.marginBottom).toBe(0);
        // Display scaling can rasterise the 1px border below 1 computed px;
        // what matters is that a divider still exists at all.
        expect(metrics.borderBottomWidth).toBeGreaterThan(0);

        // Both row controls are visible in focus mode; the popup starts shut.
        await expect(page.locator('#focus-mode-exit-btn')).toBeVisible();
        await expect(page.locator('#focus-menu-btn')).toBeVisible();
        await expect(page.locator('#focus-menu-popup')).toBeHidden();

        // Back in normal mode the quick-menu button disappears again (the
        // real titlebar takes over).
        await page.keyboard.press('F11');
        await expect(page.locator('#focus-menu-btn')).toBeHidden();
        await expect(page.locator('#focus-menu-popup')).toBeHidden();
    });

    test('the focus title keeps its normal font, left-aligned, and ellipsizes when long', async ({ session }) => {
        const { page } = session;

        await session.startNewNote();
        await page.locator('#note-title-input').fill(
            'A very long running note title that will never fit the narrow floating window at full size'
        );

        // Capture what "normal mode" looks like before entering focus mode.
        // inlineFontSize is what the Settings layer applied (default 14px) —
        // title-fit must leave it exactly as is.
        const normal = await page.evaluate(() => {
            const input = document.querySelector('#note-title-input');
            const style = getComputedStyle(input);
            return {
                fontSize: style.fontSize,
                textAlign: style.textAlign,
                inlineFontSize: input.style.fontSize,
            };
        });

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        // The title must render exactly like normal mode: same font (the
        // settings-driven size), left aligned.
        const focus = await page.evaluate(() => {
            const style = getComputedStyle(document.querySelector('#note-title-input'));
            return { fontSize: style.fontSize, textAlign: style.textAlign };
        });
        expect(focus.fontSize).toBe(normal.fontSize);
        expect(focus.textAlign).toBe('left');

        // A long title never changes size — CSS clips the tail with an
        // ellipsis. (scrollWidth still reports the full text width — it
        // measures layout, not what the ellipsis paints.)
        await expect.poll(() => page.evaluate(() =>
            document.querySelector('#note-title-input').classList.contains('title-fit-ellipsis')
        ), { message: 'long title clips with the ellipsis class' }).toBe(true);

        // Leaving focus mode clears the fit class, and the inline font is
        // still exactly what Settings applied — title-fit never touched it.
        await page.keyboard.press('F11');
        await expect(page.locator('#app')).not.toHaveClass(/focus-mode/);
        await expect.poll(() => page.evaluate(() =>
            document.querySelector('#note-title-input').classList.contains('title-fit-ellipsis')
        ), { message: 'ellipsis class cleared outside focus mode' }).toBe(false);
        expect(await page.evaluate(() =>
            document.querySelector('#note-title-input').style.fontSize
        )).toBe(normal.inlineFontSize);
    });
});
