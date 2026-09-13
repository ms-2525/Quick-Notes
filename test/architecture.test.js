const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { CONSTANTS } = require('../src/constants.js');

const root = path.join(__dirname, '..');

test('all local HTML assets exist and element IDs are unique', () => {
    const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
    const localAssets = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
        .map(match => match[1])
        .filter(source => !/^(https?:|data:|#)/.test(source));
    const generatedAssets = new Map([
        ['app.bundle.js', 'app.js'],
        ['tiptap-editor.bundle.js', 'tiptap-editor.js']
    ]);
    for (const source of localAssets) {
        const assetPath = path.join(root, 'src', source);
        const sourcePath = generatedAssets.has(source)
            ? path.join(root, 'src', generatedAssets.get(source))
            : assetPath;
        assert.equal(fs.existsSync(assetPath) || fs.existsSync(sourcePath), true, `Missing asset: ${source}`);
    }

    // Self-hosted fonts used by styles/fonts.css
    const fontsCss = fs.readFileSync(path.join(root, 'src/styles/fonts.css'), 'utf8');
    const fontUrls = [...fontsCss.matchAll(/url\("([^"]+)"\)/g)].map(match => match[1]);
    assert.ok(fontUrls.length >= 1, 'fonts.css should reference local font files');
    for (const fontUrl of fontUrls) {
        const fontPath = path.normalize(path.join(root, 'src/styles', fontUrl));
        assert.equal(fs.existsSync(fontPath), true, `Missing font file: ${fontUrl}`);
    }

    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, 'index.html contains duplicate element IDs');

    const stylesheet = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
    const imports = [...stylesheet.matchAll(/@import url\("([^"]+)"\)/g)].map(match => match[1]);
    for (const importedFile of imports) {
        assert.equal(
            fs.existsSync(path.join(root, 'src', importedFile)),
            true,
            `Missing CSS module: ${importedFile}`
        );
    }
});

test('main and preload do not register raw string IPC channels', () => {
    for (const filename of ['main.js', 'preload.js']) {
        const source = fs.readFileSync(path.join(root, filename), 'utf8');
        assert.doesNotMatch(
            source,
            /(?:ipcMain\.(?:handle|on)|ipcRenderer\.(?:invoke|on|once|send|sendSync)|webContents\.send)\(\s*['"]/,
            `${filename} contains a raw IPC channel`
        );
    }
});

test('table context menu suppresses the native Electron menu', () => {
    const channels = fs.readFileSync(path.join(root, 'src/ipc-channels.js'), 'utf8');
    const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
    const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');

    assert.match(channels, /SUPPRESS_NATIVE_CONTEXT_MENU:\s*'suppress-native-context-menu'/);
    assert.match(preload, /sendSync\(IPC_CHANNELS\.SUPPRESS_NATIVE_CONTEXT_MENU\)/);
    assert.match(preload, /suppressNativeContextMenu:\s*\(\)\s*=>/);
    assert.match(main, /ipcMain\.on\(IPC_CHANNELS\.SUPPRESS_NATIVE_CONTEXT_MENU/);
    assert.match(main, /suppressNativeContextMenuUntil/);
    assert.match(appSource, /suppressNativeContextMenu\(\)/);
    assert.match(appSource, /function handleTableContextMenu/);
});

test('Empty Trash rides the shared IPC bridge with a real confirm', () => {
    const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
    const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');

    // The bridge stays the only file-delete path for the renderer.
    assert.match(preload, /emptyTrash:\s*\(\)\s*=>\s*ipcRenderer\.invoke\(IPC_CHANNELS\.EMPTY_TRASH\)/);
    // The UI must actually reference the bridge (button, handler, IPC call).
    assert.match(html, /id="empty-trash-btn"/);
    assert.match(appSource, /emptyTrashBtn/);
    assert.match(appSource, /callApi\('emptyTrash'\)/);
    // Destructive: the confirm must say the action cannot be undone.
    assert.match(appSource, /Permanently delete all notes in Trash\? This cannot be undone\./);
});

test('dead leftovers stay dead (no orphan helpers in maintained sources)', () => {
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
    const notesListSource = fs.readFileSync(path.join(root, 'src/renderer/notes-list.js'), 'utf8');

    // Write-only state, unused wrappers and unused helpers are traps for the
    // next agent — they must not silently return through a careless merge.
    assert.doesNotMatch(appSource, /lastActiveNoteId/);
    assert.doesNotMatch(appSource, /formatTimestamp/);
    assert.doesNotMatch(appSource, /enqueuePendingSave/);
    assert.doesNotMatch(notesListSource, /buildNotePreviewText/);
});

test('duplicated limits stay single-source (title max, filename chars, find cap)', () => {
    // Title max: CONSTANTS owns the number; the main-process filename
    // builder defaults to it, and the static HTML copies (maxlength +
    // counter boot text) are pinned here — they cannot import the runtime
    // constant, so drift would otherwise be silent.
    const noteFormatSource = fs.readFileSync(path.join(root, 'src/main/note-format.js'), 'utf8');
    assert.match(noteFormatSource, /maxLength\s*=\s*CONSTANTS\.MAX_NOTE_TITLE_LENGTH/);
    assert.doesNotMatch(noteFormatSource, /maxLength\s*=\s*120\b/);

    const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
    const maxLength = html.match(/<input id="note-title-input"[^>]*\smaxlength="(\d+)"/);
    assert.ok(maxLength, 'the title input must declare a maxlength');
    assert.equal(Number(maxLength[1]), CONSTANTS.MAX_NOTE_TITLE_LENGTH);
    const bootCounter = html.match(/<span id="title-char-counter"[^>]*>0\/(\d+)</);
    assert.ok(bootCounter, 'the title counter must ship a static boot value');
    assert.equal(Number(bootCounter[1]), CONSTANTS.MAX_NOTE_TITLE_LENGTH);

    // Invalid filename characters: one owner in CONSTANTS; the main-process
    // filename builder and the renderer title sanitizer each build their own
    // /g matcher from it. A second literal char class is forbidden.
    const noteTextSource = fs.readFileSync(path.join(root, 'src/renderer/note-text.js'), 'utf8');
    const constantsSource = fs.readFileSync(path.join(root, 'src/constants.js'), 'utf8');
    assert.match(constantsSource, /INVALID_FILENAME_CHAR_CLASS/);
    for (const source of [noteFormatSource, noteTextSource]) {
        assert.match(source, /new RegExp\(\s*CONSTANTS\.INVALID_FILENAME_CHAR_CLASS\s*,\s*'g'\s*\)/);
        assert.equal(
            source.includes(String.raw`[\\/:*?"<>|]`),
            false,
            'the invalid-filename character class must live only in constants.js'
        );
    }

    // Find-in-note cap: note-search.js owns the value; the Tiptap adapter
    // imports it instead of keeping a mirrored literal.
    const editorSource = fs.readFileSync(path.join(root, 'src/tiptap-editor.js'), 'utf8');
    const noteSearchSource = fs.readFileSync(path.join(root, 'src/editor/note-search.js'), 'utf8');
    assert.match(noteSearchSource, /DEFAULT_MAX_MATCHES\s*=\s*2000/);
    assert.match(editorSource, /DEFAULT_MAX_MATCHES/);
    assert.doesNotMatch(editorSource, /\b2000\b/);
});

test('exports removed by the audit cleanup stay removed', () => {
    const exportsBlock = (file) => {
        const source = fs.readFileSync(path.join(root, file), 'utf8');
        return source.match(/module\.exports\s*=\s*\{([\s\S]*?)\};/)?.[1] ?? '';
    };
    const removed = {
        'src/main/note-format.js': ['buildNoteRecord', 'recoverLegacyBodyContent', 'escapeHtml', 'unescapeHtml'],
        'src/main/url-policy.js': ['ALLOWED_EXTERNAL_PROTOCOLS'],
        'src/main/image-path-policy.js': ['normalizePathForComparison'],
        'src/renderer/notes-list.js': ['buildNoteListItem', 'normalizeSearchQuery', 'noteMatchesTag'],
        'src/renderer/trash-list.js': ['buildTrashListItem'],
        'src/renderer/utils.js': ['safeString'],
        'src/renderer/tooltip.js': ['DEFAULT_DELAY_MS'],
        'src/renderer/settings-helpers.js': ['SETTINGS_COMPARE_KEYS'],
        'src/renderer/titlebar-overflow.js': ['OVERFLOW_SLACK_PX'],
        'src/renderer/keyboard-shortcuts.js': ['CTRL_SHORTCUT_ACTIONS'],
        'src/editor/excel-table-html.js': [
            'EXCEL_NOISE_MEDIA_SELECTOR',
            'countLeadingEmptyRows',
            'countTrailingEmptyRows',
            'getDirectRowCells',
            'removeExcelMedia',
            'scoreTable',
        ],
        'tests/helpers/app-session.js': ['AppSession', 'DATA_ROOT'],
    };
    for (const [file, names] of Object.entries(removed)) {
        const block = exportsBlock(file);
        for (const name of names) {
            assert.doesNotMatch(
                block,
                new RegExp(`\\b${name}\\b`),
                `${file} must not re-export ${name} — it has no production or test consumer`
            );
        }
    }

    // Service bags carry only members callers actually use.
    const backupSource = fs.readFileSync(path.join(root, 'src/main/backup-service.js'), 'utf8');
    assert.doesNotMatch(backupSource, /getLatestStatus,\s*COMPLETE_MARKER/);
    const dockSource = fs.readFileSync(path.join(root, 'src/main/dock-service.js'), 'utf8');
    assert.doesNotMatch(dockSource, /return \{\s*dockState,/);
});

test('quick-menu availability and dock-split math stay in their modules', () => {
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
    const overflowSource = fs.readFileSync(path.join(root, 'src/renderer/titlebar-overflow.js'), 'utf8');
    const dockSplitSource = fs.readFileSync(path.join(root, 'src/renderer/dock-split.js'), 'utf8');

    // Both ⋮ menus must keep sharing ONE availability brain and ONE item
    // renderer, owned by titlebar-overflow.js — the orchestrator must not
    // re-inline them (same fence style as the tags/list extracts).
    assert.doesNotMatch(
        appSource,
        /function\s+(?:isQuickMenuActionAvailable|renderQuickMenuItems|syncFocusMenuState|updateTitlebarOverflow|applyTitlebarOverflow|setTitlebarOverflowMenuVisible|scheduleTitlebarOverflowUpdate)\b/,
        'src/app.js must not re-inline quick-menu/overflow logic owned by titlebar-overflow.js'
    );
    assert.doesNotMatch(
        appSource,
        /(?:DOCKED_NOOP_ACTION_IDS|FOCUS_MODE_UNREACHABLE_ACTION_IDS|TITLEBAR_COLLAPSE_ORDER)/,
        'src/app.js must not keep private copies of the availability/collapse rules'
    );
    // The rules live exactly once: in the overflow module.
    assert.match(overflowSource, /function isQuickMenuActionAvailable/);
    assert.match(overflowSource, /function renderQuickMenuItems/);
    assert.match(overflowSource, /function createTitlebarOverflowController/);

    // The dock-split ratio rule stays pure and inside dock-split.js — the
    // orchestrator keeps only pointer capture, the rAF hop and the style write.
    assert.doesNotMatch(
        appSource,
        /function\s+(?:ratioFromPointer|clampDockRatio)\b/,
        'src/app.js must not re-inline dock-split math owned by dock-split.js'
    );
    assert.doesNotMatch(
        appSource,
        /Math\.max\(\s*minEditorHeight/,
        'src/app.js must not re-inline the dock-split editor-height clamp'
    );
    assert.match(dockSplitSource, /function ratioFromPointer/);
    assert.match(dockSplitSource, /function clampDockRatio/);
});

test('save and trash preview guards protect note data', () => {
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
    const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
    const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');

    assert.match(appSource, /if \(!result\?\.success\)/);
    assert.match(appSource, /function restoreEditorAfterTrashPreview/);
    assert.match(appSource, /function saveNow/);
    assert.match(appSource, /resolveKeyboardIntent/);
    assert.match(appSource, /case 'saveNow'/);
    assert.match(appSource, /restoreEditorAfterTrashPreview\(\)/);
    assert.match(appSource, /note\.title \|\| ''/);
    assert.match(appSource, /Could not save your latest changes\. Close cancelled\./);
    // Title blur must report a failed flush with the shared warning, exactly
    // like the leave-note paths (never a silent loss).
    assert.match(
        appSource,
        /on\(dom\.noteTitleInput, 'blur', async \(\) => \{[\s\S]*?if \(!\(await flushPendingSave\(\)\)\) \{[\s\S]*?notifyFlushFailure\(\);/
    );
    assert.match(appSource, /if \(!filePath\)/);
    assert.match(appSource, /Could not save the pasted image\./);
    assert.match(appSource, /function openNoteFile/);
    assert.match(appSource, /Could not open that note file\./);
    assert.match(appSource, /Could not load corrupted notes\./);
    assert.match(appSource, /Could not open the notes folder\./);
    assert.match(appSource, /Could not clean unused images\./);
    assert.match(appSource, /cancelClose/);
    assert.match(appSource, /Daily backup incomplete/);
    assert.match(appSource, /Daily backup failed/);
    assert.match(appSource, /loadBackupStatus/);
    assert.match(appSource, /Note recovery|loadCorruptedList/);
    assert.match(appSource, /Settings → Note recovery/);
    assert.match(preload, /ipcRenderer\.on\(IPC_CHANNELS\.PREPARE_FOR_CLOSE/);
    assert.match(preload, /CLOSE_CANCELLED|cancelClose/);
    assert.match(preload, /getBackupStatus/);
    assert.match(preload, /loadCorrupted/);
    assert.match(preload, /restoreCorrupted/);
    assert.match(html, /id="backup-status"/);
    assert.match(html, /id="corrupted-list"/);
    assert.match(html, /styles\/fonts\.css/);
    assert.doesNotMatch(html, /fonts\.googleapis\.com/);
    assert.doesNotMatch(html, /fonts\.gstatic\.com/);
    assert.match(html, /paste from Excel/i);
    assert.doesNotMatch(html, /\|\|\| \+ Enter/);
    assert.doesNotMatch(html, /\*\*bold\*\*/);
    // Help must teach exactly the MARKDOWN_SHORTCUTS Space table. Quote (`>`)
    // and code fences (```) do not go through that table, so they must not
    // be advertised as "line start + Space" shortcuts.
    assert.doesNotMatch(html, /<kbd>&gt;<\/kbd>\s*<span>Quote block/);
    assert.doesNotMatch(html, /<kbd>```<\/kbd>\s*<span>Code block/);
});

test('editor structural behavior stays owned by Tiptap', () => {
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
    const editorSource = fs.readFileSync(path.join(root, 'src/tiptap-editor.js'), 'utf8');
    const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');

    assert.doesNotMatch(
        appSource,
        /function\s+(?:checkMarkdownTriggers|handleEnterKey|handleBackspaceKey|handleDeleteKey|handleTabKey)\b/,
        'src/app.js must not reintroduce legacy DOM structural editor handlers'
    );
    assert.doesNotMatch(
        appSource,
        /on\(dom\.editor,\s*['"](?:keydown|beforeinput|input)['"]/,
        'src/app.js must not intercept structural editor input events directly'
    );

    assert.match(editorSource, /new Editor\(/, 'Tiptap editor source should construct a Tiptap Editor');
    assert.match(editorSource, /\bStarterKit\.configure\(/, 'Tiptap StarterKit should own base editing behavior');
    assert.match(editorSource, /\bTaskList\b/, 'Tiptap TaskList extension should be present');
    assert.match(editorSource, /\bTaskItem\.configure\(/, 'Tiptap TaskItem extension should be present');
    assert.match(editorSource, /\bQuickNotesInputRules\b/, 'Quick Notes typing shortcuts should live in the Tiptap bundle');
    assert.match(editorSource, /markdown-shortcuts\.js/);

    assert.ok(
        html.indexOf('tiptap-editor.bundle.js') < html.indexOf('app.bundle.js'),
        'The Tiptap bundle must load before the renderer app bundle'
    );
});

test('refactored modules are wired into main and renderer entry points', () => {
    const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
    const appSource = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
    const editorSource = fs.readFileSync(path.join(root, 'src/tiptap-editor.js'), 'utf8');
    const imageServiceSource = fs.readFileSync(path.join(root, 'src/main/image-service.js'), 'utf8');
    const constantsSource = fs.readFileSync(path.join(root, 'src/constants.js'), 'utf8');
    const noteFormatSource = fs.readFileSync(path.join(root, 'src/main/note-format.js'), 'utf8');
    const tagsSource = fs.readFileSync(path.join(root, 'src/renderer/tags.js'), 'utf8');
    const tokensSource = fs.readFileSync(path.join(root, 'src/styles/tokens.css'), 'utf8');
    const chromeSource = fs.readFileSync(path.join(root, 'src/styles/chrome.css'), 'utf8');
    const utilsSource = fs.readFileSync(path.join(root, 'src/renderer/utils.js'), 'utf8');

    assert.match(mainSource, /window-bounds\.js/);
    assert.match(mainSource, /url-policy\.js/);
    assert.match(mainSource, /navigation-policy\.js/);
    assert.match(mainSource, /setWindowOpenHandler/);
    assert.match(mainSource, /will-navigate/);
    assert.match(mainSource, /dock-service\.js/);
    assert.match(mainSource, /safe-close\.js/);
    assert.match(mainSource, /GET_BACKUP_STATUS|getLatestStatus/);
    assert.match(mainSource, /maxImageBytes/);
    assert.match(mainSource, /showFatalStartupError|ensureDirectories/);
    assert.match(mainSource, /persistSettings/);
    // Settings apply/rollback lives in its own main-process module; the
    // orchestrator keeps only queue ownership and the IPC wiring.
    assert.match(mainSource, /settings-apply\.js/);
    assert.match(mainSource, /createSettingsApplier/);
    assert.match(mainSource, /settingsApplier\.applySettings\(/);
    assert.match(mainSource, /enqueueSettingsUpdate/);
    // The user-facing rollback errors live exactly once, in the pipeline
    // module — the orchestrator must not re-inline them.
    const settingsApplySource = fs.readFileSync(path.join(root, 'src/main/settings-apply.js'), 'utf8');
    assert.match(settingsApplySource, /Could not save settings to disk/);
    assert.match(settingsApplySource, /Failed to apply dock side\/width while docked/);
    assert.doesNotMatch(mainSource, /Could not save settings to disk/);
    assert.doesNotMatch(mainSource, /Failed to apply dock side\/width while docked/);
    // The pipeline module must stay queue-free: queues are owned by main.js
    // and settings → dock is the only nesting direction (no deadlock).
    assert.doesNotMatch(settingsApplySource, /enqueueSettingsUpdate|createSerialQueue/);
    // The dockState bag holds runtime flags only; dock geometry/pin is
    // composed from the live settings at the IPC boundary, never stored.
    assert.doesNotMatch(
        mainSource,
        /dockState\.(?:dockSide|dockWidth|floatingAlwaysOnTop)\s*=/,
        'main.js must not copy settings onto the dockState bag'
    );
    assert.match(mainSource, /function composePublicDockState/);
    for (const field of ['dockSide', 'dockWidth', 'floatingAlwaysOnTop']) {
        assert.match(
            mainSource,
            new RegExp(`${field}:\\s*currentSettings\\.${field}`),
            `composePublicDockState must mirror ${field} from the live settings`
        );
    }
    assert.match(
        mainSource,
        /mainWindow\.on\('closed',\s*\(\)\s*=>\s*\{[\s\S]*?peekService\.dispose\(\)/,
        'window close must dispose the peek service so no peek timer outlives the window'
    );
    // The floating min sizes come from CONSTANTS — no fallback may disagree
    // with them (the historical bug was || 240 vs the real 200; the peek
    // modules keep AGREEING built-in fallbacks for their null-constants
    // contract, which is covered by peek-service tests).
    const dockServiceSource = fs.readFileSync(path.join(root, 'src/main/dock-service.js'), 'utf8');
    const dockLayoutSource = fs.readFileSync(path.join(root, 'src/main/dock-layout.js'), 'utf8');
    const windowBoundsSource = fs.readFileSync(path.join(root, 'src/main/window-bounds.js'), 'utf8');
    const peekLayoutSource = fs.readFileSync(path.join(root, 'src/main/peek-layout.js'), 'utf8');
    const peekServiceSource = fs.readFileSync(path.join(root, 'src/main/peek-service.js'), 'utf8');
    for (const source of [mainSource, dockServiceSource, dockLayoutSource, windowBoundsSource, peekLayoutSource, peekServiceSource]) {
        assert.doesNotMatch(
            source,
            /MIN_FLOATING_(?:WIDTH|HEIGHT)\s*\|\|\s*240/,
            'floating min sizes must come from CONSTANTS, not a disagreeing inline fallback'
        );
    }
    // dock-service must not write settings copies onto its runtime bag —
    // side/width/pin are composed from settings at the IPC boundary.
    assert.doesNotMatch(
        dockServiceSource,
        /dockState\.(?:dockSide|dockWidth|floatingAlwaysOnTop)\s*=/,
        'dock-service must not copy settings onto the dockState bag'
    );
    assert.match(appSource, /keyboard-shortcuts\.js/);
    assert.match(appSource, /save-controller\.js/);
    assert.match(appSource, /notes-list\.js/);
    assert.match(appSource, /trash-list\.js/);
    assert.match(appSource, /settings-helpers\.js/);
    assert.match(appSource, /createSettingsController/);
    assert.match(appSource, /tags\.js/);
    assert.match(appSource, /createTagsController/);
    // The bottom-bar tag mini-display follows note switches: the note-load
    // path must refresh the tags controller, not only selector/selection.
    assert.match(
        appSource,
        /function applyNoteToEditor\(note\) \{[\s\S]*?tagsController\.updateFilterIndicator\(\);/
    );
    assert.match(appSource, /createNotesListController/);
    assert.match(appSource, /createTrashListController/);
    assert.match(appSource, /markDirtyAndFlush/);
    assert.doesNotMatch(
        appSource,
        /function\s+(?:extractTags|toggleTagForCurrentNote|createNewTagFromInput|renderTagSelector)\b/,
        'tag feature logic should live in renderer/tags.js, not app.js'
    );
    assert.doesNotMatch(
        appSource,
        /dataset\.noteAction\s*=\s*['"]delete['"]/,
        'notes list row DOM should be built in notes-list.js, not app.js'
    );
    assert.doesNotMatch(
        appSource,
        /dataset\.trashAction\s*=\s*['"]restore['"]/,
        'trash list row DOM should be built in trash-list.js, not app.js'
    );
    // Corrupted recovery rows have ONE owner: renderer/corrupted-list.js —
    // the same trash-list pattern. Neither the orchestrator nor the settings
    // module may grow the row builder / delegated action back.
    assert.match(appSource, /corrupted-list\.js/);
    assert.match(appSource, /createCorruptedListController/);
    // Creation alone is not enough: the delegated restore click must be bound
    // like the other list controllers, or the Restore button renders dead.
    assert.match(
        appSource,
        /corruptedListController\.bindEvents\(/,
        'the corrupted list controller must be bound, not just created'
    );
    assert.doesNotMatch(
        appSource,
        /dataset\.corruptedAction\s*=/,
        'corrupted list row DOM should be built in corrupted-list.js, not app.js'
    );
    const settingsHelpersSource = fs.readFileSync(path.join(root, 'src/renderer/settings-helpers.js'), 'utf8');
    assert.doesNotMatch(
        settingsHelpersSource,
        /dataset\.corruptedAction|corrupted-item/,
        'corrupted recovery rows belong to renderer/corrupted-list.js, not settings-helpers.js'
    );
    assert.doesNotMatch(
        appSource,
        /function\s+(?:bindAppearanceSettingsEvents|bindDockAndMaintenanceEvents|nudgeDefaultFontSize|applyTransparency)\b/,
        'settings panel bindings should live in settings-helpers.js, not app.js'
    );
    assert.doesNotMatch(
        appSource,
        /Cleaned up \$\{result\.deleted\}/,
        'image cleanup messaging should live in settings-helpers.js'
    );
    // Empty-note HTML + title rules have ONE owner: renderer/note-text.js
    // (also imported by the Tiptap adapter). The orchestrator must never
    // grow a second placeholder list, an innerHTML char-count probe, or an
    // inline danger colour again.
    assert.match(appSource, /renderer\/note-text\.js/);
    assert.match(appSource, /stripHtmlToText/);
    assert.match(appSource, /titleCounterState\(/);
    assert.match(editorSource, /renderer\/note-text\.js/);
    assert.doesNotMatch(
        appSource,
        /<div><br\/><\/div>/,
        'the empty-HTML placeholder list should live in renderer/note-text.js, not app.js'
    );
    assert.doesNotMatch(
        appSource,
        /tempDiv/,
        'the metadata char count should reuse stripHtmlToText, not a tempDiv innerHTML probe'
    );
    assert.doesNotMatch(
        appSource,
        /ff5555/i,
        'danger styling must come from CSS classes (var(--danger)), never an inline hex colour'
    );
    assert.match(appSource, /CONSTANTS\.TIMING/);
    assert.match(editorSource, /spreadsheet-paste\.js/);
    // Input rules must be BUILT from MARKDOWN_SHORTCUTS — never a second,
    // hardcoded copy of the regex table in the adapter.
    assert.match(editorSource, /MARKDOWN_SHORTCUTS\.map/);
    assert.doesNotMatch(
        editorSource,
        /find:\s*\/\^/,
        'input rules must come from MARKDOWN_SHORTCUTS, not hardcoded regex literals'
    );
    assert.match(editorSource, /markdown-shortcuts\.js/);
    // Anchored popups share ONE placer (renderer/popup-position.js) and ONE
    // stacking scale (tokens.css --z-popup / --z-tooltip). The table menu
    // must not grow a local clamp and popups must never carry an inline
    // z-index again.
    assert.match(
        appSource,
        /anchorBottom:\s*y,/,
        'the table menu should pass its click point as a 0x0 anchor to computeAnchoredPopupPosition'
    );
    assert.doesNotMatch(
        appSource,
        /const\s+padding\s*=\s*8/,
        'the table menu must use the shared popup placer, not a local edge-padding clamp'
    );
    assert.doesNotMatch(
        appSource,
        /z-index:\s*99999/,
        'popup stacking comes from CSS tokens, never an inline z-index'
    );
    assert.doesNotMatch(
        tagsSource,
        /z-index:\s*99999/,
        'the tag selector stacking comes from --z-popup, never an inline z-index'
    );
    assert.match(tokensSource, /--z-popup:/);
    assert.match(tokensSource, /--z-tooltip:/);
    assert.match(
        chromeSource,
        /z-index:\s*var\(--z-tooltip\)/,
        'the tooltip must keep the topmost layer via --z-tooltip'
    );
    assert.doesNotMatch(
        chromeSource,
        /z-index:\s*9999;/,
        'colour palette and tag selector z-index must use var(--z-popup), not raw numbers'
    );

    // Tags live ON the note only: note.tags is the single source of truth,
    // both tag dropdowns use delegated clicks, and the max-tags rule comes
    // from the runtime constant — never a parallel map, per-chip listeners,
    // or a literal 3.
    assert.doesNotMatch(
        tagsSource,
        /addEventListener\(/,
        'tag dropdowns must use delegated clicks via the injected on() helper, never per-chip addEventListener'
    );
    assert.match(tagsSource, /data-tag-action/);
    assert.doesNotMatch(
        tagsSource,
        /noteTags|seedNoteTagsMap/,
        'tags must live on the note object — no parallel noteTags map in tags.js'
    );
    assert.doesNotMatch(
        appSource,
        /state\.noteTags|hydrateFromNotes/,
        'app.js must not keep a parallel noteTags map'
    );
    assert.doesNotMatch(
        utilsSource,
        /slice\(0,\s*3\)/,
        'the max-tags rule must come from CONSTANTS.MAX_TAGS_PER_NOTE at the tags boundary, not a literal 3 in utils'
    );
    assert.doesNotMatch(
        noteFormatSource,
        /slice\(0,\s*3\)/,
        'note-format must cap tags with CONSTANTS.MAX_TAGS_PER_NOTE'
    );
    assert.match(appSource, /CONSTANTS\.MAX_TAGS_PER_NOTE/);
    assert.match(imageServiceSource, /image-path-policy\.js/);
    assert.match(constantsSource, /SAVE_DEBOUNCE_MS/);
    assert.match(constantsSource, /TRASH_RETENTION_DAYS/);
    assert.match(noteFormatSource, /function extractNoteMeta/);
    assert.match(noteFormatSource, /function extractNoteContentDiv/);
    assert.doesNotMatch(mainSource, /function runDockAttempt/);
    assert.doesNotMatch(mainSource, /function executePowerShellFile/);
});

test('preload bridge can load shared local modules', () => {
    const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
    const preloadSource = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');

    assert.match(
        preloadSource,
        /require\(['"]\.\/src\/ipc-channels\.js['"]\)/,
        'preload should use the shared IPC channel contract'
    );
    assert.match(
        mainSource,
        /contextIsolation:\s*true/,
        'renderer isolation must stay enabled'
    );
    assert.match(
        mainSource,
        /nodeIntegration:\s*false/,
        'renderer Node integration must stay disabled'
    );
    assert.match(
        mainSource,
        /sandbox:\s*false/,
        'preload imports local shared modules, so BrowserWindow sandbox must be disabled'
    );
});

test('the quit-time AppBar release rides the serialized dock queue', () => {
    const mainSource = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

    // Every AppBar release goes through the one dock queue: a before-quit
    // release running beside an in-flight dock/undock could register and
    // unregister concurrently against the same window handle.
    assert.match(
        mainSource,
        /app\.on\('before-quit',\s*\(\)\s*=>\s*\{[\s\S]*?void enqueueDockOperation\(\(\)\s*=>\s*dockService\.forceReleaseWindowsAppBar\(\)\)/
    );
    assert.doesNotMatch(
        mainSource,
        /void dockService\.forceReleaseWindowsAppBar\(\)/,
        'main.js must never release the AppBar outside the dock queue'
    );
});

test('chrome parity: tokens own accent, danger, scrollbar and stacking', () => {
    const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
    const tokensSource = read('src/styles/tokens.css');
    const shellSource = read('src/styles/shell.css');
    const chromeSource = read('src/styles/chrome.css');
    const editorSource = read('src/styles/editor.css');
    const layoutSource = read('src/styles/layout.css');
    const responsiveSource = read('src/styles/responsive.css');
    const indexSource = read('src/index.html');
    const appSource = read('src/app.js');

    // The accent family lives in tokens.css — no leftover indigo or old blue.
    for (const css of [shellSource, chromeSource, editorSource, layoutSource, responsiveSource]) {
        assert.doesNotMatch(
            css,
            /99,\s*102,\s*241|59,\s*130,\s*246/,
            'accent tints must derive from --accent tokens, not indigo/old blue'
        );
        assert.doesNotMatch(
            css,
            /#ff6b6b|#ff5555|#ff8a8a|255,\s*107,\s*107|239,\s*68,\s*68/,
            'danger tints must derive from --danger / --danger-rgb, never a raw red'
        );
    }

    // One danger: the raw hex exists only in tokens.css.
    assert.match(tokensSource, /--danger-rgb:/);
    assert.doesNotMatch(chromeSource, /#ef4444/, 'raw danger hex lives only in tokens.css');
    assert.doesNotMatch(editorSource, /#ef4444/, 'raw danger hex lives only in tokens.css');

    // One scrollbar recipe: thumb colours exist once (tokens) and the
    // copied per-surface stacks are gone; the utility owns the recipe.
    assert.match(tokensSource, /--scroll-track:[\s\S]*--scroll-thumb-hover:/);
    assert.match(shellSource, /\.scroll-thin::-webkit-scrollbar/);
    assert.match(shellSource, /scrollbar-width:\s*thin/);
    assert.doesNotMatch(
        responsiveSource,
        /\.bottom-bar::-webkit-scrollbar\s*\{[^}]*height:\s*6px/,
        'tiny-window override must not copy the thin-scrollbar recipe'
    );
    for (const css of [chromeSource, editorSource, layoutSource, responsiveSource]) {
        assert.doesNotMatch(
            css,
            /rgba\(255,\s*255,\s*255,\s*0\.25\)/,
            'scrollbar thumbs read --scroll-thumb via .scroll-thin, not copied rgba'
        );
    }

    // One stacking scale: the toast and the tag-filter popup use tokens,
    // never raw z-index values.
    assert.match(tokensSource, /--z-toast:/);
    assert.doesNotMatch(chromeSource, /z-index:\s*10001/);
    assert.doesNotMatch(layoutSource, /z-index:\s*100;/);

    // The save-dot hint and the bottom-bar buttons ride the shared tooltip;
    // disabled nav is CSS, not inline styles.
    assert.match(appSource, /dataset\.tooltip = tooltipText/);
    assert.doesNotMatch(appSource, /saveDot\.title|prevNoteBtn\.title|nextNoteBtn\.title/);
    assert.doesNotMatch(appSource, /prevNoteBtn\.style\.(opacity|pointerEvents)/);
    assert.doesNotMatch(read('src/renderer/tags.js'), /tagSelectorBtn\.title/);
    assert.match(indexSource, /id="save-indicator"[^>]*data-tooltip=/);
    assert.match(chromeSource, /\.bottom-bar-btn:disabled/);

    // Control chrome uses the shared tooltip, not a second native title.
    for (const id of ['help-btn', 'tag-filter-btn', 'trash-btn', 'new-note-btn']) {
        assert.match(
            indexSource,
            new RegExp(`id="${id}"[^>]*data-tooltip=`),
            `#${id} must opt into the shared tooltip`
        );
        assert.doesNotMatch(
            indexSource,
            new RegExp(`id="${id}"[^>]*\\stitle="`),
            `#${id} must not use the native title tooltip`
        );
    }
    assert.doesNotMatch(indexSource, /class="color-btn"[^>]*\stitle="/);
    assert.doesNotMatch(
        read('src/renderer/notes-list.js'),
        /deleteButton\.title|pinButton\.title|openButton\.title/
    );
    assert.doesNotMatch(
        read('src/renderer/trash-list.js'),
        /restoreButton\.title|deleteButton\.title/
    );

    // Exported-note HTML must use the charcoal accent, not leftover indigo.
    const noteFormatSource = read('src/main/note-format.js');
    assert.doesNotMatch(noteFormatSource, /#6366f1/);
    assert.match(noteFormatSource, /a \{ color: #6b9bcf; \}/);

    // DOM nodeType constants must match the real Node interface.
    const excelSource = read('src/editor/excel-table-html.js');
    assert.match(excelSource, /const ELEMENT_NODE = 1/);
    assert.match(excelSource, /const TEXT_NODE = 3/);

    // HTML chrome details: the pre-JS font-size display matches
    // DEFAULT_SETTINGS.fontSize, and the duplicated .help-panel.visible
    // block is gone.
    assert.match(indexSource, /id="font-size-display"[^>]*>14</);
    assert.equal(
        (chromeSource.match(/\.help-panel\.visible \{/g) || []).length,
        1,
        '.help-panel.visible must exist exactly once'
    );
});
