/**
 * Fit the note title into narrow containers (Focus Mode title row, the peeked
 * strip) WITHOUT ever changing its font: the title always renders at its
 * normal-mode size (the settings-driven font) and stays left aligned. When
 * the text overflows its container, the caller picks the strategy:
 *
 * - `scrollAtMin: false` (Focus Mode title row): clip the tail with an
 *   ellipsis (the `title-fit-ellipsis` class).
 * - `scrollAtMin: true` (peeked strip): widen the input to its text width so
 *   the parent's horizontal scroll can show the whole title.
 *
 * Pure DOM-measure logic with no app state — unit tests drive it with fake
 * input elements.
 */

const DEFAULTS = {
    /**
     * When true, hand overflow to a horizontal scroll container by widening
     * the input to its text width. When false, add the `title-fit-ellipsis`
     * class instead (CSS clips the tail with an ellipsis).
     */
    scrollAtMin: false,
};

/** Tolerance so sub-pixel rounding never reports a false overflow. */
const OVERFLOW_SLACK_PX = 1;

function isOverflowing(input) {
    return input.scrollWidth > input.clientWidth + OVERFLOW_SLACK_PX;
}

/**
 * Fit the title. Clears this module's previous adjustments first so
 * measurements always start from the CSS/settings-driven size. The font size
 * is never read or written here — the title keeps its normal-mode font.
 * @returns {{fitted: boolean, scrolling: boolean}}
 */
function fitTitleInput(input, options = {}) {
    if (!input) return { fitted: false, scrolling: false };

    const { scrollAtMin } = { ...DEFAULTS, ...options };
    input.style.width = '';
    input.classList.remove('title-fit-ellipsis');

    if (!isOverflowing(input)) {
        return { fitted: true, scrolling: false };
    }

    if (scrollAtMin) {
        // Widen the input to its natural text width; the parent container
        // (CSS: overflow-x auto) becomes the horizontal scroll area.
        input.style.width = `${input.scrollWidth}px`;
        return { fitted: true, scrolling: true };
    }

    // Let CSS clip the tail with an ellipsis.
    input.classList.add('title-fit-ellipsis');
    return { fitted: false, scrolling: false };
}

/**
 * Remove every adjustment applied by fitTitleInput. Deliberately does NOT
 * touch the font size: the title's font belongs to the settings layer, and
 * the title must look the same in every mode.
 */
function resetTitleFit(input) {
    if (!input) return;
    input.style.width = '';
    input.classList.remove('title-fit-ellipsis');
}

module.exports = { fitTitleInput, resetTitleFit };
