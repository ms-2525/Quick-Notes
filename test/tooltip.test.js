const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
    TOOLTIP_SOURCE_SELECTOR,
    pickTooltipContent,
    resolveShortcutKeys,
    resolveTooltipLabel,
    splitShortcutKeys,
} = require('../src/renderer/tooltip.js');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');

/** Fake document resolving only the forward targets a test names. */
function fakeDoc(targets) {
    return { querySelector: selector => targets[selector] || null };
}

test('pickTooltipContent: plain controls show the label plus any shortcut', () => {
    assert.deepEqual(
        pickTooltipContent({ label: 'Show all notes', shortcut: 'Ctrl+F' }),
        { text: 'Show all notes', shortcut: 'Ctrl+F' }
    );
    assert.deepEqual(
        pickTooltipContent({ label: 'Settings' }),
        { text: 'Settings', shortcut: null }
    );
});

test('pickTooltipContent: no label means no tooltip', () => {
    assert.equal(pickTooltipContent({}), null);
    assert.equal(pickTooltipContent({ label: '   ' }), null);
    assert.equal(pickTooltipContent({ label: '   ', shortcut: 'Ctrl+D' }), null);
});

test('pickTooltipContent: actions without a shortcut still show their name', () => {
    // ⋮ menu items for shortcut-less actions get a label-only tooltip.
    assert.deepEqual(
        pickTooltipContent({ label: 'Settings' }),
        { text: 'Settings', shortcut: null }
    );
});

test('splitShortcutKeys: splits combos into individual key chips', () => {
    assert.deepEqual(splitShortcutKeys('Ctrl+Shift+T'), ['Ctrl', 'Shift', 'T']);
    assert.deepEqual(splitShortcutKeys('F11'), ['F11']);
    assert.deepEqual(splitShortcutKeys(' Ctrl + D '), ['Ctrl', 'D']);
    assert.deepEqual(splitShortcutKeys(undefined), []);
    assert.deepEqual(splitShortcutKeys(''), []);
});

test('resolveShortcutKeys: prefers the element own shortcut', () => {
    const el = { dataset: { shortcut: 'Ctrl+D', forwardTarget: '#elsewhere' } };
    assert.equal(resolveShortcutKeys(el, fakeDoc({ '#elsewhere': { dataset: {} } })), 'Ctrl+D');
});

test('resolveShortcutKeys: menu items inherit the shortcut of the button they forward to', () => {
    const item = { dataset: { forwardTarget: '#focus-toggle-btn' } };
    const doc = fakeDoc({ '#focus-toggle-btn': { dataset: { shortcut: 'F11' } } });
    assert.equal(resolveShortcutKeys(item, doc), 'F11');
});

test('resolveShortcutKeys: missing or shortcut-less forward targets yield null', () => {
    const item = { dataset: { forwardTarget: '#peek-toggle-btn' } };
    assert.equal(resolveShortcutKeys(item, fakeDoc({ '#peek-toggle-btn': { dataset: {} } })), null);
    assert.equal(resolveShortcutKeys({ dataset: { forwardTarget: '#gone' } }, fakeDoc({})), null);
    assert.equal(resolveShortcutKeys({ dataset: {} }, fakeDoc({})), null);
});

test('resolveTooltipLabel: prefers the element own label', () => {
    const el = { dataset: { tooltip: 'Settings', forwardTarget: '#settings-btn' } };
    assert.equal(
        resolveTooltipLabel(el, fakeDoc({ '#settings-btn': { dataset: { tooltip: 'Other' } } })),
        'Settings'
    );
});

test('resolveTooltipLabel: menu items inherit the label of the button they forward to', () => {
    const item = { dataset: { forwardTarget: '#settings-btn' } };
    const doc = fakeDoc({ '#settings-btn': { dataset: { tooltip: 'Settings' } } });
    assert.equal(resolveTooltipLabel(item, doc), 'Settings');
});

test('resolveTooltipLabel: missing forward target yields null', () => {
    assert.equal(resolveTooltipLabel({ dataset: { forwardTarget: '#gone' } }, fakeDoc({})), null);
    assert.equal(resolveTooltipLabel({ dataset: {} }, fakeDoc({})), null);
});

test('a controller without a DOM stays inert', () => {
    const { createTooltipController } = require('../src/renderer/tooltip.js');
    const controller = createTooltipController({ doc: null });
    assert.doesNotThrow(() => controller.hide());
    assert.doesNotThrow(() => controller.destroy());
});

// --- index.html contract: the tooltip sources stay declared ---------------

/** The opening tag of an element, located by its id attribute. */
function openingTag(id) {
    const marker = `id="${id}"`;
    const idIndex = html.indexOf(marker);
    assert.notEqual(idIndex, -1, `#${id} should exist in index.html`);
    const start = html.lastIndexOf('<', idIndex);
    const end = html.indexOf('>', idIndex);
    return html.slice(start, end + 1);
}

const TITLEBAR_BUTTON_IDS = [
    'sidebar-toggle-btn',
    'notes-view-btn',
    'floating-top-toggle-btn',
    'typewriter-toggle-btn',
    'focus-toggle-btn',
    'peek-toggle-btn',
    'settings-btn',
    'reset-size-btn-titlebar',
    'titlebar-overflow-btn',
    'minimize-btn',
    'maximize-btn',
    'close-btn',
    // Focus Mode's title-row controls (the titlebar's surrogate there).
    'focus-menu-btn',
    'focus-mode-exit-btn',
];

test('every titlebar button opts into the shared tooltip', () => {
    for (const id of TITLEBAR_BUTTON_IDS) {
        assert.match(
            openingTag(id),
            /data-tooltip="/,
            `#${id} should declare data-tooltip`
        );
    }
});

test('shortcuts are declared once, on the real buttons', () => {
    const expected = {
        'sidebar-toggle-btn': 'Ctrl+D',
        'notes-view-btn': 'Ctrl+F',
        'floating-top-toggle-btn': 'Ctrl+Shift+T',
        'focus-toggle-btn': 'F11',
        'reset-size-btn-titlebar': 'Ctrl+Shift+R',
        'focus-mode-exit-btn': 'F11',
    };
    for (const [id, shortcut] of Object.entries(expected)) {
        const tag = openingTag(id);
        assert.ok(
            tag.includes(`data-shortcut="${shortcut}"`),
            `#${id} should declare data-shortcut="${shortcut}"`
        );
    }
});

test('titlebar buttons keep an accessible name instead of the native title', () => {
    for (const id of TITLEBAR_BUTTON_IDS) {
        const tag = openingTag(id);
        // The native title tooltip would appear next to the shared one.
        assert.doesNotMatch(tag, /\stitle="/, `#${id} should not use the native title tooltip`);
        assert.match(tag, /aria-label="/, `#${id} should keep an aria-label`);
    }
});

test('⋮ menu items qualify as tooltip sources via their forward target', () => {
    // Regression: ⋮ items only carry data-forward-target, so the source
    // selector must include it — otherwise hovering a menu item shows
    // nothing at all.
    assert.match(TOOLTIP_SOURCE_SELECTOR, /data-forward-target/);
});

test('every ⋮ menu item forwards to a real button that carries a tooltip', () => {
    const targets = [...html.matchAll(/data-forward-target="#([^"]+)"/g)]
        .map(match => match[1]);
    assert.ok(targets.length >= 10, 'index.html should declare the ⋮ forward targets');
    for (const id of targets) {
        assert.match(
            openingTag(id),
            /data-tooltip="/,
            `#${id} (forward target) should declare data-tooltip for the ⋮ items pointing at it`
        );
    }
});
