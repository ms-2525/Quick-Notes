const test = require('node:test');
const assert = require('node:assert/strict');
const { fitTitleInput, resetTitleFit } = require('../src/renderer/title-fit.js');

/**
 * Fake <input> double: scrollWidth reports the text width, clientWidth the
 * container width. `style.fontSize` simulates the settings-driven inline
 * font size, which title-fit must never touch.
 */
function makeFakeInput({ containerWidth = 200, textWidth = 300 } = {}) {
    const input = {
        style: { fontSize: '14px' },
        classes: new Set(),
        classList: {
            add: (cls) => input.classes.add(cls),
            remove: (cls) => input.classes.delete(cls),
        },
        get clientWidth() {
            return containerWidth;
        },
        get scrollWidth() {
            return textWidth;
        },
    };
    return input;
}

test('a title that fits is left untouched', () => {
    const input = makeFakeInput({ textWidth: 150 });
    const result = fitTitleInput(input, { scrollAtMin: false });
    assert.deepEqual(result, { fitted: true, scrolling: false });
    assert.equal(input.style.width, '');
    assert.equal(input.classes.has('title-fit-ellipsis'), false);
});

test('an overflowing title clips with an ellipsis when scrollAtMin is false', () => {
    const input = makeFakeInput({ containerWidth: 200, textWidth: 300 });
    const result = fitTitleInput(input, { scrollAtMin: false });
    assert.equal(result.fitted, false);
    assert.equal(result.scrolling, false);
    assert.equal(input.classes.has('title-fit-ellipsis'), true);
    assert.equal(input.style.width, '');
});

test('an overflowing title widens for horizontal scroll when scrollAtMin is true', () => {
    const input = makeFakeInput({ containerWidth: 200, textWidth: 300 });
    const result = fitTitleInput(input, { scrollAtMin: true });
    assert.deepEqual(result, { fitted: true, scrolling: true });
    // Input grows to its text width; the parent container scrolls.
    assert.equal(input.style.width, '300px');
    assert.equal(input.classes.has('title-fit-ellipsis'), false);
});

test('the font size is never touched — the settings-driven size survives', () => {
    const input = makeFakeInput({ containerWidth: 200, textWidth: 300 });
    fitTitleInput(input, { scrollAtMin: true });
    fitTitleInput(input, { scrollAtMin: false });
    resetTitleFit(input);
    assert.equal(input.style.fontSize, '14px');
});

test('a missing input is reported, not thrown on', () => {
    assert.deepEqual(
        fitTitleInput(null, { scrollAtMin: true }),
        { fitted: false, scrolling: false }
    );
});

test('resetTitleFit clears width and the ellipsis class but not the font', () => {
    const input = makeFakeInput({ containerWidth: 200, textWidth: 300 });
    fitTitleInput(input, { scrollAtMin: true });
    assert.equal(input.style.width, '300px');
    resetTitleFit(input);
    assert.equal(input.style.width, '');
    assert.equal(input.classes.has('title-fit-ellipsis'), false);
    assert.equal(input.style.fontSize, '14px');
});

test('resetTitleFit tolerates a missing input', () => {
    assert.doesNotThrow(() => resetTitleFit(null));
});
