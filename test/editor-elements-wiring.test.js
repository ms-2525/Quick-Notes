/**
 * Wiring guards for the editor building blocks covered by e2e tests
 * (tests/e2e/editor-elements.spec.js). These assert the structural wiring
 * stays in place; the e2e suite proves the actual behavior.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const readSource = (relativePath) =>
    fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

test('collapsible heading fold state is cleared when note content swaps', () => {
    const source = readSource('src/tiptap-editor.js');

    // Both content-replacement paths in the editor wrapper must reset the
    // fold state, otherwise folds leak across notes (hidden content bug).
    assert.match(
        source,
        /setContent\(html\) \{[\s\S]*?resetCollapsibleHeadingState\(editor\);[\s\S]*?\},/
    );
    assert.match(
        source,
        /clear\(\) \{[\s\S]*?resetCollapsibleHeadingState\(editor\);[\s\S]*?\},/
    );

    // The plugin must understand the clear signal dispatched above.
    assert.match(source, /clearSignal && clearSignal\.clear/);
});

test('trailing blank paragraphs are suppressed after converted heading and quote blocks', () => {
    const source = readSource('src/tiptap-editor.js');

    // `##` + Space used to leave a stray blank line under the heading, so the
    // next Enter looked like a double line break (same bug class as lists).
    const notAfter = source.match(/notAfter:\s*\[([\s\S]*?)\]/);
    assert.ok(notAfter, 'StarterKit trailingNode notAfter list is configured');
    for (const block of ['heading', 'blockquote', 'bulletList', 'orderedList', 'taskList']) {
        assert.ok(notAfter[1].includes(block), `notAfter excludes ${block}`);
    }
});

test('blockquotes and code blocks have themed editor styles', () => {
    const styles = readSource('src/styles/editor.css');

    assert.match(styles, /\.editor blockquote \{[\s\S]*?border-left:/);
    assert.match(styles, /\.editor pre \{[\s\S]*?background:/);
    assert.match(styles, /\.editor pre code \{/);
});

test('a selected divider gets a visible accent highlight', () => {
    const styles = readSource('src/styles/editor.css');

    // Without this, clicking a divider (or landing on it with the arrow
    // keys) shows nothing, and the next keystroke feels unrelated.
    assert.match(
        styles,
        /\.editor hr\.ProseMirror-selectednode \{[\s\S]*?border-top-color:\s*var\(--accent\);[\s\S]*?\}/
    );
});

test('divider creation and one-press deletion stay Tiptap-side and centralized', () => {
    const source = readSource('src/tiptap-editor.js');

    // StarterKit's own horizontal-rule input rules must stay OFF: their
    // space-less `---`/`—-` pattern fired on the third dash — BEFORE Space —
    // leaving a stray leading space on the line below every divider.
    assert.match(source, /horizontalRule:\s*false/);
    assert.match(
        source,
        /QuickNotesHorizontalRule = HorizontalRule\.extend\(\{[\s\S]*?addInputRules\(\) \{[\s\S]*?return \[\];/
    );

    // One-press Backspace/Delete of an adjacent divider lives in the Tiptap
    // extension (never as DOM handlers in app.js).
    assert.match(source, /AdjacentDividerDeletion = Extension\.create/);
    assert.match(source, /Backspace: \(\{ editor \}\) => deleteAdjacentRule\('before', editor\)/);
    assert.match(source, /Delete: \(\{ editor \}\) => deleteAdjacentRule\('after', editor\)/);

    // `---` must not become a divider inside list items — both typing paths
    // (space shortcut and input rule) check isInsideListItem.
    const guardUses = source.match(/isInsideListItem\(/g) || [];
    assert.ok(guardUses.length >= 3, 'isInsideListItem used by helper + both conversion paths');
});

test('task checkbox toggles skip the scroll-to-cursor and hold the scroll position', () => {
    const editorSource = readSource('src/tiptap-editor.js');

    // The guard must be CAPTURE-phase: Tiptap attaches its own change
    // listener to the checkbox itself and dispatches the update transaction
    // synchronously — a bubble-phase listener would flag the update too late.
    assert.match(
        editorSource,
        /addEventListener\(\s*'change',\s*\(\s*event\s*\)\s*=>\s*\{[\s\S]*?target\.type !== 'checkbox'[\s\S]*?\},\s*true\s*\)/,
        'capture-phase checkbox change guard should live in the editor bundle'
    );

    // The update callback must forward the skip flag to the renderer event,
    // and the flag must be consumed so later typing updates scroll again.
    assert.match(editorSource, /skipScroll: skipNextUpdateScroll/);
    assert.match(editorSource, /skipNextUpdateScroll = false;/);

    const appSource = readSource('src/app.js');

    // The renderer honours the editor event: checkbox toggles skip
    // scrollToCursor. Saving is untouched — the skip applies only to the
    // scroll call inside handleEditorInput.
    assert.match(
        appSource,
        /skipScroll: event\?\.skipScroll === true/
    );
    const scrollCall = appSource.match(/if \(!event \|\| event\.skipScroll !== true\) \{\s*scrollToCursor\(\);/);
    assert.ok(scrollCall, 'scrollToCursor stays behind the existing skipScroll check');
});
