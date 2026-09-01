/**
 * Pure peek-mode geometry. Main-process state and side effects live in
 * peek-service.js; these helpers only compute bounds so they stay
 * unit-testable (same split as dock-layout.js / dock-service.js).
 */

/** Clamp a value into [min, max]; tolerates an empty range by returning min. */
function clampInRange(value, min, max) {
    if (max < min) return min;
    return Math.min(max, Math.max(min, value));
}

/**
 * Bounds for the collapsed peek strip: same top-left corner and width as the
 * expanded window, height capped at the strip height.
 */
function computeCollapsedBounds(currentBounds, collapsedHeight) {
    const height = Math.max(1, Math.min(Number(collapsedHeight) || 0, currentBounds.height));
    return {
        x: Math.round(currentBounds.x),
        y: Math.round(currentBounds.y),
        width: Math.round(currentBounds.width),
        height: Math.round(height)
    };
}

/**
 * Bounds for the "App icon" peek style: a small square anchored at the
 * window's top-left corner. The size never grows the window and never
 * drops below 1px.
 */
function computeIconCollapsedBounds(currentBounds, iconSize) {
    const size = Math.max(
        1,
        Math.min(
            Math.round(Number(iconSize) || 0),
            currentBounds.width,
            currentBounds.height
        )
    );
    return {
        x: Math.round(currentBounds.x),
        y: Math.round(currentBounds.y),
        width: size,
        height: size
    };
}

/**
 * Bounds when peek re-expands: restore the pre-collapse size at the window's
 * current position, kept inside the work area even if the user dragged the
 * collapsed strip against a screen edge.
 */
function computeExpandedBounds(currentBounds, savedSize, workArea, constants) {
    const minWidth = constants.MIN_FLOATING_WIDTH || 200;
    const minHeight = constants.MIN_FLOATING_HEIGHT || 320;
    const width = clampInRange(
        Math.round(savedSize?.width || currentBounds.width),
        minWidth,
        Math.max(minWidth, workArea.width)
    );
    const height = clampInRange(
        Math.round(savedSize?.height || currentBounds.height),
        minHeight,
        Math.max(minHeight, workArea.height)
    );
    return {
        x: clampInRange(Math.round(currentBounds.x), workArea.x, workArea.x + workArea.width - width),
        y: clampInRange(Math.round(currentBounds.y), workArea.y, workArea.y + workArea.height - height),
        width,
        height
    };
}

module.exports = { computeCollapsedBounds, computeIconCollapsedBounds, computeExpandedBounds };
