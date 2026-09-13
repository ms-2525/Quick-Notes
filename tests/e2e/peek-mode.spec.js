/**
 * E2E: Peek Mode — collapse to the title bar strip on blur, expand on hover,
 * click pins the window open until focus is lost. In Focus Mode the note
 * title becomes the collapsed strip, and that title is a read-only window
 * drag handle (drag to move; it never starts a rename).
 */
const { test, expect } = require('../helpers/fixtures');

/**
 * Helper windows (used to steal OS focus) can exist during a test, and
 * Electron's getAllWindows() order is not creation-stable — so every helper
 * below picks the note window by its page URL marker, never by index.
 * (A string arg is used because evaluate args must be serializable.)
 */
const NOTE_WINDOW_URL_MARKER = 'index.html';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Reads the full window rect {x, y, width, height} from the main process.
 * `getWindowBounds` above deliberately keeps only the size for the height
 * assertions; settling needs the position too (a glide also moves x/y when
 * the expanded bounds are clamped to the work area).
 */
async function getWindowRect(session) {
    return session.electronApp.evaluate(({ BrowserWindow }, urlMarker) => {
        const all = BrowserWindow.getAllWindows();
        const win = all.find(
            (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
        ) || all[0];
        return win ? win.getBounds() : null;
    }, NOTE_WINDOW_URL_MARKER);
}

/**
 * Waits until the window rect holds still — i.e. any in-flight peek glide has
 * settled — before a test parks or moves the window. Moving mid-glide used to
 * race the tween's next frame, which wrote the stale position back and made
 * the OS-cursor hover miss the strip (the observed flake). Production code
 * also cancels a glide on external moves now; this wait keeps the spec
 * deterministic either way, because the move is issued only at the settle.
 */
async function waitForWindowSettle(session, { stableSamples = 2, timeoutMs = 5000 } = {}) {
    const sameRect = (a, b) =>
        a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

    let previous = await getWindowRect(session);
    let stable = 0;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        await sleep(50);
        const current = await getWindowRect(session);
        stable = sameRect(previous, current) ? stable + 1 : 0;
        if (stable >= stableSamples) return current;
        previous = current;
    }
    throw new Error('waitForWindowSettle: window bounds never stabilized');
}

/**
 * The main process polls the REAL OS cursor while peek mode is on (drag
 * regions never deliver DOM events, so polling is the only reliable hover
 * signal there). If the physical cursor happens to sit over the window during
 * a test, that feed would keep the strip open — so before stealing focus we
 * park the window far away from the cursor to make collapse deterministic.
 */
async function dodgeOsCursor(session) {
    await waitForWindowSettle(session);
    await session.electronApp.evaluate(({ BrowserWindow, screen }, urlMarker) => {
        const win = BrowserWindow.getAllWindows().find(
            (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
        );
        if (!win) return;
        const cursor = screen.getCursorScreenPoint();
        const bounds = win.getBounds();
        const cursorInside =
            cursor.x >= bounds.x && cursor.x <= bounds.x + bounds.width &&
            cursor.y >= bounds.y && cursor.y <= bounds.y + bounds.height;
        if (cursorInside) {
            // The offsets exceed the window size, so the cursor is guaranteed
            // to end up outside the moved window.
            win.setPosition(bounds.x + 900, Math.max(bounds.y, 40) + 700);
        }
    }, NOTE_WINDOW_URL_MARKER);
}

/**
 * Steals OS focus the way a click on another window does. Win32's
 * `BrowserWindow.blur()` is unreliable on programmatically focused windows —
 * isFocused() can stay true and no blur event ever fires — and even a helper
 * window's activation can be refused once by Windows' foreground lock. So
 * this retries with a fresh helper until the note window verifiably lost OS
 * focus, and fails loudly if the desktop refuses every attempt. The helper
 * must stay alive until the blur-driven assertions finish (destroying it
 * hands focus back), so call `disposeFocusHelper` when done with the state.
 *
 * The helper sits ON-SCREEN (top-left corner, tiny) instead of off-screen:
 * Windows demotes an off-screen foreground window after a moment, which
 * silently hands focus BACK to the note window — peek then fires its
 * focus-regain expand and the collapse assertions race a bounce they cannot
 * see (observed while debugging the peek suite). A shown on-screen helper
 * holds the foreground stably for the life of the test.
 */
async function blurWindow(session) {
    const isNoteFocused = () => session.electronApp.evaluate(
        ({ BrowserWindow }, urlMarker) => {
            const win = BrowserWindow.getAllWindows().find(
                (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
            );
            return win ? win.isFocused() : false;
        },
        NOTE_WINDOW_URL_MARKER
    );

    for (let attempt = 0; attempt < 8; attempt += 1) {
        await session.electronApp.evaluate(({ BrowserWindow }) => {
            if (globalThis.__peekFocusHelper) {
                globalThis.__peekFocusHelper.destroy();
            }
            const helper = new BrowserWindow({
                width: 60,
                height: 60,
                show: false,
                skipTaskbar: true,
            });
            helper.setPosition(0, 0); // on-screen: keeps the foreground stably (see above)
            helper.show(); // activating it blurs the note window
            globalThis.__peekFocusHelper = helper;
        });
        await sleep(200);
        if (!(await isNoteFocused())) return; // blur verified
    }

    throw new Error('blurWindow: the helper window could not take OS focus after 8 attempts');
}

async function disposeFocusHelper(session) {
    await session.electronApp.evaluate(() => {
        if (globalThis.__peekFocusHelper) {
            globalThis.__peekFocusHelper.destroy();
            globalThis.__peekFocusHelper = null;
        }
    });
}

async function isWindowFocused(session) {
    return session.electronApp.evaluate(({ BrowserWindow }, urlMarker) => {
        const win = BrowserWindow.getAllWindows().find(
            (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
        );
        return win ? win.isFocused() : false;
    }, NOTE_WINDOW_URL_MARKER);
}

/**
 * Pins the OS-cursor feed to a far-away point for the rest of the test.
 *
 * This suite runs on a live desktop: if the physical cursor drifts over the
 * window, the main process is CORRECT to keep the strip open (that is the
 * drag-region hover feature) — which would flake the collapse assertions
 * below. Tests that assert pure blur/leave behaviour pin the feed; the test
 * that drives the real feed deliberately unpins before its OS-cursor phase.
 * Every test gets a fresh app process, so the pin dies with the teardown.
 */
async function pinCursorFeed(session) {
    await session.electronApp.evaluate(({ screen }) => {
        if (!globalThis.__pinnedCursorFeed) {
            globalThis.__pinnedCursorFeed = screen.getCursorScreenPoint;
            screen.getCursorScreenPoint = () => ({ x: -5000, y: -5000 });
        }
    });
}

async function unpinCursorFeed(session) {
    await session.electronApp.evaluate(({ screen }) => {
        if (globalThis.__pinnedCursorFeed) {
            screen.getCursorScreenPoint = globalThis.__pinnedCursorFeed;
            globalThis.__pinnedCursorFeed = null;
        }
    });
}

async function focusWindow(session) {
    // Equivalent to the user clicking the window: OS focus pins it open.
    await session.electronApp.evaluate(({ BrowserWindow }, urlMarker) => {
        const win = BrowserWindow.getAllWindows().find(
            (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
        );
        if (win) win.focus();
    }, NOTE_WINDOW_URL_MARKER);
}

async function getWindowBounds(session) {
    return session.electronApp.evaluate(({ BrowserWindow }, urlMarker) => {
        const all = BrowserWindow.getAllWindows();
        const win = all.find(
            (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
        ) || all[0];
        const bounds = win.getBounds();
        return { width: bounds.width, height: bounds.height };
    }, NOTE_WINDOW_URL_MARKER);
}

async function enablePeek(page) {
    // At the default 360px floating width the right-most titlebar buttons
    // (reset-size, settings, peek) collapse into the ⋮ overflow menu, so peek
    // is enabled through the menu item that forwards the click to the real
    // (hidden) button — the same path a user takes at this window size.
    await page.locator('#titlebar-overflow-btn').click();
    await page
        .locator('#titlebar-overflow-popup [data-forward-target="#peek-toggle-btn"]')
        .click();
    await expect(page.locator('#peek-toggle-btn')).toHaveClass(/active/);
}

test.describe('Peek mode', () => {
    test('titlebar button enables peek and the setting persists across restart', async ({ session }) => {
        let { page } = session;

        await enablePeek(page);
        await expect
            .poll(() => session.settingsOnDisk()?.peekMode, { message: 'peekMode persisted' })
            .toBe(true);

        await session.restart();
        ({ page } = session);
        await expect(page.locator('#peek-toggle-btn')).toHaveClass(/active/, { timeout: 15_000 });
    });

    test('blur collapses to the strip, hover expands, leaving collapses again', async ({ session }) => {
        const { page } = session;
        await session.createNote('Peek target', 'peek body');
        await enablePeek(page);
        await pinCursorFeed(session);

        // Move the virtual pointer out of the window first: in real use the
        // pointer returns to the strip from outside, and mouseenter (the
        // hover-expand trigger) only fires on re-entry, not on moves within.
        await page.mouse.move(900, 900);

        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'collapses to the title bar strip',
        }).toBeLessThanOrEqual(60);

        await page.hover('#titlebar');
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'hover expands the window',
        }).toBeGreaterThanOrEqual(400);

        // Pointer leaves the window without a click pinning it → collapses.
        await page.mouse.move(900, 900);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'leaving the strip collapses again',
        }).toBeLessThanOrEqual(60);

        await disposeFocusHelper(session);
    });

    test('clicking pins the window open until focus is lost', async ({ session }) => {
        const { page } = session;
        await session.createNote('Peek pin', 'pinned body');
        await enablePeek(page);
        await pinCursorFeed(session);

        // Pointer out of the window so the later hover counts as re-entry.
        await page.mouse.move(900, 900);

        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeLessThanOrEqual(60);

        await page.hover('#titlebar');
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeGreaterThanOrEqual(400);

        // The click's effect (OS focus) pins the window; move the pointer away.
        await focusWindow(session);
        await page.mouse.move(900, 900);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'click pins the window open',
        }).toBeGreaterThanOrEqual(400);

        // Release the pin natively: a second app window takes OS focus — the
        // same event chain as the user clicking another app.
        await blurWindow(session);

        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'focus lost collapses the window',
        }).toBeLessThanOrEqual(60);

        await disposeFocusHelper(session);
    });

    test('with peek off, blur leaves the window at full size', async ({ session }) => {
        const { page } = session;
        await session.createNote('Peek off', 'default body');

        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'no peek: height unchanged',
        }).toBeGreaterThanOrEqual(400);

        await disposeFocusHelper(session);
    });

    test('focus mode + peek: the note title becomes the collapsed strip', async ({ session }) => {
        const { page } = session;
        await session.createNote('Peeked title', 'focus peek body');
        await enablePeek(page);
        await pinCursorFeed(session);

        // Capture the normal-mode title font before focus mode — the strip
        // must show the exact same font.
        const normalFontSize = await page.evaluate(() =>
            getComputedStyle(document.querySelector('#note-title-input')).fontSize
        );

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        // Pointer out of the window so the later hover counts as re-entry.
        await page.mouse.move(900, 900);

        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'collapses even in focus mode',
        }).toBeLessThanOrEqual(60);
        await expect(page.locator('#app')).toHaveClass(/peek-collapsed/);
        await expect(page.locator('#note-title-input')).toBeVisible();
        await expect(page.locator('#note-title-input')).toHaveValue('Peeked title');

        // The strip shows the title in its normal-mode font, left aligned.
        const strip = await page.evaluate(() => {
            const style = getComputedStyle(document.querySelector('#note-title-input'));
            return { fontSize: style.fontSize, textAlign: style.textAlign };
        });
        expect(strip.fontSize).toBe(normalFontSize);
        expect(strip.textAlign).toBe('left');

        await page.hover('#note-title-input');
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'hover on the title strip expands',
        }).toBeGreaterThanOrEqual(400);

        await disposeFocusHelper(session);
    });

    test('focus + peek: the strip title is a read-only drag handle, never an editor', async ({ session }) => {
        const { page } = session;
        await session.createNote('Handle title', 'focus peek body');
        await enablePeek(page);
        await pinCursorFeed(session);

        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);

        // Pointer out of the window so the blur collapse is deterministic.
        await page.mouse.move(900, 900);
        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeLessThanOrEqual(60);
        await expect(page.locator('#app')).toHaveClass(/peek-collapsed/);

        // The strip title must be window chrome: read-only, a real drag
        // region (what the OS acts on for caption drags), with the row's
        // ⋮/✕ buttons still clickable.
        const stripHandle = await page.evaluate(() => {
            const region = (selector) =>
                getComputedStyle(document.querySelector(selector)).webkitAppRegion;
            return {
                handleClass: document.querySelector('#app').classList.contains('peek-title-handle'),
                readOnly: document.querySelector('#note-title-input').readOnly,
                inputRegion: region('#note-title-input'),
                menuRegion: region('#focus-menu-btn'),
                exitRegion: region('#focus-mode-exit-btn'),
            };
        });
        expect(stripHandle).toEqual({
            handleClass: true,
            readOnly: true,
            inputRegion: 'drag',
            menuRegion: 'no-drag',
            exitRegion: 'no-drag',
        });

        // Typing must never reach the title from the strip (synthetic keys
        // reach the readonly input; edits stay blocked).
        await page.locator('#note-title-input').focus();
        await page.keyboard.type('X');
        await expect(page.locator('#note-title-input')).toHaveValue('Handle title');

        // Pinning the window open (OS focus) keeps the title a handle: the
        // handle state is keyed to peek + focus, not to the collapsed flag,
        // so the affordance must not flip mid-click.
        await focusWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'click pins the window open',
        }).toBeGreaterThanOrEqual(400);
        await page.locator('#note-title-input').click();
        await page.keyboard.type('Y');
        await expect(page.locator('#note-title-input')).toHaveValue('Handle title');

        await disposeFocusHelper(session);
    });

    test('the title drag handle applies only to focus mode with peek on', async ({ session }) => {
        const { page } = session;
        await session.createNote('Scope check', 'peek scope body');
        await enablePeek(page);

        const titleState = () => page.evaluate(() => {
            const input = document.querySelector('#note-title-input');
            return {
                readOnly: input.readOnly,
                appRegion: getComputedStyle(input).webkitAppRegion,
                handleClass: document.querySelector('#app').classList.contains('peek-title-handle'),
            };
        });

        // Peek on + normal mode: the title stays a regular editor — the
        // titlebar is the drag area here.
        expect(await titleState()).toEqual({
            readOnly: false,
            appRegion: 'none',
            handleClass: false,
        });

        // Focus mode flips it to a handle…
        await page.keyboard.press('F11');
        await expect(page.locator('#app')).toHaveClass(/focus-mode/);
        expect(await titleState()).toEqual({
            readOnly: true,
            appRegion: 'drag',
            handleClass: true,
        });

        // …and leaving focus mode hands the title back to editing.
        await page.keyboard.press('F11');
        await expect(page.locator('#app')).not.toHaveClass(/focus-mode/);
        expect(await titleState()).toEqual({
            readOnly: false,
            appRegion: 'none',
            handleClass: false,
        });
    });

    test('the polled OS cursor expands the strip even over drag regions', async ({ session }) => {
        const { page } = session;
        await session.createNote('Os cursor hover', 'peek body');
        await enablePeek(page);
        // Pin only for the deterministic first collapse; the real feed takes
        // over for the slide-under-the-cursor phase below.
        await pinCursorFeed(session);

        await page.mouse.move(900, 900);
        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeLessThanOrEqual(60);
        await unpinCursorFeed(session);
        // Only move the window once the collapse glide has fully settled:
        // a mid-glide move would race (and previously clobber) the tween.
        await waitForWindowSettle(session);

        // Slide the collapsed strip under the REAL OS cursor instead of
        // moving the virtual pointer: over the strip's drag region no DOM
        // events fire, so only the main-process cursor polling can notice —
        // and it must hover-expand without stealing OS focus.
        await session.electronApp.evaluate(({ BrowserWindow, screen }, urlMarker) => {
            const win = BrowserWindow.getAllWindows().find(
                (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
            );
            if (!win) return;
            const cursor = screen.getCursorScreenPoint();
            const bounds = win.getBounds();
            // Cursor ends up centred, 20px from the top → over the strip.
            win.setPosition(cursor.x - bounds.width / 2, cursor.y - 20);
        }, NOTE_WINDOW_URL_MARKER);

        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'OS-cursor polling expands the strip',
        }).toBeGreaterThanOrEqual(400);
        expect(await isWindowFocused(session)).toBe(false);

        // Park the window away from the cursor again: the feed flips to
        // "outside" and the strip collapses after the grace delay.
        await dodgeOsCursor(session);
        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'strip collapses once the OS cursor is away',
        }).toBeLessThanOrEqual(60);

        await disposeFocusHelper(session);
    });

    test('pointer moves inside never collapse; a real leave collapses after the grace', async ({ session }) => {
        const { page } = session;
        await session.createNote('Peek wander', 'peek body');
        await enablePeek(page);
        await pinCursorFeed(session);

        await page.mouse.move(900, 900);
        await blurWindow(session);
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeLessThanOrEqual(60);

        await page.hover('#titlebar');
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeGreaterThanOrEqual(400);

        // Wander across the window — over the strip (a drag region), down
        // into the body, back up to a button — then hold still past the
        // collapse delay. The pointer is inside the whole time: no collapse.
        await page.mouse.move(180, 30);
        await page.mouse.move(180, 260);
        await page.mouse.move(50, 30);
        await page.waitForTimeout(400);
        expect((await getWindowBounds(session)).height).toBeGreaterThanOrEqual(400);

        // Actually leaving collapses again once the grace delay expires.
        await page.mouse.move(900, 900);
        await expect.poll(async () => (await getWindowBounds(session)).height).toBeLessThanOrEqual(60);

        await disposeFocusHelper(session);
    });

    test('app-icon collapsed style: a small icon square, not the title bar', async ({ session }) => {
        const { page } = session;
        await session.createNote('Icon peek', 'icon body');
        await enablePeek(page);
        await pinCursorFeed(session);

        // Switch the collapsed style to the app icon. Settings opens through
        // the ⋮ overflow at this window width — the same path a user takes.
        await page.locator('#titlebar-overflow-btn').click();
        await page
            .locator('#titlebar-overflow-popup [data-forward-target="#settings-btn"]')
            .click();
        await page.locator('#peek-style-select').selectOption('icon');
        await expect
            .poll(() => session.settingsOnDisk()?.peekStyle, { message: 'peekStyle persisted' })
            .toBe('icon');

        // Pointer out of the window so the blur collapse is deterministic.
        await page.mouse.move(900, 900);
        await blurWindow(session);

        await expect.poll(async () => (await getWindowBounds(session)).height, {
            message: 'collapses to the icon square height',
        }).toBeLessThanOrEqual(50);
        await expect.poll(async () => (await getWindowBounds(session)).width, {
            message: 'collapses to the icon square width',
        }).toBeLessThanOrEqual(50);
        await expect(page.locator('#app')).toHaveClass(/peek-collapsed/);
        await expect(page.locator('#app')).toHaveClass(/peek-style-icon/);
        await expect(page.locator('#peek-icon')).toBeVisible();
        await expect(page.locator('#titlebar')).toBeHidden();
        await expect
            .poll(
                () =>
                    page.evaluate(
                        () => getComputedStyle(document.querySelector('#peek-icon')).webkitAppRegion
                    ),
                { message: 'the icon is a window drag region' }
            )
            .toBe('drag');

        // The helper must still hold OS focus here: a focus bounce would fire
        // peek's focus-regain expand and race the hover being tested below.
        expect(await isWindowFocused(session), 'helper keeps OS focus').toBe(false);

        // Park the window far from the real cursor BEFORE unpinning the feed,
        // so the poll cannot expand early (dodgeOsCursor's offsets exceed the
        // window size, so the parked window cannot contain the cursor).
        await dodgeOsCursor(session);
        await unpinCursorFeed(session);
        // The icon must sit still under the cursor before the window is
        // moved onto it — a mid-glide move would race the tween.
        await waitForWindowSettle(session);

        // Expand by hover. Drag regions never deliver DOM events, so the
        // OS-cursor poll is the feed that sees the pointer over the icon —
        // and a synthetic CDP cursor cannot be moved. Instead the WINDOW is
        // moved under the real cursor: the icon square (the whole 44×44
        // collapsed body) ends up containing the pointer, which is exactly
        // the user's hover gesture.
        await session.electronApp.evaluate(({ BrowserWindow, screen }, urlMarker) => {
            const win = BrowserWindow.getAllWindows().find(
                (w) => w.webContents && w.webContents.getURL().includes(urlMarker)
            );
            const cursor = screen.getCursorScreenPoint();
            win.setPosition(cursor.x - 10, cursor.y - 10);
        }, NOTE_WINDOW_URL_MARKER);

        // Smoothness contract (icon style): the window glides back to full
        // size while the renderer HOLDS the icon on screen — the note UI is
        // never squeezed into the tiny growing window and re-laid-out on
        // every frame (that squeeze was the jank this removes). At the
        // settle the reveal swaps the UI in and marks #app with .peek-reveal.
        //
        // The renderer contract is sampled per animation frame inside the
        // page (no CDP round trips — no frame can be missed); the window
        // glide is sampled from the main process in parallel.
        const [frameLog, boundsLog] = await Promise.all([
            page.evaluate(
                () =>
                    new Promise((resolve) => {
                        const app = document.querySelector('#app');
                        const icon = document.querySelector('#peek-icon');
                        const seen = [];
                        const startedAt = performance.now();
                        const tick = () => {
                            seen.push({
                                collapsed: app.classList.contains('peek-collapsed'),
                                iconVisible: getComputedStyle(icon).display !== 'none',
                                // Regression guard: the status bar is armored
                                // display:flex !important elsewhere, so it is
                                // the one child that can leak into the glide
                                // and ride the growing window's bottom edge.
                                statusBarVisible:
                                    getComputedStyle(document.querySelector('#status-bar'))
                                        .display !== 'none',
                            });
                            if (
                                !app.classList.contains('peek-collapsed') ||
                                performance.now() - startedAt > 5000
                            ) {
                                resolve(seen);
                            } else {
                                requestAnimationFrame(tick);
                            }
                        };
                        requestAnimationFrame(tick);
                    })
            ),
            (async () => {
                const seen = [];
                const startedAt = Date.now();
                for (;;) {
                    seen.push((await getWindowBounds(session)).height);
                    if (seen[seen.length - 1] >= 400 || Date.now() - startedAt > 5000) {
                        return seen;
                    }
                    // 15ms: the expand front-loads its motion (easeOutCubic
                    // covers the 60..400px span in ~85ms), so the sampler
                    // must wake faster than the old 25ms to keep catching
                    // mid-glide heights.
                    await sleep(15);
                }
            })(),
        ]);

        // The icon held through the entire collapsed phase: every frame while
        // #app still carried .peek-collapsed showed the icon, so no note UI
        // leaked into the glide.
        expect(frameLog.length, 'frame log captured').toBeGreaterThan(0);
        for (const frame of frameLog) {
            if (frame.collapsed) {
                expect(frame.iconVisible, 'icon visible while collapsed').toBe(true);
                expect(
                    frame.statusBarVisible,
                    'status bar hidden while collapsed (it must not ride the glide)'
                ).toBe(false);
            }
        }
        expect(frameLog[frameLog.length - 1].collapsed, 'reveal happened').toBe(false);

        // The window really glided rather than snapping: at least two
        // intermediate heights between the icon square and the full window.
        const midGlideHeights = boundsLog.filter((h) => h > 60 && h < 400);
        expect(
            midGlideHeights.length,
            `window glides (bounds: ${JSON.stringify(boundsLog)})`
        ).toBeGreaterThanOrEqual(2);

        // At the settle the icon hands over to the real UI, and the deferred
        // reveal path has marked #app with the reveal class.
        await expect
            .poll(
                () =>
                    page.evaluate(() => ({
                        iconHidden:
                            !document.querySelector('#peek-icon') ||
                            getComputedStyle(document.querySelector('#peek-icon')).display === 'none',
                        titlebarShown:
                            !!document.querySelector('#titlebar') &&
                            getComputedStyle(document.querySelector('#titlebar')).display !== 'none',
                        statusBarShown:
                            !!document.querySelector('#status-bar') &&
                            getComputedStyle(document.querySelector('#status-bar')).display !==
                                'none',
                    })),
                { message: 'the icon reveal lands after the glide settles' }
            )
            .toEqual({ iconHidden: true, titlebarShown: true, statusBarShown: true });
        await expect(page.locator('#app')).toHaveClass(/peek-reveal/);

        await disposeFocusHelper(session);
    });
});
