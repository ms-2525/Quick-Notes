const path = require('path');

function normalizePathForComparison(filePath) {
    if (!filePath || typeof filePath !== 'string') {
        return '';
    }

    return path.normalize(filePath).toLowerCase();
}

function isPathInsideDirectory(filePath, directory) {
    if (!filePath || !directory) {
        return false;
    }

    const normalizedFile = normalizePathForComparison(path.resolve(filePath));
    const normalizedDir = normalizePathForComparison(path.resolve(directory));
    const dirWithSep = normalizedDir.endsWith(path.sep)
        ? normalizedDir
        : `${normalizedDir}${path.sep}`;

    return normalizedFile === normalizedDir || normalizedFile.startsWith(dirWithSep);
}

module.exports = {
    isPathInsideDirectory,
    normalizePathForComparison,
};