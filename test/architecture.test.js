const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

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
    assert.match(mainSource, /Could not save settings to disk/);
    assert.match(appSource, /keyboard-shortcuts\.js/);
    assert.match(appSource, /save-controller\.js/);
    assert.match(appSource, /notes-list\.js/);
    assert.match(appSource, /trash-list\.js/);
    assert.match(appSource, /settings-helpers\.js/);
    assert.match(appSource, /createSettingsController/);
    assert.match(appSource, /tags\.js/);
    assert.match(appSource, /createTagsController/);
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
    assert.match(appSource, /CONSTANTS\.TIMING/);
    assert.match(editorSource, /spreadsheet-paste\.js/);
    assert.match(editorSource, /markdown-shortcuts\.js/);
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
