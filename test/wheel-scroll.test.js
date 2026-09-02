const test = require('node:test');
const assert = require('node:assert/strict');

const { scrollHorizontalOnWheel } = require('../src/renderer/wheel-scroll.js');

/** Fake scroll strip: 400px of content seen through a 100px window. */
function makeStrip(overrides = {}) {
    return {
        scrollLeft: 0,
        clientWidth: 100,
        scrollWidth: 400,
        ...overrides,
    };
}

function makeWheel(overrides = {}) {
    return {
        deltaX: 0,
        deltaY: 100,
        deltaMode: 0,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        ...overrides,
    };
}

test('vertical wheel scrolls the strip right and consumes the event', () => {
    const strip = makeStrip();
    const event = makeWheel({ deltaY: 120 });

    assert.equal(scrollHorizontalOnWheel(strip, event), true);
    assert.equal(strip.scrollLeft, 120);
    assert.equal(event.defaultPrevented, true);
});

test('mid-strip wheel adds to the current scroll position', () => {
    const strip = makeStrip({ scrollLeft: 50 });
    const event = makeWheel({ deltaY: 100 });

    assert.equal(scrollHorizontalOnWheel(strip, event), true);
    assert.equal(strip.scrollLeft, 150);
});

test('wheel clamps at the right end and stops consuming at the edge', () => {
    const strip = makeStrip();
    const event = makeWheel({ deltaY: 500 });

    assert.equal(scrollHorizontalOnWheel(strip, event), true);
    assert.equal(strip.scrollLeft, 300); // clamped to max scroll (400 - 100)

    const atRightEdge = makeWheel({ deltaY: 100 });
    assert.equal(scrollHorizontalOnWheel(strip, atRightEdge), false);
    assert.equal(strip.scrollLeft, 300);
    assert.equal(atRightEdge.defaultPrevented, false);
});

test('wheel scrolls back left and refuses to pass the start edge', () => {
    const strip = makeStrip({ scrollLeft: 150 });
    const event = makeWheel({ deltaY: -150 });

    assert.equal(scrollHorizontalOnWheel(strip, event), true);
    assert.equal(strip.scrollLeft, 0);
    assert.equal(event.defaultPrevented, true);

    const atStartEdge = makeWheel({ deltaY: -150 });
    assert.equal(scrollHorizontalOnWheel(strip, atStartEdge), false);
    assert.equal(strip.scrollLeft, 0);
    assert.equal(atStartEdge.defaultPrevented, false);
});

test('strip without horizontal overflow is left to native handling', () => {
    const strip = makeStrip({ scrollWidth: 100 }); // scrollWidth == clientWidth
    const event = makeWheel();

    assert.equal(scrollHorizontalOnWheel(strip, event), false);
    assert.equal(strip.scrollLeft, 0);
    assert.equal(event.defaultPrevented, false);
});

test('modifier combos keep their native meaning', () => {
    for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
        const strip = makeStrip();
        const event = makeWheel({ [modifier]: true });

        assert.equal(scrollHorizontalOnWheel(strip, event), false, modifier);
        assert.equal(strip.scrollLeft, 0, modifier);
        assert.equal(event.defaultPrevented, false, modifier);
    }
});

test('trackpad swipes with a horizontal component are left to native handling', () => {
    const strip = makeStrip();
    const event = makeWheel({ deltaX: 5, deltaY: 100 });

    assert.equal(scrollHorizontalOnWheel(strip, event), false);
    assert.equal(strip.scrollLeft, 0);
    assert.equal(event.defaultPrevented, false);
});

test('already-consumed and zero-delta events are ignored', () => {
    const preventedStrip = makeStrip();
    assert.equal(
        scrollHorizontalOnWheel(preventedStrip, makeWheel({ defaultPrevented: true })),
        false
    );
    assert.equal(preventedStrip.scrollLeft, 0);

    const zeroDeltaStrip = makeStrip();
    assert.equal(scrollHorizontalOnWheel(zeroDeltaStrip, makeWheel({ deltaY: 0 })), false);
    assert.equal(zeroDeltaStrip.scrollLeft, 0);
});

test('line and page wheel modes convert to pixels', () => {
    const lineStrip = makeStrip();
    assert.equal(
        scrollHorizontalOnWheel(lineStrip, makeWheel({ deltaY: 2, deltaMode: 1 })),
        true
    );
    assert.equal(lineStrip.scrollLeft, 80); // 2 lines x 40px

    const pageStrip = makeStrip();
    assert.equal(
        scrollHorizontalOnWheel(pageStrip, makeWheel({ deltaY: 1, deltaMode: 2 })),
        true
    );
    assert.equal(pageStrip.scrollLeft, 100); // 1 page x clientWidth
});

test('sub-pixel positions just short of the end still count as the edge', () => {
    const strip = makeStrip({ scrollLeft: 299.7 });
    const event = makeWheel({ deltaY: 100 });

    assert.equal(scrollHorizontalOnWheel(strip, event), false);
    assert.equal(strip.scrollLeft, 299.7);
    assert.equal(event.defaultPrevented, false);
});

test('missing element or event is a safe no-op', () => {
    assert.equal(scrollHorizontalOnWheel(null, makeWheel()), false);
    assert.equal(scrollHorizontalOnWheel(makeStrip(), null), false);
});
