/**
 * Launches the real Quick Notes Electron app and wraps it in an AppSession.
 *
 * Test isolation model:
 * - Every session points the app at its own data folder via the
 *   QUICK_NOTES_USER_DATA environment variable (honoured in main.js), so tests
 *   never read or write the real user data in %APPDATA%.
 * - The unique folder also isolates Electron's single-instance lock, so the
 *   suite runs even while the real Quick Notes app is open on the desktop.
 * - The session records renderer console errors, uncaught renderer exceptions
 *   and suspicious main-process stderr output; the fixture fails the test when
 *   the app logged anything unexpected.
 */
const { _electron, expect } = require('@playwright/test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DATA_ROOT = path.join(os.tmpdir(), 'quick-notes-e2e');

let uniqueDirCounter = 0;

/**
 * Renderer console messages that are known to be harmless in this app.
 * Anything NOT matching here fails the test — new entries need a reason.
 */
const BENIGN_CONSOLE_ERROR_PATTERNS = [
    // Chromium requests a favicon for file:// pages; the app intentionally ships none.
    /favicon/i,
];

/** Main-process stderr lines worth treating as failures. */
const MAIN_PROCESS_ERROR_PATTERN = /failed|uncaught|unhandled|exception/i;

class AppSession {
    constructor({ electronApp, page, dataDir }) {
        this.electronApp = electronApp;
        this.page = page;
        this.dataDir = dataDir;

        // Mirrors main.js layout: <userData>/notes, <userData>/notes/Trash.
        this.notesDir = path.join(dataDir, 'notes');
        this.trashDir = path.join(this.notesDir, 'Trash');
        this.settingsFile = path.join(dataDir, 'settings.json');

        this.consoleErrors = [];
        this.pageErrors = [];
        this.mainProcessErrors = [];
        // Ring buffer of main-process stdout lines ([dock] logs, etc.) so a
        // failing test can show what the app logged up to that point.
        this.recentMainProcessLogs = [];
        this.#attachDiagnostics();
    }

    /** Collects every error signal the app can produce while running. */
    #attachDiagnostics() {
        this.page.on('console', (message) => {
            if (message.type() === 'error') {
                this.consoleErrors.push(message.text());
            }
        });
        this.page.on('pageerror', (error) => {
            this.pageErrors.push(error instanceof Error ? error.stack : String(error));
        });

        const proc = this.electronApp && this.electronApp.process();
        if (proc && proc.stderr) {
            proc.stderr.setEncoding('utf8');
            proc.stderr.on('data', (chunk) => {
                const line = String(chunk).trim();
                if (line && MAIN_PROCESS_ERROR_PATTERN.test(line)) {
                    this.mainProcessErrors.push(line);
                }
            });
        }
        if (proc && proc.stdout) {
            proc.stdout.setEncoding('utf8');
            proc.stdout.on('data', (chunk) => {
                for (const line of String(chunk).split('\n')) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    this.recentMainProcessLogs.push(trimmed);
                    if (this.recentMainProcessLogs.length > 300) {
                        this.recentMainProcessLogs.shift();
                    }
                }
            });
        }
    }

    /** Main-process log lines captured so far (for failure diagnostics). */
    getRecentMainProcessLogs() {
        return [...this.recentMainProcessLogs];
    }

    /** Throws when the app produced any unexpected error during the test. */
    assertNoErrors() {
        const problems = [
            ...this.consoleErrors
                .filter((text) => !BENIGN_CONSOLE_ERROR_PATTERNS.some((pattern) => pattern.test(text)))
                .map((text) => `renderer console error: ${text}`),
            ...this.pageErrors.map((stack) => `uncaught renderer exception: ${stack}`),
            ...this.mainProcessErrors.map((line) => `main process error: ${line}`),
        ];
        if (problems.length > 0) {
            throw new Error(
                `The app logged ${problems.length} unexpected error(s) during the test:\n` +
                problems.map((line) => `  - ${line}`).join('\n')
            );
        }
    }

    /** Gracefully quits the app (tolerates an app that already exited). */
    async close() {
        const app = this.electronApp;
        if (!app) return;
        this.electronApp = null;
        this.page = null;

        // app.process() throws when the Playwright app object is already
        // disposed (e.g. the test itself waited for the app to exit). The app
        // is gone in that case — nothing left to close.
        let proc;
        try {
            proc = app.process();
        } catch {
            return;
        }
        if (proc.exitCode !== null || proc.signalCode !== null) return;
        try {
            await app.close();
        } catch {
            // The process may exit between our check and close(); nothing to do.
        }
    }

    /**
     * Quits the app and launches it again against the SAME data folder.
     * Used to prove that notes and settings survive an app restart.
     */
    async restart() {
        await this.close();
        const relaunched = await launchQuickNotes({ dataDir: this.dataDir });
        this.electronApp = relaunched.electronApp;
        this.page = relaunched.page;
        this.#attachDiagnostics();
        return this;
    }

    /** Waits until the Electron process has fully exited. */
    async waitForAppExit(timeoutMs = 20_000) {
        const proc = this.electronApp.process();
        if (proc.exitCode !== null || proc.signalCode !== null) return;
        await new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(new Error(`App did not exit within ${timeoutMs}ms`)),
                timeoutMs
            );
            proc.once('exit', () => {
                clearTimeout(timer);
                resolve();
            });
        });
    }

    /** Polls a main-process BrowserWindow flag until it reaches `expected`. */
    async expectWindowFlag(evaluateFn, expected, description, timeout = 10_000) {
        await expect
            .poll(() => this.electronApp.evaluate(evaluateFn), { timeout, message: description })
            .toBe(expected);
    }

    /**
     * Reads the window bounds, the primary work area and the resizable /
     * always-on-top flags in one main-process round-trip. All values are DIP,
     * so `bounds` and `workArea` are directly comparable.
     */
    async getWindowGeometry() {
        return this.electronApp.evaluate(({ BrowserWindow, screen }) => {
            const win = BrowserWindow.getAllWindows()[0];
            return {
                bounds: win.getBounds(),
                workArea: screen.getPrimaryDisplay().workArea,
                isResizable: win.isResizable(),
                isAlwaysOnTop: win.isAlwaysOnTop(),
            };
        });
    }

    // ----------------------------------------
    // UI shortcuts (shared across spec files)
    // ----------------------------------------

    noteRow(title) {
        return this.page.locator('.note-item', { hasText: title });
    }

    async openNotesPanel() {
        await this.page.locator('#notes-view-btn').click();
        await expect(this.page.locator('#notes-panel')).toHaveClass(/visible/);
    }

    async closeNotesPanel() {
        await this.page.locator('#notes-view-btn').click();
        await expect(this.page.locator('#notes-panel')).not.toHaveClass(/visible/);
    }

    async openTrashPanel() {
        await this.page.locator('#trash-btn').click();
        await expect(this.page.locator('#trash-panel')).toHaveClass(/visible/);
    }

    /**
     * Starts a new note through the bottom-bar "+" button and waits until the
     * create flow fully finished: the new note file reached disk. (New notes
     * start titled "Untitled"; the disk write happens last in the app's async
     * create sequence, so waiting for it removes all races with the next
     * user input.) Does NOT type anything and does NOT force a save.
     */
    async startNewNote() {
        const filesBefore = this.listNoteFiles().length;
        await this.page.locator('#new-note-bottom-btn').click();
        await expect
            .poll(() => this.listNoteFiles().length > filesBefore, {
                timeout: 15_000,
                message: 'new note file saved to disk',
            })
            .toBe(true);
    }

    /**
     * Creates a fully saved note in one step: new note, title, body, Ctrl+S.
     */
    async createNote(title, content = '') {
        await this.startNewNote();
        await this.typeNote(title, content);
        await this.saveNow();
    }

    /** Fills title and (optionally) body of the current note. */
    async typeNote(title, content = '') {
        await this.page.locator('#note-title-input').fill(title);
        if (content) {
            await this.page.locator('#editor [contenteditable="true"]').click();
            await this.page.keyboard.type(content);
        }
    }

    /**
     * Clicks the settings toggle the way a user does: the direct titlebar
     * button when it is reachable, otherwise the ⋮ overflow menu. At the
     * default floating width the titlebar collapses the settings button
     * (see titlebar-overflow.js), so the direct click is not always
     * available — and the collapsed state can change while the app
     * re-measures the bar, so this never trusts a pre-check: it tries the
     * direct click briefly and falls back to the menu. Does not assert
     * panel state — specs do that themselves.
     */
    async toggleSettingsPanel() {
        const direct = this.page.locator('#settings-btn');
        try {
            await direct.click({ timeout: 2_000 });
            return;
        } catch {
            // Direct button collapsed (or mid re-measure): take the ⋮ menu,
            // the same path a user takes (see dock-resize/peek specs).
        }
        await this.page.locator('#titlebar-overflow-btn').click();
        await this.page
            .locator('#titlebar-overflow-popup [data-forward-target="#settings-btn"]')
            .click();
    }

    /** Ctrl+S and waits until the save indicator turns green ("saved"). */
    async saveNow() {
        await this.page.keyboard.press('Control+s');
        // \b avoids matching "unsaved".
        await expect(this.page.locator('#save-dot')).toHaveClass(/\bsaved\b/, { timeout: 15_000 });
    }

    // ----------------------------------------
    // On-disk data helpers (isolation guarantees)
    // ----------------------------------------

    #listHtmlFiles(dir) {
        try {
            return fs.readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.html'));
        } catch {
            return [];
        }
    }

    listNoteFiles() {
        return this.#listHtmlFiles(this.notesDir);
    }

    listTrashFiles() {
        return this.#listHtmlFiles(this.trashDir);
    }

    /** Concatenated HTML of every note file currently on disk. */
    readAllNoteText() {
        return this.listNoteFiles()
            .map((name) => fs.readFileSync(path.join(this.notesDir, name), 'utf8'))
            .join('\n');
    }

    /** Parsed settings.json, or null when the file is missing/corrupt. */
    settingsOnDisk() {
        try {
            return JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'));
        } catch {
            return null;
        }
    }
}

/**
 * Launches the app with a fresh (or supplied) isolated data folder.
 * @returns {Promise<AppSession>}
 */
async function launchQuickNotes({ dataDir } = {}) {
    uniqueDirCounter += 1;
    const resolvedDataDir = dataDir || path.join(DATA_ROOT, `${process.pid}-${Date.now()}-${uniqueDirCounter}`);
    fs.mkdirSync(resolvedDataDir, { recursive: true });

    // Never inherit dangerous ambient variables into the app process.
    // - ELECTRON_RUN_AS_NODE=1 (exported by some IDE host processes) turns
    //   electron.exe into plain Node.js, which crashes on Playwright's
    //   --remote-debugging switches ("bad option: --remote-debugging-port=0").
    // - NODE_OPTIONS could inject unwanted Node flags the same way.
    const childEnv = { ...process.env };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    delete childEnv.NODE_OPTIONS;
    childEnv.QUICK_NOTES_USER_DATA = resolvedDataDir;

    const electronApp = await _electron.launch({
        args: ['.'],
        cwd: PROJECT_ROOT,
        env: childEnv,
    });
    const page = await electronApp.firstWindow();
    await page.waitForLoadState('domcontentloaded');
    return new AppSession({ electronApp, page, dataDir: resolvedDataDir });
}

module.exports = { launchQuickNotes, AppSession, DATA_ROOT };

