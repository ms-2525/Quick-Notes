const test = require('node:test');
const assert = require('node:assert/strict');
const { computeTitlebarOverflow } = require('../src/renderer/titlebar-overflow.js');

/** Fake button measurement: 28px box + 4px right margin = 32 outer width. */
const btn = (id, hidden = false) => ({ id, outerWidth: 32, hidden });

// Fixed row items measured from the real titlebar: drag strip (flex:1,
// min-width:0 → gives up all space), save dot (20 + 12 margin) and the
// min/max/close group (min-width 70). The hidden ⋮ button contributes 0
// until it is shown (+28). All-visible row: 8×32 + 102 + 10 gaps×4 = 398.
const FIXED_WITHOUT_OVERFLOW_BTN = [
    { id: 'drag', outerWidth: 0, hidden: false },
    { id: 'save-indicator', outerWidth: 32, hidden: false },
    { id: 'win-controls', outerWidth: 70, hidden: false },
];
const FIXED_WITH_OVERFLOW_BTN = [
    ...FIXED_WITHOUT_OVERFLOW_BTN,
    { id: 'titlebar-overflow-btn', outerWidth: 28, hidden: false },
];

const BUTTONS = [
    btn('sidebar-toggle-btn'),
    btn('notes-view-btn'),
    btn('floating-top-toggle-btn'),
    btn('typewriter-toggle-btn'),
    btn('focus-toggle-btn'),
    btn('peek-toggle-btn'),
    btn('settings-btn'),
    btn('reset-size-btn-titlebar'),
];

const COLLAPSE_ORDER = [
    'reset-size-btn-titlebar',
    'settings-btn',
    'peek-toggle-btn',
    'focus-toggle-btn',
    'typewriter-toggle-btn',
    'floating-top-toggle-btn',
    'notes-view-btn',
    'sidebar-toggle-btn',
];

function compute(availableWidth, fixed = FIXED_WITHOUT_OVERFLOW_BTN, buttons = BUTTONS) {
    return computeTitlebarOverflow({
        availableWidth,
        gap: 4,
        collapsible: buttons,
        fixed,
        collapseOrder: COLLAPSE_ORDER,
    });
}

test('collapses nothing when every button fits', () => {
    // 8 × 32 buttons + 102 fixed + 10 gaps × 4 = 398 needed.
    assert.deepEqual(compute(500), []);
});

test('collapses right-most buttons first when the bar is too narrow', () => {
    // 398 > 381 → reset-size goes; 7×32 + 102 + 9 gaps = 362 still fits.
    assert.deepEqual(compute(380), ['reset-size-btn-titlebar']);
    // 362 > 351 → two buttons (326 needed).
    assert.deepEqual(compute(350), ['reset-size-btn-titlebar', 'settings-btn']);
});

test('the second pass budgets the ⋮ button itself once it is shown', () => {
    // Pass 1 (⋮ hidden) collapses one button at 380. With the ⋮ visible the
    // row is 28px wider, so another button must go.
    assert.deepEqual(
        compute(380, FIXED_WITH_OVERFLOW_BTN),
        ['reset-size-btn-titlebar', 'settings-btn']
    );
});

test('skips buttons hidden by other rules (docked mode, is-hidden)', () => {
    const buttons = BUTTONS.map(item =>
        item.id === 'reset-size-btn-titlebar' ? { ...item, hidden: true } : item
    );
    // reset-size cannot collapse (already hidden), so settings goes first.
    assert.deepEqual(compute(350, FIXED_WITHOUT_OVERFLOW_BTN, buttons), ['settings-btn']);
});

test('hidden fixed items (docked win-controls) are not budgeted', () => {
    const fixed = FIXED_WITHOUT_OVERFLOW_BTN.map(item =>
        item.id === 'win-controls' ? { ...item, hidden: true } : item
    );
    // Without the 70px window controls everything fits at 380.
    assert.deepEqual(compute(380, fixed), []);
});

test('a visible zero-width item still costs its flex-gap slots', () => {
    // The drag strip is budgeted this way on purpose: width 0 but in flow.
    // The row without the ⋮ needs exactly 398 (8×32 + 102 + 10 gaps × 4).
    // A 0px IN-FLOW ⋮ placeholder would add two phantom gap slots (402
    // needed) and collapse a button at a width where the real row still
    // fits — which is why app.js must model the hidden ⋮ as `hidden: true`
    // (out of flow), never as a 0px item.
    const withInFlowZeroPlaceholder = [
        ...FIXED_WITHOUT_OVERFLOW_BTN,
        { id: 'titlebar-overflow-btn', outerWidth: 0, hidden: false },
    ];
    assert.deepEqual(compute(397.4, FIXED_WITHOUT_OVERFLOW_BTN), []);
    assert.deepEqual(
        compute(397.4, withInFlowZeroPlaceholder),
        ['reset-size-btn-titlebar']
    );
});

test('collapses everything when even the fixed items barely fit', () => {
    // 142 needed with all collapsed (⋮ hidden) — anything below that still
    // returns every id instead of crashing.
    const result = compute(100);
    assert.deepEqual(result, COLLAPSE_ORDER);
});

test('respects the sub-pixel slack so rounding never collapses a fitting row', () => {
    // Needed with all visible = 398 → 397.4 (+1px slack) still fits.
    assert.deepEqual(compute(397.4), []);
    // 396 (+1 = 397) is genuinely short of 398 → the right-most button goes.
    assert.deepEqual(compute(396), ['reset-size-btn-titlebar']);
});
