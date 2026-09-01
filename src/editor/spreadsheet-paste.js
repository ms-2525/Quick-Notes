function normalizeClipboardText(value) {
    return (value || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\u200b/g, '')
        .replace(/\u200c/g, '')
        .replace(/\u200d/g, '')
        .replace(/\ufeff/g, '')
        .trim();
}

function escapeHtmlText(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function parseSpreadsheetPlainText(plain) {
    if (typeof plain !== 'string' || plain.length === 0) {
        return null;
    }

    let text = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (text.endsWith('\n')) {
        text = text.slice(0, -1);
    }

    const lines = text.split('\n');
    if (lines.length === 0) {
        return null;
    }

    let maxCols = 0;
    const matrix = lines.map(line => {
        const cells = line.split('\t');
        maxCols = Math.max(maxCols, cells.length);
        return cells;
    });

    if (maxCols === 0) {
        return null;
    }

    matrix.forEach(row => {
        while (row.length < maxCols) {
            row.push('');
        }
    });

    return { rows: matrix.length, cols: maxCols, matrix };
}

function looksLikeSpreadsheetPlainText(plain) {
    if (!plain) {
        return false;
    }

    return plain.includes('\t') || /[\r\n]/.test(plain);
}

function buildTableHtmlFromPlainText(plain) {
    const parsed = parseSpreadsheetPlainText(plain);
    if (!parsed || parsed.rows < 1 || parsed.cols < 1) {
        return null;
    }

    const body = parsed.matrix
        .map(row => {
            const cells = row
                .map(cell => {
                    const text = escapeHtmlText(cell).replace(/\n/g, '<br>');
                    return `<td><p>${text}</p></td>`;
                })
                .join('');
            return `<tr>${cells}</tr>`;
        })
        .join('');

    return `<table><tbody>${body}</tbody></table>`;
}

module.exports = {
    buildTableHtmlFromPlainText,
    escapeHtmlText,
    looksLikeSpreadsheetPlainText,
    normalizeClipboardText,
    parseSpreadsheetPlainText,
};