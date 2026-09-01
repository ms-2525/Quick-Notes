/**
 * Shared anchored-popup positioning (pure math, unit-tested).
 *
 * Two popups — the toolbar color palette (app.js) and the tag selector
 * (tags.js) — float near the button that opened them. This helper is the
 * single source of that algorithm so the two can never drift:
 *   - clamp the left edge inside the viewport (keeping an edge padding),
 *   - open above the anchor, flipping below it when there is no headroom.
 *
 * All coordinates are viewport-relative (getBoundingClientRect values).
 */

/** Minimum distance kept between the popup and the viewport's left/right edge. */
const EDGE_PADDING_PX = 8;
/** Vertical gap between the popup and the anchor button. */
const FLIP_GAP_PX = 4;
/** Headroom (px) required above the anchor before the popup flips below it. */
const MIN_TOP_SPACE_PX = 40;

function computeAnchoredPopupPosition({
    anchorTop,
    anchorBottom,
    anchorLeft,
    popupWidth,
    popupHeight,
    viewportWidth,
    edgePadding = EDGE_PADDING_PX,
    flipGap = FLIP_GAP_PX,
    minTopSpace = MIN_TOP_SPACE_PX,
}) {
    // Clamp order is deliberate (max first, then min): it preserves the
    // historical behavior on extremely narrow windows where the padded
    // right bound can sit left of the padding itself.
    let left = Math.max(edgePadding, anchorLeft);
    left = Math.min(left, viewportWidth - popupWidth - edgePadding);

    let top = anchorTop - popupHeight - flipGap;
    if (top < minTopSpace) {
        top = anchorBottom + flipGap;
    }

    return { left, top };
}

module.exports = { computeAnchoredPopupPosition };
