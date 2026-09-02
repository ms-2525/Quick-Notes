/**
 * Titlebar overflow decision (pure math — DOM measuring lives in app.js).
 *
 * The titlebar keeps every button at its default size; when the bar is too
 * narrow, the right-most buttons collapse into a ⋮ overflow menu instead of
 * shrinking or being clipped. This module picks WHICH buttons collapse.
 *
 * Inputs are measured outer widths (border-box + horizontal margins) of the
 * collapsible buttons and of the fixed items that must always stay (drag
 * strip, save dot, the ⋮ button itself, min/max/close group). The drag strip
 * contributes zero width: it is `flex: 1` with `min-width: 0` and no
 * horizontal padding — a zero-basis flex item never shrinks below its own
 * padding, so padding there would pin the strip and let the window controls
 * clip (see `.titlebar-drag` in layout.css).
 *
 * Item visibility semantics: `hidden: true` means NOT in the flex row at all
 * (no width, no flex-gap slot) — that is how the ⋮ affordance is budgeted
 * while it is still hidden. A visible zero-width item, by contrast, still
 * costs its two surrounding gap slots, which is exactly how the drag strip
 * is budgeted.
 */

/** Tolerance so sub-pixel rounding never reports a false overflow. */
const OVERFLOW_SLACK_PX = 1;

/**
 * Pick the buttons that must collapse into the overflow menu.
 *
 * @param {object} params
 * @param {number} params.availableWidth - titlebar content-box width in px.
 * @param {number} [params.gap=0] - flex gap between titlebar children in px.
 * @param {Array<{id: string, outerWidth: number, hidden: boolean}>} [params.collapsible]
 *   Buttons allowed to collapse (any order). `hidden` marks buttons already
 *   hidden by unrelated rules (e.g. docked mode) — they are never chosen.
 * @param {Array<{id: string, outerWidth: number, hidden: boolean}>} [params.fixed]
 *   Items that must always stay visible (drag strip, save dot, ⋮, win controls).
 * @param {string[]} [params.collapseOrder] - collapsible ids, first to collapse first.
 * @returns {string[]} ids to collapse, in collapse order.
 */
function computeTitlebarOverflow({
    availableWidth,
    gap = 0,
    collapsible = [],
    fixed = [],
    collapseOrder = [],
}) {
    const visibleCollapsible = collapsible.filter(item => !item.hidden);
    const visibleFixed = fixed.filter(item => !item.hidden);

    /** Width the flex row needs when the given button ids are collapsed. */
    const neededWidth = collapsedIds => {
        const collapsed = new Set(collapsedIds);
        const widths = [
            ...visibleCollapsible
                .filter(item => !collapsed.has(item.id))
                .map(item => item.outerWidth),
            ...visibleFixed.map(item => item.outerWidth),
        ];
        if (widths.length === 0) return 0;
        const total = widths.reduce((sum, width) => sum + width, 0);
        // Every pair of adjacent flex children adds one gap.
        return total + gap * (widths.length - 1);
    };

    const limit = (Number(availableWidth) || 0) + OVERFLOW_SLACK_PX;
    if (neededWidth([]) <= limit) {
        return [];
    }

    const collapsedIds = [];
    for (const id of collapseOrder) {
        if (neededWidth(collapsedIds) <= limit) break;
        const item = visibleCollapsible.find(candidate => candidate.id === id);
        if (!item) continue; // hidden by another rule (e.g. docked mode)
        collapsedIds.push(id);
    }
    return collapsedIds;
}

module.exports = { computeTitlebarOverflow, OVERFLOW_SLACK_PX };
