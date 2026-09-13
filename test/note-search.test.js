const assert = require('node:assert/strict');
const test = require('node:test');
const {
    DEFAULT_MAX_MATCHES,
    buildSearchRegExp,
    collectMatches,
    escapeRegExp,
    nextMatchIndex,
    pickInitialMatchIndex,
} = require('../src/editor/note-search.js');
const {
    createNoteSearchBarController,
    formatMatchCount,
} = require('../src/renderer/note-search-bar.js');

// ---------- Pure matching engine (src/editor/note-search.js) ----------

test('collectMatches finds every substring occurrence', () => {
    // The user's example: "sea" must match search, asea and aseaaas.
    assert.deepEqual(
        collectMatches('search asea aseaaas', 'sea'),
        [
            { from: 0, to: 3 },   // search
            { from: 8, to: 11 },  // asea
            { from: 13, to: 16 }, // aseaaas
        ]
    );
});

test('collectMatches is case-insensitive by default', () => {
    assert.deepEqual(
        collectMatches('Sea the SEA side', 'sea').map(m => m.from),
        [0, 8]
    );
});

test('collectMatches honors caseSensitive', () => {
    assert.deepEqual(
        collectMatches('Sea sea SEA', 'sea', { caseSensitive: true }).map(m => m.from),
        [4]
    );
});

test('collectMatches treats regex metacharacters literally', () => {
    // "a.b" must find the literal text, never "axb"; "(" must not throw.
    assert.deepEqual(
        collectMatches('a.b axb a.b', 'a.b').map(m => m.from),
        [0, 8]
    );
    assert.deepEqual(collectMatches('total (2024)', '('), [{ from: 6, to: 7 }]);
    assert.deepEqual(collectMatches('a.b', '.'), [{ from: 1, to: 2 }]);
});

test('collectMatches returns nothing for blank queries', () => {
    assert.deepEqual(collectMatches('anything', ''), []);
    assert.deepEqual(collectMatches('anything', '   '), []);
    assert.deepEqual(collectMatches('', 'sea'), []);
});

test('collectMatches respects the maxMatches cap', () => {
    assert.equal(collectMatches('aaaa', 'aa', { maxMatches: 1 }).length, 1);
});

test('nextMatchIndex wraps in both directions', () => {
    assert.equal(nextMatchIndex(0, 3, 1), 1);
    assert.equal(nextMatchIndex(2, 3, 1), 0);  // last → first
    assert.equal(nextMatchIndex(0, 3, -1), 2); // first → last
    assert.equal(nextMatchIndex(1, 3, -1), 0);
    assert.equal(nextMatchIndex(0, 0, 1), -1); // nothing to navigate
});

test('pickInitialMatchIndex starts at/after the caret and wraps', () => {
    const matches = [{ from: 10 }, { from: 20 }, { from: 30 }];
    assert.equal(pickInitialMatchIndex(matches, 0), 0);
    assert.equal(pickInitialMatchIndex(matches, 15), 1);
    assert.equal(pickInitialMatchIndex(matches, 25), 2);
    assert.equal(pickInitialMatchIndex(matches, 35), 0); // wrap to first
    assert.equal(pickInitialMatchIndex([], 0), -1);
});

// ---------- Count label phrasing ----------

test('formatMatchCount renders position of total, none, or blank', () => {
    assert.equal(formatMatchCount({ count: 17, activeIndex: 2, query: 'sea' }), '3 of 17');
    assert.equal(formatMatchCount({ count: 5, activeIndex: -1, query: 'sea' }), '1 of 5');
    assert.equal(formatMatchCount({ count: 0, activeIndex: -1, query: 'sea' }), 'No matches');
    assert.equal(formatMatchCount({ count: 3, activeIndex: 0, query: '' }), '');
    assert.equal(formatMatchCount(null), '');
});

// ---------- Find bar controller (fake DOM, like the sibling tests) ----------

function createFakeElement() {
    const listeners = new Map();
    const element = {
        value: '',
        textContent: '',
        focused: false,
        selected: false,
        classList: {
            toggled: [],
            toggle(...args) { element.classList.toggled.push(args); },
        },
        setAttribute() {},
        addEventListener(type, handler) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(handler);
        },
        removeEventListener() {},
        focus() { element.focused = true; },
        select() { element.selected = true; },
        dispatch(type, event = {}) {
            (listeners.get(type) || []).forEach(handler => handler(event));
        },
    };
    return element;
}

function keydown(key, { shiftKey = false } = {}) {
    // Records whether the controller consumed the event: Enter must be
    // preventDefault'ed AND stopPropagation'ed so the app-wide keydown
    // handler can never double-handle it (double next/prev steps).
    const event = { key, shiftKey, prevented: false, stopped: false };
    event.preventDefault = () => { event.prevented = true; };
    event.stopPropagation = () => { event.stopped = true; };
    return event;
}

function createController(overrides = {}, debounceMs = 0) {
    const els = {
        input: createFakeElement(),
        count: createFakeElement(),
        prevBtn: createFakeElement(),
        nextBtn: createFakeElement(),
        closeBtn: createFakeElement(),
    };
    const calls = { queries: [], next: 0, prev: 0, closed: 0 };
    const controller = createNoteSearchBarController({
        getDom: () => els,
        onQueryChange: query => calls.queries.push(query),
        onNext: () => { calls.next += 1; },
        onPrev: () => { calls.prev += 1; },
        onClose: () => { calls.closed += 1; },
        debounceMs,
        ...overrides,
    });
    return { els, calls, controller };
}

test('note search bar: input emits queries, keys navigate, buttons work', () => {
    const { els, calls, controller } = createController();
    controller.bind();

    els.input.value = 'sea';
    els.input.dispatch('input');
    assert.deepEqual(calls.queries, ['sea']);

    els.input.dispatch('keydown', keydown('Enter'));
    els.input.dispatch('keydown', keydown('Enter', { shiftKey: true }));
    assert.equal(calls.next, 1);
    assert.equal(calls.prev, 1);

    // Button clicks hand focus back to the input so Enter keeps working.
    els.nextBtn.dispatch('click');
    els.prevBtn.dispatch('click');
    assert.equal(calls.next, 2);
    assert.equal(calls.prev, 2);
    assert.equal(els.input.focused, true);

    els.closeBtn.dispatch('click');
    assert.equal(calls.closed, 1);
});

test('note search bar: setCount renders the count label', () => {
    const { els, controller } = createController();
    controller.setCount({ count: 4, activeIndex: 3, query: 'tax' });
    assert.equal(els.count.textContent, '4 of 4');
    assert.deepEqual(els.count.classList.toggled.at(-1), ['no-matches', false]);
    controller.setCount({ count: 0, activeIndex: -1, query: 'tax' });
    assert.equal(els.count.textContent, 'No matches');
    assert.deepEqual(els.count.classList.toggled.at(-1), ['no-matches', true]);
    // Blank/null states clear the warning flag again.
    controller.setCount(null);
    assert.equal(els.count.textContent, '');
    assert.deepEqual(els.count.classList.toggled.at(-1), ['no-matches', false]);
});

test('note search bar: focusInput focuses and pre-selects', () => {
    const { els, controller } = createController();
    controller.focusInput();
    assert.equal(els.input.focused, true);
    assert.equal(els.input.selected, true);
});

test('note search bar: queries are debounced and cancellable', async () => {
    const { els, calls, controller } = createController({}, 20);
    controller.bind();

    els.input.value = 'sea';
    els.input.dispatch('input');
    assert.deepEqual(calls.queries, []); // not yet — debounce pending

    controller.cancelPendingQuery();
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(calls.queries, []); // cancelled before it could fire

    els.input.value = 'gst';
    els.input.dispatch('input');
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(calls.queries, ['gst']); // exactly one emission
});

test('note search bar: non-Enter keys are left alone', () => {
    const { els, calls, controller } = createController();
    controller.bind();
    els.input.dispatch('keydown', keydown('a'));
    els.input.dispatch('keydown', keydown('Escape'));
    assert.equal(calls.next, 0);
    assert.equal(calls.prev, 0);
    assert.equal(calls.closed, 0); // Esc closes via the app-wide priority chain
});

// ---------- Engine edge cases (comprehensive) ----------

test('collectMatches never overlaps: "aaaa" with "aa" yields two matches', () => {
    // Regex scanning is non-overlapping by design — the engine must not
    // invent a third match at offset 1.
    assert.deepEqual(collectMatches('aaaa', 'aa'), [
        { from: 0, to: 2 },
        { from: 2, to: 4 },
    ]);
});

test('collectMatches caps at DEFAULT_MAX_MATCHES (2000) for pathological notes', () => {
    const haystack = 'ab'.repeat(2500); // 2500 potential "ab" matches
    const matches = collectMatches(haystack, 'ab');
    assert.equal(DEFAULT_MAX_MATCHES, 2000);
    assert.equal(matches.length, DEFAULT_MAX_MATCHES); // honest "N of 2000", never a freeze
    assert.deepEqual(matches[0], { from: 0, to: 2 });
    assert.deepEqual(matches[matches.length - 1], { from: 3998, to: 4000 });
});

test('collectMatches keeps internal spaces and punctuation literal', () => {
    assert.deepEqual(collectMatches('a b axb a b', 'a b'), [
        { from: 0, to: 3 },
        { from: 8, to: 11 },
    ]);
    assert.deepEqual(collectMatches('C++ C-- C++', 'C++'), [
        { from: 0, to: 3 },
        { from: 8, to: 11 },
    ]);
    assert.deepEqual(collectMatches('[$total] paid', '[$total]'), [{ from: 0, to: 8 }]);
    assert.deepEqual(collectMatches('x **bold** y', '**bold**'), [{ from: 2, to: 10 }]);
});

test('collectMatches survives unicode, tabs and newlines', () => {
    assert.deepEqual(collectMatches('café café', 'café'), [
        { from: 0, to: 4 },
        { from: 5, to: 9 },
    ]);
    // 🌊 is a surrogate pair (2 UTF-16 units) — offsets stay code-unit based.
    assert.deepEqual(collectMatches('sea🌊 sea', 'sea'), [
        { from: 0, to: 3 },
        { from: 6, to: 9 },
    ]);
    assert.deepEqual(
        collectMatches('sea\tsea\nsea', 'sea').map(m => m.from),
        [0, 4, 8]
    );
});

test('collectMatches is safe with hostile inputs', () => {
    assert.deepEqual(collectMatches(null, 'sea'), []);
    assert.deepEqual(collectMatches('text', null), []);
    assert.deepEqual(collectMatches(42, '4'), [{ from: 0, to: 1 }]); // non-string haystack
    assert.deepEqual(collectMatches('aXb', 'a[xb]'), []);            // brackets are literal
});

test('escapeRegExp escapes every regex metacharacter', () => {
    const metacharacters = ['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\'];
    for (const ch of metacharacters) {
        assert.equal(escapeRegExp(ch), `\\${ch}`);
    }
    assert.equal(escapeRegExp('plain text'), 'plain text');
    assert.equal(escapeRegExp(null), '');
    assert.equal(escapeRegExp(undefined), '');
});

test('buildSearchRegExp returns a global regex, or null for blank queries', () => {
    const insensitive = buildSearchRegExp('Sea');
    assert.ok(insensitive instanceof RegExp);
    assert.equal(insensitive.flags, 'gi');
    assert.equal(insensitive.test('SEA'), true);

    const sensitive = buildSearchRegExp('Sea', { caseSensitive: true });
    assert.equal(sensitive.flags, 'g');
    assert.equal(sensitive.test('SEA'), false);

    for (const blank of ['', '   ', null, undefined]) {
        assert.equal(buildSearchRegExp(blank), null);
    }
});

test('nextMatchIndex treats 0 as next, falls back safely on stray input', () => {
    assert.equal(nextMatchIndex(1, 3, 0), 2);    // 0 counts as "next"
    assert.equal(nextMatchIndex(-1, 3, 1), 0);   // "no active match" → first
    assert.equal(nextMatchIndex(5, 3, 1), 0);    // overshoot wraps cleanly
    assert.equal(nextMatchIndex(0, NaN, 1), -1); // bad count → nothing to do
    assert.equal(nextMatchIndex(0, -2, 1), -1);
    assert.equal(nextMatchIndex(0, 3, NaN), 2);  // bad direction → falls back to previous
    // Quirk (unreachable in the app: an active match always exists when
    // count > 0): "previous" from -1 lands on count-2, not the last.
    assert.equal(nextMatchIndex(-1, 3, -1), 1);
});

test('pickInitialMatchIndex handles boundary carets and malformed matches', () => {
    const matches = [{ from: 10 }, { from: 20 }, { from: 30 }];
    assert.equal(pickInitialMatchIndex(matches, 10), 0);  // caret ON a match → that match
    assert.equal(pickInitialMatchIndex(matches, 30), 2);  // last match start → last
    assert.equal(pickInitialMatchIndex(matches, -5), 0);  // before everything → first
    assert.equal(pickInitialMatchIndex(matches, NaN), 0); // bad caret → from the top
    assert.equal(pickInitialMatchIndex(matches, Infinity), 0);
    assert.equal(pickInitialMatchIndex(null, 0), -1);
    assert.equal(pickInitialMatchIndex('nope', 0), -1);
    // A match object without `from` counts as position 0.
    assert.equal(pickInitialMatchIndex([{}, { from: 5 }], 1), 1);
});

// ---------- Count label honesty ----------

test('formatMatchCount keeps the label honest for odd states', () => {
    assert.equal(formatMatchCount(undefined), '');
    assert.equal(formatMatchCount({ count: NaN, query: 'x' }), 'No matches');
    assert.equal(formatMatchCount({ count: -3, query: 'x' }), 'No matches');
    assert.equal(formatMatchCount({ count: 4, query: 'x' }), '1 of 4'); // no active index yet
    assert.equal(formatMatchCount({ count: 4, activeIndex: 3, query: '   ' }), ''); // blank query
});

// ---------- Controller edge cases ----------

test('note search bar: Enter consumes the event so the app never double-steps', () => {
    const { els, calls, controller } = createController();
    controller.bind();

    const next = keydown('Enter');
    els.input.dispatch('keydown', next);
    assert.equal(calls.next, 1);
    assert.equal(next.prevented, true);
    assert.equal(next.stopped, true);

    const prev = keydown('Enter', { shiftKey: true });
    els.input.dispatch('keydown', prev);
    assert.equal(calls.prev, 1);
    assert.equal(prev.prevented, true);
    assert.equal(prev.stopped, true);
});

test('note search bar: Enter works on an empty input', () => {
    const { els, calls, controller } = createController();
    controller.bind();
    els.input.dispatch('keydown', keydown('Enter'));
    els.input.dispatch('keydown', keydown('Enter', { shiftKey: true }));
    assert.equal(calls.next, 1);
    assert.equal(calls.prev, 1);
});

test('note search bar: rapid typing coalesces into ONE query (the last one)', async () => {
    const { els, calls, controller } = createController({}, 20);
    controller.bind();

    els.input.value = 's';
    els.input.dispatch('input');
    els.input.value = 'se';
    els.input.dispatch('input');
    els.input.value = 'sea';
    els.input.dispatch('input');
    await new Promise(resolve => setTimeout(resolve, 40));
    assert.deepEqual(calls.queries, ['sea']); // one run, final value only
});

test('note search bar: getQuery reads the input, focusInput can skip selecting', () => {
    const { els, controller } = createController();
    controller.bind();
    assert.equal(controller.getQuery(), '');
    els.input.value = 'sea';
    assert.equal(controller.getQuery(), 'sea');

    controller.focusInput({ selectAll: false });
    assert.equal(els.input.focused, true);
    assert.equal(els.input.selected, false);
});

test('note search bar: a missing DOM is inert everywhere', () => {
    const controller = createNoteSearchBarController({ getDom: () => null });
    assert.doesNotThrow(() => controller.bind());
    assert.doesNotThrow(() => controller.setCount({ count: 1, activeIndex: 0, query: 'x' }));
    assert.doesNotThrow(() => controller.focusInput());
    assert.equal(controller.getQuery(), '');
    assert.doesNotThrow(() => controller.cancelPendingQuery());
});

test('note search bar: clearing the count renders the blank state', () => {
    const { els, controller } = createController();
    controller.setCount(null);
    assert.equal(els.count.textContent, '');
    controller.setCount(undefined);
    assert.equal(els.count.textContent, '');
});

