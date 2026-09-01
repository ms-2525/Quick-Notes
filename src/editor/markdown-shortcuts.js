/**
 * Shared markdown typing shortcuts for TipTap input rules and space-key handling.
 */

const MARKDOWN_SHORTCUTS = [
    {
        id: 'bulletList',
        inputRule: /^[-*]\s$/,
        spacePattern: /^[-*]$/,
    },
    {
        id: 'orderedList',
        inputRule: /^(\d+)\.\s$/,
        spacePattern: /^(\d+)\.$/,
    },
    {
        id: 'taskList',
        inputRule: /^\[( |x|X)?\]\s$/,
        spacePattern: /^\[( |x|X)?\]$/,
    },
    {
        id: 'horizontalRule',
        // NOTE: the Typography extension rewrites `--` into an em dash (—)
        // the moment the second dash is typed, so by the time the user
        // finishes typing `---` the text is actually `—-`. Both the ASCII
        // and the em-dash form must be accepted, or the Space shortcut can
        // never fire and StarterKit's own (space-less) rule takes over.
        inputRule: /^(?:---|—-)\s$/,
        spacePattern: /^(?:---|—-)$/,
    },
    {
        id: 'heading',
        inputRule: /^(#{1,4})\s$/,
        spacePattern: /^(#{1,4})$/,
    },
];

function matchMarkdownSpaceShortcut(textBefore) {
    if (typeof textBefore !== 'string' || textBefore.length === 0) {
        return null;
    }

    for (const shortcut of MARKDOWN_SHORTCUTS) {
        const match = textBefore.match(shortcut.spacePattern);
        if (match) {
            return {
                id: shortcut.id,
                match,
            };
        }
    }

    return null;
}

function getMarkdownInputRulePatterns() {
    return MARKDOWN_SHORTCUTS.map(shortcut => shortcut.inputRule);
}

module.exports = {
    MARKDOWN_SHORTCUTS,
    getMarkdownInputRulePatterns,
    matchMarkdownSpaceShortcut,
};