const APPBAR_SUCCESS_PATTERN = /^Success\|(-?\d+)\|(-?\d+)\|(-?\d+)\|(-?\d+)$/;

function parseAppBarRect(output) {
    const match = APPBAR_SUCCESS_PATTERN.exec(String(output || '').trim());
    if (!match) {
        throw new Error(`Unexpected AppBar response: ${output}`);
    }

    const left = Number(match[1]);
    const top = Number(match[2]);
    const right = Number(match[3]);
    const bottom = Number(match[4]);
    if (right <= left || bottom <= top) {
        throw new Error(`Invalid AppBar rectangle: ${output}`);
    }

    return {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top
    };
}

module.exports = { parseAppBarRect };
