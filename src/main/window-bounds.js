/**
 * Pure window geometry helpers used by the Electron main process.
 */

function isWindowVisibleOnDisplays(bounds, displays, margin = 30) {
    const { x, y, width, height } = bounds;
    if (!Array.isArray(displays) || displays.length === 0) {
        return false;
    }

    return displays.some(display => {
        const workArea = display?.workArea;
        if (!workArea) {
            return false;
        }

        return (
            x >= workArea.x - width + margin &&
            x < workArea.x + workArea.width - margin &&
            y >= workArea.y &&
            y < workArea.y + workArea.height - margin
        );
    });
}

function resolveInitialWindowBounds(settings, primaryWorkArea, displays, constants, margin = 30) {
    const width = settings?.defaultWindowWidth || constants.FLOATING_WIDTH;
    const height = settings?.defaultWindowHeight || constants.FLOATING_HEIGHT;
    let x = settings?.windowX;
    let y = settings?.windowY;

    const hasSavedPosition = x !== undefined && y !== undefined;
    if (
        hasSavedPosition &&
        !isWindowVisibleOnDisplays({ x, y, width, height }, displays, margin)
    ) {
        x = undefined;
        y = undefined;
    }

    if (x === undefined || y === undefined) {
        x = Math.round(primaryWorkArea.x + (primaryWorkArea.width - width) / 2);
        y = Math.round(primaryWorkArea.y + (primaryWorkArea.height - height) / 2);
    }

    return { x, y, width, height };
}

function computeResizeBounds({
    workArea,
    width,
    height,
    position = 'center',
    currentBounds = null,
    constants,
}) {
    const minWidth = constants.MIN_FLOATING_WIDTH;
    const minHeight = constants.MIN_FLOATING_HEIGHT;
    const targetW = Math.max(Math.min(Math.round(width), workArea.width), minWidth);
    const targetH = Math.max(Math.min(Math.round(height), workArea.height), minHeight);

    let targetX;
    let targetY;

    if (position === 'current' && currentBounds) {
        targetX = currentBounds.x;
        targetY = currentBounds.y;

        if (targetX + targetW > workArea.x + workArea.width) {
            targetX = workArea.x + workArea.width - targetW;
        }
        if (targetY + targetH > workArea.y + workArea.height) {
            targetY = workArea.y + workArea.height - targetH;
        }
        if (targetX < workArea.x) {
            targetX = workArea.x;
        }
        if (targetY < workArea.y) {
            targetY = workArea.y;
        }
    } else if (position === 'top-left') {
        targetX = workArea.x;
        targetY = workArea.y;
    } else if (position === 'top-right') {
        targetX = workArea.x + workArea.width - targetW;
        targetY = workArea.y;
    } else if (position === 'bottom-left') {
        targetX = workArea.x;
        targetY = workArea.y + workArea.height - targetH;
    } else if (position === 'bottom-right') {
        targetX = workArea.x + workArea.width - targetW;
        targetY = workArea.y + workArea.height - targetH;
        if (targetX < workArea.x) {
            targetX = workArea.x;
        }
        if (targetY < workArea.y) {
            targetY = workArea.y;
        }
    } else {
        targetX = workArea.x + Math.round((workArea.width - targetW) / 2);
        targetY = workArea.y + Math.round((workArea.height - targetH) / 2);
    }

    return {
        x: Math.round(targetX),
        y: Math.round(targetY),
        width: targetW,
        height: targetH,
    };
}

/**
 * Bounds for rescuing a floating window left stranded by a removed display.
 *
 * When the monitor a window was on is disconnected, Windows normally moves
 * the window onto a remaining display itself. If that does not happen, the
 * frameless window would sit unreachable off-screen until relaunch. This
 * helper mirrors the startup guard in resolveInitialWindowBounds(): when the
 * window is not visible on ANY remaining display, return position-only bounds
 * pulling its top-left corner back into `fallbackWorkArea`. The size is
 * always preserved — the size belongs to the user (and to the OS's per-DPI
 * rescale), never to this rescue. Returns null when no rescue is needed.
 */
function resolveStrandedWindowBounds(bounds, displays, fallbackWorkArea, margin = 30) {
    if (!bounds || !fallbackWorkArea) return null;
    if (isWindowVisibleOnDisplays(bounds, displays, margin)) return null;

    const width = Math.round(bounds.width);
    const height = Math.round(bounds.height);

    // Keep the corner roughly where it was, clamped into the fallback work
    // area. Math.max(..., 0) pins the corner to the work-area origin when the
    // window is larger than the work area (the size is never changed here).
    const offsetX = Math.max(
        0,
        Math.min(bounds.x - fallbackWorkArea.x, fallbackWorkArea.width - width)
    );
    const offsetY = Math.max(
        0,
        Math.min(bounds.y - fallbackWorkArea.y, fallbackWorkArea.height - height)
    );

    return {
        x: Math.round(fallbackWorkArea.x + offsetX),
        y: Math.round(fallbackWorkArea.y + offsetY),
        width,
        height,
    };
}

/**
 * Whether a debounced window-position save may persist the current bounds as
 * the floating position. Re-checked when the timer fires: docking (or a
 * destroyed window) inside the debounce window must not store AppBar bounds
 * as the floating position.
 */
function canPersistFloatingPosition({ hasWindow = true, isDocked = false, isDestroyed = false } = {}) {
    return Boolean(hasWindow) && !isDocked && !isDestroyed;
}

module.exports = {
    canPersistFloatingPosition,
    computeResizeBounds,
    isWindowVisibleOnDisplays,
    resolveInitialWindowBounds,
    resolveStrandedWindowBounds,
};