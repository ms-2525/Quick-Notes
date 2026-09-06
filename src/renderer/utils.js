const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function safeString(value, fallback = '') {
    return typeof value === 'string' ? value : fallback;
}

function safeBoolean(value, fallback = false) {
    return typeof value === 'boolean' ? value : fallback;
}

function safeArray(value) {
    return Array.isArray(value) ? value : [];
}

function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatRelativeTime(isoString, now = new Date()) {
    if (!isoString) return '-';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '-';
    const diffMs = Math.max(0, now - date);
    const seconds = Math.floor(diffMs / 1000);
    const minutes = Math.floor(diffMs / 60000);
    if (seconds < 60) {
        const bucket = Math.floor(seconds / 10) * 10;
        return bucket <= 0 ? 'Just now' : `${bucket} sec ago`;
    }
    if (minutes < 60) return `${minutes} min ago`;
    return date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
}

function formatShortDate(isoString) {
    if (!isoString) return '-';
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
    });
}

function formatDateTimeStamp(date = new Date()) {
    const month = MONTHS_SHORT[date.getMonth()] || '';
    const hours24 = date.getHours();
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${date.getDate()} ${month} ${String(date.getFullYear()).slice(-2)}, `
        + `${hours24 % 12 || 12}:${minutes} ${hours24 >= 12 ? 'pm' : 'am'}`;
}

function isNoteDeleted(note) {
    return Boolean(note?.deletedAt);
}

function sortActiveNotes(notes) {
    return notes.filter(note => !isNoteDeleted(note)).sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
    });
}

function normalizeNoteRecord(note, index = 0, now = new Date().toISOString()) {
    const createdAt = safeString(note?.createdAt, now);
    const updatedAt = safeString(note?.updatedAt, createdAt);
    const deletedAt = typeof note?.deletedAt === 'string' ? note.deletedAt : null;
    const id = Number.isFinite(Number(note?.id))
        ? Number(note.id)
        : Date.now() + index;
    // Tag hygiene only — the max-tags RULE lives at the tags boundary
    // (limitTags with CONSTANTS.MAX_TAGS_PER_NOTE) and in note-format.
    const tags = safeArray(note?.tags)
        .map(tag => safeString(tag).trim())
        .filter(Boolean);

    return {
        id,
        title: safeString(note?.title, `Note ${index + 1}`),
        content: safeString(note?.content, ''),
        pinned: safeBoolean(note?.pinned, false),
        deletedAt,
        createdAt,
        updatedAt,
        tags
    };
}

module.exports = {
    escapeHtml,
    formatDateTimeStamp,
    formatRelativeTime,
    formatShortDate,
    isNoteDeleted,
    normalizeNoteRecord,
    safeArray,
    safeBoolean,
    safeString,
    sortActiveNotes
};
