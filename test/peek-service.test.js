const test = require('node:test');
const assert = require('node:assert/strict');
const { createPeekService } = require('../src/main/peek-service.js');

const CONSTANTS = {
    PEEK_COLLAPSED_HEIGHT: 44,
    PEEK_ICON_SIZE: 44,
    MIN_FLOATING_WIDTH: 200,
    MIN_FLOATING_HEIGHT: 320,
    TIMING: { PEEK_COLLAPSE_DELAY_MS: 10 },
};

// The same service with the window glide enabled: 60ms tween at 10ms ticks.
// (The default CONSTANTS above omit PEEK_ANIMATION_MS on purpose — that is
// the synchronous path every pre-animation test relies on.)
const ANIMATED_CONSTANTS = {
    PEEK_COLLAPSED_HEIGHT: 44,
    PEEK_ICON_SIZE: 44,
    MIN_FLOATING_WIDTH: 200,
    MIN_FLOATING_HEIGHT: 320,
    TIMING: {
        PEEK_COLLAPSE_DELAY_MS: 10,
        PEEK_ANIMATION_MS: 60,
        PEEK_ANIMATION_TICK_MS: 10,
    },
};

const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1040 };

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Minimal BrowserWindow double covering everything the service touches. */
function fakeWindow({ focused = true, maximized = false, minimized = false } = {}) {
    const bounds = { x: 100, y: 100, width: 360, height: 500 };
    const minSizeCalls = [];
    const win = {
        focused,
        maximized,
        minimized,
        isDestroyed: () => false,
        isFocused: () => win.focused,
        isMaximized: () => win.maximized,
        isMinimized: () => win.minimized,
        getBounds: () => ({ ...bounds }),
        // Frameless window: content bounds match the window bounds (the
        // service polls the cursor against these).
        getContentBounds: () => ({ ...bounds }),
        setBounds: (next) => Object.assign(bounds, next),
        // Recorded so tests can pin the minimum-size contract: the expand
        // settle (or a cancelled glide) must hand the floating minimums
        // back; while docked the service must not touch them at all.
        setMinimumSize: (width, height) => minSizeCalls.push([width, height]),
        minSizeCalls,
    };
    return win;
}

function makeService({ win, peekOn = true, docked = false, screenApi, peekStyle, constants = CONSTANTS } = {}) {
    win = win || fakeWindow();
    // Mutable fakes so tests can model "settings changed" / "dock engaged"
    // after the service was created — mirroring the real update flow.
    const settings = { peekMode: peekOn };
    if (peekStyle) settings.peekStyle = peekStyle;
    const flags = { docked };
    const events = [];
    const service = createPeekService({
        getWindow: () => win,
        getSettings: () => settings,
        isDocked: () => flags.docked,
        getConstants: () => constants,
        screenApi: screenApi || { getDisplayMatching: () => ({ workArea: WORK_AREA }) },
        onStateChange: (collapsed) => events.push(collapsed),
    });
    return { win, service, events, settings, flags };
}

test('blur collapses to the strip after the grace delay', async () => {
    const { win, service, events } = makeService();
    win.focused = false;
    service.handleWindowBlur();
    assert.equal(service.getState().collapsed, false, 'not collapsed before the delay');
    await sleep(40);
    assert.equal(service.getState().collapsed, true);
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 360, height: 44 });
    assert.deepEqual(events, [true]);
});

test('regaining focus before the delay cancels the collapse', async () => {
    const { win, service, events } = makeService();
    win.focused = false;
    service.handleWindowBlur();
    win.focused = true;
    service.handleWindowFocus();
    await sleep(40);
    assert.equal(service.getState().collapsed, false);
    assert.deepEqual(events, []);
});

test('hover expands the collapsed strip without focusing the window', async () => {
    const { win, service, events } = makeService();
    win.focused = false;
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);

    service.handlePointerEnter();
    assert.equal(service.getState().collapsed, false);
    assert.equal(win.focused, false, 'hover-expand must not steal focus');
    assert.equal(win.getBounds().height, 500);
    assert.deepEqual(events, [true, false]);
});

test('pointer leaving an unfocused window collapses it again', async () => {
    const { win, service } = makeService();
    win.focused = false;
    service.handleWindowBlur();
    await sleep(40);
    service.handlePointerEnter();
    service.handlePointerLeave();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);
});

test('a click pins the window open until focus is lost', async () => {
    const { win, service, events } = makeService();
    win.focused = false;
    service.handleWindowBlur();
    await sleep(40);

    service.handlePointerEnter(); // hover-expand
    win.focused = true;           // the user clicked → window focused
    service.handlePointerLeave(); // mouse leaves, but the window is pinned by focus
    await sleep(40);
    assert.equal(service.getState().collapsed, false);

    win.focused = false;          // focus lost → collapses again
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);
    assert.deepEqual(events, [true, false, true]);
});

test('pointer inside the window prevents the post-blur collapse', async () => {
    const { win, service, events } = makeService();
    service.handlePointerEnter(); // pointer is over the window
    win.focused = false;
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, false);
    assert.deepEqual(events, []);
});

test('peek disabled: blur does nothing', async () => {
    const win = fakeWindow({ focused: false });
    const { service } = makeService({ win, peekOn: false });
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, false);
});

test('docked: blur never collapses and a peeked strip hands over to the docked shape', async () => {
    const win = fakeWindow({ focused: false });
    const { service } = makeService({ win, docked: true });
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, false);

    // Collapsed while floating, then the dock engages while peeked.
    const second = makeService();
    second.win.focused = false;
    second.service.handleWindowBlur();
    await sleep(40);
    assert.equal(second.service.getState().collapsed, true);
    // The real order: runDockAttempt registers the AppBar and applies its
    // approved (docked) bounds BEFORE main.js calls handleDockChanged.
    const dockedShape = { x: 1560, y: 0, width: 360, height: 1040 };
    second.win.setBounds(dockedShape);
    second.flags.docked = true; // the dock engages while the strip is showing
    second.service.handleDockChanged();
    assert.equal(second.service.getState().collapsed, false);
    assert.deepEqual(
        second.win.getBounds(),
        dockedShape,
        'the docked shape wins — peek must not write floating bounds over it'
    );
    assert.deepEqual(second.events, [true, false]);
});

test('maximized and minimized windows are never collapsed', async () => {
    const maxWin = fakeWindow({ focused: false, maximized: true });
    const { service: maxService } = makeService({ win: maxWin });
    maxService.handleWindowBlur();
    await sleep(40);
    assert.equal(maxService.getState().collapsed, false);

    const minWin = fakeWindow({ focused: false, minimized: true });
    const { service: minService } = makeService({ win: minWin });
    minService.handleWindowBlur();
    await sleep(40);
    assert.equal(minService.getState().collapsed, false);
});

test('disabling peek while collapsed expands immediately', async () => {
    const { win, service, events, settings } = makeService();
    win.focused = false;
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);

    settings.peekMode = false; // settings updated, then main calls setMode()
    service.setMode();
    assert.equal(service.getState().collapsed, false);
    assert.equal(win.getBounds().height, 500);
    assert.deepEqual(events, [true, false]);
});

// ---- OS-cursor polling (drag-region hover + leave grace) ----

// Returns a screen double. `cursor` is captured by reference: tests move the
// "cursor" by mutating the object (cursor.x = …), not by reassigning.
function fakeScreenApi(cursor) {
    return {
        getDisplayMatching: () => ({ workArea: WORK_AREA }),
        getCursorScreenPoint: () => cursor,
    };
}

test('OS cursor over the collapsed strip expands it (drag-region hover)', async () => {
    const win = fakeWindow({ focused: false });
    // (200, 120) sits over the strip (y 100-144 collapsed) and over the
    // expanded window — like a real pointer parked on the titlebar.
    const { service, events } = makeService({ win, screenApi: fakeScreenApi({ x: 200, y: 120 }) });
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);

    service.pollPointer();
    assert.equal(service.getState().collapsed, false, 'poll expands the strip');
    assert.equal(win.focused, false, 'hover-expand must not steal focus');
    assert.equal(win.getBounds().height, 500);
    assert.deepEqual(service.getState().pointer.os, true);
    assert.deepEqual(events, [true, false]);
});

test('OS cursor leaving schedules the collapse', async () => {
    const win = fakeWindow({ focused: false });
    // The fake api closes over this object — moving the cursor means
    // mutating it (see fakeScreenApi).
    const cursor = { x: 200, y: 120 };
    const { service } = makeService({ win, screenApi: fakeScreenApi(cursor) });
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);

    service.pollPointer(); // inside → expand
    assert.equal(service.getState().collapsed, false);

    cursor.x = 2000; // real pointer leaves the window
    cursor.y = 2000;
    service.pollPointer();
    assert.equal(service.getState().collapsed, false, 'grace runs before collapse');
    await sleep(40);
    assert.equal(service.getState().collapsed, true);
});

test('a bogus DOM leave is ignored while the OS cursor is inside', async () => {
    const win = fakeWindow({ focused: false });
    const { service } = makeService({ win, screenApi: fakeScreenApi({ x: 200, y: 120 }) });
    service.handleWindowBlur();
    await sleep(40);
    service.pollPointer(); // real cursor over the strip → expand
    assert.equal(service.getState().collapsed, false);

    // The pointer crosses a drag region: the DOM fires a bogus mouseleave…
    service.handlePointerLeave();
    assert.equal(service.getState().collapsed, false, 'OS feed keeps it open');
    await sleep(40);
    assert.equal(service.getState().collapsed, false, 'still open after the grace');
});

test('DOM re-entry inside the grace window cancels the collapse', async () => {
    const win = fakeWindow({ focused: false });
    const { service } = makeService({ win });
    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);

    service.handlePointerEnter(); // hover-expand
    service.handlePointerLeave(); // schedules the collapse
    service.handlePointerEnter(); // pointer re-enters before the grace fires
    await sleep(40);
    assert.equal(service.getState().collapsed, false);
});

test('poll without a cursor API leaves the pointer state untouched', () => {
    const win = fakeWindow({ focused: false });
    const { service } = makeService({ win }); // screenApi lacks getCursorScreenPoint
    service.handlePointerEnter();
    service.pollPointer();
    assert.deepEqual(service.getState().pointer, { dom: true, os: false });
    assert.equal(service.getState().collapsed, false);
});

test('icon style collapses to a small square and lowers the minimum size', async () => {
    const win = fakeWindow({ focused: false });
    const minSizes = [];
    const originalSetMinimumSize = win.setMinimumSize;
    win.setMinimumSize = (w, h) => {
        minSizes.push([w, h]);
        originalSetMinimumSize(w, h);
    };
    const { service } = makeService({ win, peekStyle: 'icon' });

    service.handleWindowBlur();
    await sleep(40);
    assert.equal(service.getState().collapsed, true);
    assert.equal(service.getState().style, 'icon');
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 44, height: 44 });
    assert.deepEqual(minSizes[0], [44, 44], 'collapsed minimums allow the icon square');
});

test('icon style expands back to the saved size and floating minimums', async () => {
    const win = fakeWindow({ focused: false });
    const minSizes = [];
    const originalSetMinimumSize = win.setMinimumSize;
    win.setMinimumSize = (w, h) => {
        minSizes.push([w, h]);
        originalSetMinimumSize(w, h);
    };
    const { service } = makeService({ win, peekStyle: 'icon' });

    service.handleWindowBlur();
    await sleep(40);
    service.handlePointerEnter();

    assert.equal(win.focused, false, 'hover-expand must not steal focus');
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 360, height: 500 });
    assert.deepEqual(minSizes[1], [200, 320], 'expand restores the floating minimums');
});

test('switching the collapsed style while collapsed re-shapes immediately', async () => {
    const win = fakeWindow({ focused: false });
    const { service, settings } = makeService({ win });

    service.handleWindowBlur();
    await sleep(40);
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 360, height: 44 });

    // Real flow: settings.json changes → main calls peekService.setMode().
    settings.peekStyle = 'icon';
    service.setMode();
    assert.equal(service.getState().collapsed, true, 'stays collapsed through the flip');
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 44, height: 44 });

    settings.peekStyle = 'strip';
    service.setMode();
    assert.equal(service.getState().collapsed, true, 'still collapsed');
    assert.deepEqual(
        win.getBounds(),
        { x: 100, y: 100, width: 360, height: 44 },
        'the rebuilt strip keeps its full pre-collapse width'
    );
});

test('a missing peekStyle falls back to the title strip', async () => {
    const win = fakeWindow({ focused: false });
    const { service } = makeService({ win });
    assert.equal(service.getState().style, 'strip');
    service.handleWindowBlur();
    await sleep(40);
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 360, height: 44 });
});

test('a null constants source still collapses and expands on the built-in fallbacks', async () => {
    const { win, service, events } = makeService({ constants: null });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(230); // fallback grace (200ms) + margin
    assert.equal(service.getState().collapsed, true);
    assert.equal(win.getBounds().height, 44);
    service.handlePointerEnter();
    assert.equal(service.getState().collapsed, false);
    assert.deepEqual(
        win.getBounds(),
        { x: 100, y: 100, width: 360, height: 500 },
        'expand must not crash without a constants source'
    );
    assert.deepEqual(events, [true, false]);
});

// ========================================
// ANIMATED GLIDE (TIMING.PEEK_ANIMATION_MS set)
// ========================================
// With the glide on, the window tweens between shapes instead of snapping.
// The state machine decisions stay instant; only the geometry (and, for the
// strip style, the renderer broadcast) is deferred to the settle.

test('animated strip collapse: state flips at once, the broadcast waits for the settle', async () => {
    const { win, service, events } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(30); // grace (10ms) fired; the glide is mid-flight
    assert.equal(service.getState().collapsed, true, 'the decision is instant');
    const midFlight = win.getBounds().height;
    assert.ok(
        midFlight > 44 && midFlight < 500,
        `expected a mid-flight height, got ${midFlight}`
    );
    assert.deepEqual(events, [], 'the renderer is not told until the glide settles');
    await sleep(200);
    assert.equal(win.getBounds().height, 44, 'the glide lands on the strip');
    assert.deepEqual(events, [true], 'the deferred broadcast fires at the settle');
});

test('animated icon collapse broadcasts immediately while the window glides', async () => {
    const { win, service, events } = makeService({
        constants: ANIMATED_CONSTANTS,
        peekStyle: 'icon',
    });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(30); // mid-flight
    assert.deepEqual(events, [true], 'icon style flips the renderer class at once');
    const midFlight = win.getBounds().width;
    assert.ok(midFlight > 44 && midFlight < 360, `expected a mid-flight width, got ${midFlight}`);
    await sleep(200);
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 44, height: 44 });
});

test('a pointer re-entering mid-collapse aborts the glide and expands', async () => {
    const { win, service, events } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(30); // mid-collapse
    service.handlePointerEnter();
    assert.equal(service.getState().collapsed, false);
    assert.deepEqual(events, [false], 'the aborted collapse never broadcast collapsed=true');
    await sleep(200);
    assert.equal(win.getBounds().height, 500, 'the stale collapse tween must not finish');
});

test('blur during an expand glide saves the expand target, not mid-flight bounds', async () => {
    const { win, service } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(200); // fully collapsed
    service.handlePointerEnter(); // expand glide starts
    service.handlePointerLeave(); // pointer out → the grace timer schedules a collapse
    await sleep(30);              // the collapse fires mid-expand
    assert.equal(service.getState().collapsed, true);
    await sleep(200);
    assert.equal(win.getBounds().height, 44);
    service.handlePointerEnter(); // expand again
    await sleep(200);
    assert.deepEqual(
        win.getBounds(),
        { x: 100, y: 100, width: 360, height: 500 },
        'the interrupted expand must not corrupt the saved size'
    );
});

test('duplicate hover-expand triggers do not restart the in-flight glide', async () => {
    const insideCursor = {
        getDisplayMatching: () => ({ workArea: WORK_AREA }),
        getCursorScreenPoint: () => ({ x: 150, y: 150 }),
    };
    const { win, service, events } = makeService({
        constants: ANIMATED_CONSTANTS,
        screenApi: insideCursor,
    });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(200); // fully collapsed
    service.handlePointerEnter(); // DOM feed fires first
    service.pollPointer();        // OS feed lands the same instant
    assert.equal(service.getState().collapsed, false);
    assert.deepEqual(events, [true, false], 'exactly one expand broadcast');
    await sleep(200);
    assert.deepEqual(win.getBounds(), { x: 100, y: 100, width: 360, height: 500 });
});

test('style flip mid-collapse kills the stale tween and flushes the pending broadcast', async () => {
    const { win, service, events, settings } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(30); // strip glide mid-flight, broadcast still pending
    settings.peekStyle = 'icon';
    service.setMode();
    assert.deepEqual(
        win.getBounds(),
        { x: 100, y: 100, width: 44, height: 44 },
        'reshaped to the icon instantly'
    );
    assert.deepEqual(events, [true], 'the pending strip broadcast flushed as collapsed');
    await sleep(200);
    assert.deepEqual(
        win.getBounds(),
        { x: 100, y: 100, width: 44, height: 44 },
        'the cancelled strip tween must not keep ticking'
    );
    assert.equal(service.getState().collapsed, true);
});

test('dock engaging mid-glide cancels the glide — the docked geometry wins', async () => {
    const { win, service, events, flags } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(200); // fully collapsed
    service.handlePointerEnter(); // expand glide in flight
    const minCallsBefore = win.minSizeCalls.length;
    // The real order: the AppBar applies its approved (docked) bounds before
    // main.js calls handleDockChanged.
    const dockedShape = { x: 1560, y: 0, width: 360, height: 1040 };
    win.setBounds(dockedShape);
    flags.docked = true;          // the AppBar claims the geometry mid-glide
    service.handleDockChanged();
    assert.equal(service.getState().collapsed, false, 'no stale collapse state under the dock');
    assert.deepEqual(events, [true, false], 'the expand broadcast already happened');
    // The docked shape must survive: an instant floating expand here (the old
    // handover) wrote 360x500 over the AppBar geometry.
    assert.deepEqual(
        win.getBounds(),
        dockedShape,
        'no floating-bounds write lands while docked'
    );
    assert.equal(
        win.minSizeCalls.length,
        minCallsBefore,
        'the dock owns the minimum size while docked — peek does not touch it'
    );
    await sleep(200);
    assert.deepEqual(win.getBounds(), dockedShape, 'no peek glide ticks under the dock');
});

test('an external move mid-glide cancels the tween and the window stays where it was moved', async () => {
    const { win, service, events } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(30); // strip glide mid-flight
    const moved = { x: 500, y: 500, width: 300, height: 300 };
    win.setBounds(moved); // user drag / reset-size / display rescue
    await sleep(150);     // the tween would have written several frames by now
    assert.deepEqual(win.getBounds(), moved, 'the tween never writes over the move');
    assert.equal(service.getState().collapsed, true);
    assert.deepEqual(events, [true], 'the collapse broadcast still lands at the cancel');
});

test('an external move mid-expand cancels the tween and restores the floating minimums', async () => {
    const { win, service } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(200); // fully collapsed
    service.handlePointerEnter(); // expand glide in flight
    await sleep(20);  // at least one tween frame written
    const moved = { x: 700, y: 700, width: 320, height: 240 };
    win.setBounds(moved);
    await sleep(150);
    assert.deepEqual(win.getBounds(), moved, 'the tween never writes over the move');
    assert.deepEqual(
        win.minSizeCalls.at(-1),
        [200, 320],
        'the floating floor is restored once the glide is cancelled'
    );
});

test('dispose cancels an in-flight glide', async () => {
    const { win, service } = makeService({ constants: ANIMATED_CONSTANTS });
    win.focused = false;
    service.handleWindowBlur();
    await sleep(30); // mid-flight
    service.dispose();
    const frozen = win.getBounds();
    await sleep(100);
    assert.deepEqual(win.getBounds(), frozen, 'no ticks after dispose');
});

