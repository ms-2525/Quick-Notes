function getPhysicalDisplayBounds(display, screenApi = null) {
    if (
        process.platform === 'win32' &&
        screenApi &&
        typeof screenApi.dipToScreenRect === 'function'
    ) {
        return screenApi.dipToScreenRect(null, display.bounds);
    }

    const scaleFactor = display.scaleFactor || 1;
    return {
        x: Math.round(display.bounds.x * scaleFactor),
        y: Math.round(display.bounds.y * scaleFactor),
        width: Math.round(display.bounds.width * scaleFactor),
        height: Math.round(display.bounds.height * scaleFactor),
    };
}

function scaleDockWidthToPhysical(width, scaleFactor = 1) {
    return Math.round(width * scaleFactor);
}

function buildAppBarArgs(action, { side, width, handle, display }, screenApi = null) {
    const physicalDisplay = getPhysicalDisplayBounds(display, screenApi);
    const physicalWidth = scaleDockWidthToPhysical(width, display.scaleFactor || 1);

    return [
        '-Action',
        action,
        '-Side',
        side,
        '-Width',
        physicalWidth.toString(),
        '-Handle',
        handle,
        '-ScreenX',
        physicalDisplay.x.toString(),
        '-ScreenY',
        physicalDisplay.y.toString(),
        '-ScreenWidth',
        physicalDisplay.width.toString(),
        '-ScreenHeight',
        physicalDisplay.height.toString(),
    ];
}

module.exports = {
    buildAppBarArgs,
    getPhysicalDisplayBounds,
    scaleDockWidthToPhysical,
};