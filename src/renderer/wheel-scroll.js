/**
 * Wheel → horizontal scroll for strips whose scrollbar is hidden.
 *
 * The status bar metadata row (chars / created / updated) scrolls sideways
 * when it is wider than the window, and its scrollbar is deliberately never
 * drawn. Chromium only maps Shift+wheel (or a trackpad's horizontal swipe) to
 * horizontal scrolling, so a plain vertical mouse wheel over the strip would
 * appear dead. This module decides when a wheel event should drive the
 * strip's horizontal scroll instead:
 *
 *  - only when the strip actually overflows horizontally (scrollWidth >
 *    clientWidth) — otherwise native behaviour is kept untouched;
 *  - only for purely vertical gestures: trackpad swipes that already carry a
 *    horizontal delta scroll the strip natively on both axes, and adding the
 *    vertical translation on top would double the speed;
 *  - never for modifier combos — Shift is the native horizontal scroll,
 *    Ctrl is zoom, Alt/Meta belong to browser/UI gestures;
 *  - never past either end: at an edge the event is left unconsumed so it can
 *    chain outwards the way native scrolling does.
 *
 * Pure decision + application on injected element/event objects — unit-tested
 * without a DOM (see test/wheel-scroll.test.js); app.js binds it to the
 * metadata row with the shared `on()` helper.
 */

/** Distance covered by one wheel "line" notch (deltaMode 1 — not Chromium's default). */
const WHEEL_LINE_HEIGHT_PX = 40;

/** Slack so sub-pixel scroll positions (display scaling) never fake an edge. */
const SCROLL_EDGE_EPSILON_PX = 0.5;

/**
 * Translate one wheel event into horizontal scrolling of `element`.
 *
 * @param {HTMLElement|null} element - horizontal scroll container (the metadata row).
 * @param {WheelEvent|null} event - the wheel event bubbling out of the strip.
 * @returns {boolean} true when the event was consumed (scrolled + preventDefault),
 *   false when the browser should handle it natively.
 */
function scrollHorizontalOnWheel(element, event) {
    if (!element || !event || event.defaultPrevented) return false;
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;

    const deltaX = Number(event.deltaX) || 0;
    const deltaY = Number(event.deltaY) || 0;

    // A horizontal component means a trackpad swipe — native handling already
    // scrolls both axes; translating the vertical part too would overspeed it.
    if (deltaX !== 0 || deltaY === 0) return false;

    const maxLeft = (Number(element.scrollWidth) || 0) - (Number(element.clientWidth) || 0);
    if (maxLeft <= 0) return false; // nothing overflows — not ours to scroll

    let pixels = deltaY;
    if (event.deltaMode === 1) {
        pixels = deltaY * WHEEL_LINE_HEIGHT_PX;
    } else if (event.deltaMode === 2) {
        pixels = deltaY * Math.max(Number(element.clientWidth) || 1, 1);
    }

    const scrollLeft = Number(element.scrollLeft) || 0;
    const goingRight = pixels > 0;
    const atEdge = goingRight
        ? scrollLeft >= maxLeft - SCROLL_EDGE_EPSILON_PX
        : scrollLeft <= SCROLL_EDGE_EPSILON_PX;
    if (atEdge) return false; // nothing further that way — let the event pass

    element.scrollLeft = Math.min(Math.max(scrollLeft + pixels, 0), maxLeft);
    const moved = element.scrollLeft !== scrollLeft;
    if (moved) event.preventDefault();
    return moved;
}

module.exports = { scrollHorizontalOnWheel };
