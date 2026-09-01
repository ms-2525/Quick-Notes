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
    const minWidth = constants.MIN_FLOATING_WIDTH || 240;
    const minHeight = constants.MIN_FLOATING_HEIGHT || 320;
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

module.exports = {
    computeResizeBounds,
    isWindowVisibleOnDisplays,
    resolveInitialWindowBounds,
};