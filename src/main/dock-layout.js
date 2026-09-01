function clampDockWidth(value, constants) {
    const minimum = constants.MIN_DOCK_WIDTH_PX || 200;
    const maximum = constants.MAX_DOCK_WIDTH || 900;
    const fallback = constants.DEFAULT_DOCK_WIDTH;
    return Math.min(Math.max(Number.parseInt(value, 10) || fallback, minimum), maximum);
}

function getFloatingBounds(workArea, settings, constants) {
    const minimumWidth = constants.MIN_FLOATING_WIDTH || 240;
    const minimumHeight = constants.MIN_FLOATING_HEIGHT || 320;
    const width = Math.min(
        Math.max(settings.defaultWindowWidth || constants.FLOATING_WIDTH, minimumWidth),
        workArea.width
    );
    const height = Math.min(
        Math.max(settings.defaultWindowHeight || constants.FLOATING_HEIGHT, minimumHeight),
        workArea.height
    );
    return {
        x: workArea.x + Math.round((workArea.width - width) / 2),
        y: workArea.y + Math.round((workArea.height - height) / 2),
        width,
        height
    };
}

function getDockedBounds(approvedDipBounds, workArea) {
    return {
        x: Math.round(approvedDipBounds.x),
        y: Math.round(workArea.y),
        width: Math.round(approvedDipBounds.width),
        height: Math.round(workArea.height)
    };
}

module.exports = { clampDockWidth, getDockedBounds, getFloatingBounds };
