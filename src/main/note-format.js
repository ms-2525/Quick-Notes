const { CONSTANTS } = require('../constants.js');

// Windows-invalid filename characters: the character list lives once in
// CONSTANTS.INVALID_FILENAME_CHAR_CLASS; this module builds its own /g
// matcher (a shared /g RegExp would be stateful with .test()).
const INVALID_FILENAME_CHARS = new RegExp(CONSTANTS.INVALID_FILENAME_CHAR_CLASS, 'g');

function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function unescapeHtml(text) {
    if (!text) return '';
    // Decode ampersands first so nested entities retain their intended text.
    return text
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
}

function extractNoteId(htmlContent) {
    if (typeof htmlContent !== 'string') return null;
    const match = htmlContent.match(
        /<meta\s+name=["']?note-id["']?\s+content=["']([^"']*)["']/i
    );
    if (!match) return null;

    const noteId = Number.parseInt(match[1], 10);
    return Number.isFinite(noteId) ? noteId : null;
}

function sanitizeFilename(title, maxLength = CONSTANTS.MAX_NOTE_TITLE_LENGTH) {
    if (!title || typeof title !== 'string') return 'Untitled.html';

    let safe = title
        .replace(INVALID_FILENAME_CHARS, '_')
        .replace(/[\x00-\x1f\x80-\x9f]/g, '')
        .trim();

    if (safe.length > maxLength) safe = safe.substring(0, maxLength).trim();
    if (!safe) safe = 'Untitled';
    return `${safe}.html`;
}

function createNoteHtml(note) {
    const title = escapeHtml(note.title || 'Untitled');
    const content = note.content || '';
    const parsedId = Number.parseInt(note.id, 10);
    const id = Number.isFinite(parsedId) ? parsedId : Date.now();
    const pinned = note.pinned ? 'true' : 'false';
    const createdAt = escapeHtml(note.createdAt || new Date().toISOString());
    const updatedAt = escapeHtml(note.updatedAt || new Date().toISOString());
    const tags = escapeHtml((note.tags || []).slice(0, CONSTANTS.MAX_TAGS_PER_NOTE).join(','));

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="note-id" content="${id}">
    <meta name="note-pinned" content="${pinned}">
    <meta name="note-created" content="${createdAt}">
    <meta name="note-updated" content="${updatedAt}">
    <meta name="note-title" content="${title}">
    <meta name="note-tags" content="${tags}">
    <title>${title}</title>
    <style>
        body { font-family: "IBM Plex Sans", "Segoe UI", Arial, sans-serif; max-width: 800px; margin: 40px auto; padding: 20px; line-height: 1.6; color: #333; background: #fff; }
        .note-content { margin-top: 20px; }
        h1, h2, h3, h4 { margin-top: 1.5em; margin-bottom: 0.5em; }
        ul, ol { padding-left: 2em; }
        li { margin: 0.3em 0; }
        hr { border: none; border-top: 2px solid #ddd; margin: 1.5em 0; }
        img { max-width: 100%; height: auto; border-radius: 4px; }
        b, strong { font-weight: 700; }
        i, em { font-style: italic; }
        u { text-decoration: underline; }
        a { color: #6b9bcf; } /* matches tokens.css --accent */
    </style>
</head>
<body>
    <h1>${title}</h1>
    <div class="note-content">
${content}
    </div>
</body>
</html>`;
}

function readMetaContent(htmlContent, name) {
    const match = htmlContent.match(
        new RegExp(`<meta\\s+name=["']?${name}["']?\\s+content=["']([^"']*)["']`, 'i')
    );
    return match ? match[1] : null;
}

function extractNoteMeta(htmlContent) {
    return {
        id: extractNoteId(htmlContent),
        pinned: readMetaContent(htmlContent, 'note-pinned'),
        createdAt: readMetaContent(htmlContent, 'note-created'),
        updatedAt: readMetaContent(htmlContent, 'note-updated'),
        title: readMetaContent(htmlContent, 'note-title'),
        tags: readMetaContent(htmlContent, 'note-tags'),
    };
}

function sliceBalancedDivContent(contentSection) {
    let depth = 1;
    let pos = 0;

    while (depth > 0 && pos < contentSection.length) {
        const openMatch = contentSection.substring(pos).match(/<div[^>]*>/i);
        const closeMatch = contentSection.substring(pos).match(/<\/div>/i);
        const openPos = openMatch ? pos + openMatch.index : -1;
        const closePos = closeMatch ? pos + closeMatch.index : -1;

        if (closePos !== -1 && (openPos === -1 || closePos < openPos)) {
            depth -= 1;
            if (depth === 0) {
                return contentSection.substring(0, closePos).trim();
            }
            pos = closePos + 6;
        } else if (openPos !== -1) {
            depth += 1;
            pos = openPos + openMatch[0].length;
        } else {
            break;
        }
    }

    return contentSection.trim();
}

function extractNoteContentDiv(htmlContent) {
    const contentStartMatch = htmlContent.match(/<div\s+class=["']?note-content["']?\s*>/i);
    const bodyEndMatch = htmlContent.match(/<\/body>/i);
    if (!contentStartMatch || !bodyEndMatch) {
        return { content: '', foundWrapper: false };
    }

    const startIndex = contentStartMatch.index + contentStartMatch[0].length;
    const endIndex = bodyEndMatch.index;
    if (startIndex >= endIndex) {
        return { content: '', foundWrapper: true };
    }

    let content = sliceBalancedDivContent(htmlContent.substring(startIndex, endIndex));
    if (/^\s*<\/div>\s*$/i.test(content)) {
        content = '';
    }

    return { content, foundWrapper: true };
}

function extractLegacyBodyContent(htmlContent) {
    const bodyStartMatch = htmlContent.match(/<body[^>]*>/i);
    const bodyEndMatch = htmlContent.match(/<\/body>/i);
    if (!bodyStartMatch || !bodyEndMatch) {
        return '';
    }

    const startIndex = bodyStartMatch.index + bodyStartMatch[0].length;
    const endIndex = bodyEndMatch.index;
    if (startIndex >= endIndex) {
        return '';
    }

    return htmlContent
        .substring(startIndex, endIndex)
        .trim()
        .replace(/<h1[^>]*>[\s\S]*?<\/h1>\s*/i, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .trim();
}

function recoverLegacyBodyContent(htmlContent) {
    const cleanedHtml = htmlContent
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<meta[^>]*>/gi, '')
        .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '');
    const bodyMatch = cleanedHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (!bodyMatch) {
        return '';
    }

    let bodyContent = bodyMatch[1].replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, '');
    bodyContent = bodyContent.replace(/\{[\s\S]*?\}/g, '');
    const textContent = bodyContent
        .replace(/<div[^>]*>/gi, '<div>')
        .replace(/<\/div>/gi, '</div>')
        .replace(/<br\s*\/?>/gi, '<br>')
        .replace(/<hr\s*\/?>/gi, '<hr>')
        .trim();

    if (textContent && textContent !== '<div></div>') {
        return textContent;
    }
    return '';
}

function resolveNoteId(metaId, filename) {
    if (metaId && metaId > 0) {
        return metaId;
    }

    const timestampMatch = filename.match(/(\d{13})/);
    return timestampMatch ? Number.parseInt(timestampMatch[1], 10) : Date.now();
}

function resolveNoteTitle(metaTitle, htmlContent, filename) {
    if (metaTitle) {
        return unescapeHtml(metaTitle);
    }

    const titleFromH1 = htmlContent.match(/<h1[^>]*>([^<]*)<\/h1>/i);
    if (titleFromH1?.[1]) {
        return unescapeHtml(titleFromH1[1]);
    }

    return filename.replace(/\.html$/i, '');
}

function parseNoteTags(rawTags) {
    if (!rawTags) {
        return [];
    }
    return unescapeHtml(rawTags)
        .split(',')
        .filter(tag => tag && tag.trim());
}

function buildNoteRecord(meta, content, filename, htmlContent) {
    const now = new Date().toISOString();
    return {
        id: resolveNoteId(meta.id, filename),
        title: resolveNoteTitle(meta.title, htmlContent, filename) || 'Untitled',
        content,
        pinned: meta.pinned === 'true',
        deletedAt: null,
        createdAt: meta.createdAt || now,
        updatedAt: meta.updatedAt || now,
        filename,
        tags: parseNoteTags(meta.tags),
    };
}

/**
 * True when the text contains at least one HTML tag. Our notes always do
 * (wrapper div or legacy body); plain text / binary garbage does not.
 */
function looksLikeHtml(htmlContent) {
    return /<[a-z][^>]*>/i.test(htmlContent);
}

function parseNoteHtml(htmlContent, filename, attemptRecovery = true) {
    try {
        if (!htmlContent || typeof htmlContent !== 'string') {
            return { success: false, error: 'Invalid content' };
        }
        // Non-empty files with no HTML structure at all are not note files.
        // A valid document with an empty body is NOT corrupt and passes here.
        if (!looksLikeHtml(htmlContent)) {
            return { success: false, error: 'Not an HTML note file' };
        }

        const meta = extractNoteMeta(htmlContent);
        let { content, foundWrapper } = extractNoteContentDiv(htmlContent);

        if (!foundWrapper && !content) {
            content = extractLegacyBodyContent(htmlContent);
        }

        if (!foundWrapper && !content && attemptRecovery) {
            content = recoverLegacyBodyContent(htmlContent);
        }

        return {
            success: true,
            note: buildNoteRecord(meta, content, filename, htmlContent),
        };
    } catch (error) {
        return { success: false, error: error.message };
    }
}

module.exports = {
    createNoteHtml,
    extractNoteContentDiv,
    extractNoteId,
    extractNoteMeta,
    parseNoteHtml,
    sanitizeFilename,
};
