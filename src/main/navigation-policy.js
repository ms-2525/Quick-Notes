const path = require('path');

/**
 * Convert a file: URL (or plain path) to a normalized local filesystem path
 * for comparison. Returns '' when the URL is not a local file path.
 */
function fileUrlToPath(url) {
    if (!url || typeof url !== 'string') {
        return '';
    }

    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'file:') {
            return '';
        }
        let pathname = decodeURIComponent(parsed.pathname || '');
        // Windows: file:///C:/path → /C:/path → C:/path
        if (/^\/[A-Za-z]:/.test(pathname)) {
            pathname = pathname.slice(1);
        }
        return path.normalize(pathname);
    } catch {
        return '';
    }
}

/**
 * True only when navigation targets the app's own index.html entry file.
 * Blocks in-window navigation to http(s), other local files, etc.
 */
function isAllowedAppNavigation(url, appEntryFilePath) {
    if (!appEntryFilePath || typeof appEntryFilePath !== 'string') {
        return false;
    }

    const targetPath = fileUrlToPath(url);
    if (!targetPath) {
        return false;
    }

    const allowed = path.normalize(appEntryFilePath);
    return targetPath.toLowerCase() === allowed.toLowerCase();
}

module.exports = {
    fileUrlToPath,
    isAllowedAppNavigation,
};
