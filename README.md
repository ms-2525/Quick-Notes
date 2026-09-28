# Quick Notes

Quick Notes is a local Windows/Electron note-taking app. It runs as a transparent floating window, can dock to the left or right edge of the screen, and stores notes as individual HTML files on the computer.

**Version:** 4.0.0  
**Docs refreshed:** 2026-09-13 from the current source tree.

If behavior and documentation ever conflict, treat **source code and tests** as the authority.

## What the App Does

- Creates and edits multiple local notes.
- Stores each active note as a standalone `.html` file.
- Provides a floating window and a docked sidebar mode.
- Lets the docked app reserve screen-edge space through the Windows AppBar API.
- If the monitor the floating window was on is disconnected, Quick Notes moves itself back on screen (position only — your chosen window size is never changed).
- A pinned floating window stays above the taskbar and Start-menu pop-ups: if you click the taskbar while the note is pinned (including in peek mode), the note automatically re-claims its topmost seat instead of staying hidden behind the taskbar.
- The status bar (character count, created/updated dates) scrolls sideways when it is wider than the window — no scrollbar is shown. Scroll with the mouse wheel, Shift+wheel, or a trackpad swipe.
- Hovering any title-bar button, Focus Mode title-row button, or an item inside a ⋮ menu for about 0.8 seconds shows a tooltip with the action's name; when the action has a keyboard shortcut, the tooltip also shows it as key chips. ⋮ menu items show the same tooltip as the real button they trigger.
- Supports pinned notes, note search, tag filtering (up to 3 tags per note), Trash, restore, permanent delete, Empty Trash, automatic pruning of Trash items 35 days after they are deleted, and recovery of corrupted note files (Settings → Note recovery).
- Supports focus mode, peek mode (the floating window collapses when it loses focus — to its title bar by default, or to a small square showing the **real app icon** via Settings → Peek Mode → Collapsed Style; collapse and expand animate with a short, smooth glide — the icon pops in with a springy fade, and on expand the icon rides the glide while the note fades back in at the settle), typewriter scrolling, font size, font color, and window transparency settings.
- Saves pasted images under the notes data folder and inserts `file://` image links.
- Opens note links in the system browser after main-process URL validation (`http` / `https` only).
- Opens stored note HTML files from the notes list.
- Creates one dated backup of active notes per day, in the background shortly after launch (retries if a previous attempt was incomplete) and keeps the last 10 backup days.
- Can ask Windows/Electron to hide the docked window from supported screen-capture pipelines.

There is no cloud sync, account system, shared database, or background server.

## Important Runtime Facts

- Single-user, local use only.
- Active data lives under Electron’s `app.getPath('userData')`, **not** the project folder or installer folder.
- Settings shows the notes data folder path and can open it in Explorer.
- The renderer talks to Electron only through the preload bridge: `window.electronAPI`.
- UI font is **IBM Plex Sans**, self-hosted under `src/fonts` (works fully offline).
- The Windows installer is **unsigned**, so SmartScreen or antivirus may warn users.

## Editor

The editor is powered by **Tiptap** and **ProseMirror**.

Structural editing (typing, selection, Backspace/Delete/Enter, undo/redo, paragraphs, headings, lists, task lists, tables) is owned by Tiptap/ProseMirror—not custom DOM handlers in the main renderer.

App-specific work around the editor:

- Initialize the Tiptap editor bundle.
- Load selected note HTML into Tiptap and read `editor.getHTML()` for saving.
- Debounced saves after updates (1.5 seconds).
- Toolbar: bold, italic, underline, font color, image, date/time, insert table.
- Find in note: a search bar under the note title (bottom-bar magnifier button or Ctrl+Shift+F) with highlight, next/previous and a result count.
- Link open, image double-click open, image paste persistence, typewriter scroll (keeps the caret in the upper-middle of the editor, even when typing at the end of a note).
- Table context menu (native Electron menu suppressed while the custom menu is open).
- Excel/Sheets paste as editable tables.

Supported features:

- Paragraphs, headings (1–4), bullet/ordered lists, nested task lists.
- Ticking or unticking a task checkbox saves like any edit but never scrolls the view — no jump to the caret at the end of long notes.
- Bold, italic, underline, text style, color.
- Links with autolink and paste support.
- Editable tables (toolbar insert or paste from spreadsheet). Columns are resizable; long text wraps; the table scrolls horizontally without widening the app. Excel-only styling (formulas, fills, borders, column widths) is not imported.
- Table text selection via drag or Shift-click; triple-click selects the cell’s text (not the whole note).
- Images (paste max 10 MB), horizontal rules, typography replacements, placeholder text.
- Quote blocks and code blocks with charcoal-themed styling; blockquotes show a sidebar rule, code sits on an inset dark panel.
- Dividers (`---` + Space) always leave a typeable line directly below the rule — the caret lands there ready to type, also in typewriter mode. The rule appears exactly when you press Space (never mid-typing) and adds no stray characters to the next line.
- Deleting a divider takes one press: **Backspace** at the start of the line below it, or **Delete** at the end of the line above it. You can also click the rule (it highlights blue) and press Delete, or select it with the arrow keys. `---` typed mid-sentence or inside a list stays plain text — only a line that starts with exactly `---` becomes a rule.
- Collapsible headings (UI-only; collapse state is **not** saved into note HTML and resets when you switch notes, so folds never hide content of another note).
- Find in note (magnifier button in the bottom bar or `Ctrl+Shift+F`): substring matching — searching "sea" finds "sea", "asea" and "aseaaas" — with yellow highlights, next/previous navigation that wraps around, and a "3 of 17" result count. Matches are case-insensitive highlights only; they are never saved into the note, and the search resets when you switch notes.

Block-start shortcuts (type at the start of a line, then Space):

| Input | Result |
|-------|--------|
| `- ` or `* ` | Bullet list |
| `1. ` (or other `N. `) | Ordered list with that start number |
| `[] `, `[ ] `, `[x] `, `[X] ` | Task item |
| `--- ` | Horizontal rule |
| `# ` … `#### ` | Headings |

These run inside the Tiptap bundle via commands, not direct DOM mutation from `app.js`.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+N` | Create a note |
| `Ctrl+S` | Save now (flush pending debounce) |
| `Ctrl+D` | Toggle dock / sidebar mode |
| `Ctrl+F` | Focus search and show the notes list when needed |
| `Ctrl+Shift+F` | Find in note — `Enter` next match, `Shift+Enter` previous match, `Esc` close |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | Bold / italic / underline |
| `Ctrl+;` | Insert current date and time |
| `Ctrl+Shift+R` | Reset floating window size; press again within 10 seconds to cycle screen positions (a pause restarts the cycle) |
| `Ctrl+Shift+T` | Toggle always-on-top (**floating mode only**) |
| `F11` | Toggle focus mode |
| `Esc` | Close the topmost UI layer (table context menu → focus-mode quick menu → find-in-note bar → focus mode → trash preview → dock split drag → help → settings → trash panel → color popup → tag selector → ⋮ overflow menu) |

The in-app shortcuts reference (the small **ⓘ** info button) lives inside the **Settings panel header** — it moved off the titlebar because shortcuts are reference material.

## Storage

Data under Electron’s user data directory:

| Path | Contents |
|------|----------|
| `<userData>/notes/` | Active note HTML files |
| `<userData>/notes/Trash/` | Soft-deleted notes |
| `<userData>/notes/Corrupted/` | Notes moved aside when load finds they are not note files (no HTML structure). Files that cannot be read at all (locked, permissions) stay in place and are retried next launch. Recovery: Settings → Note recovery |
| `<userData>/notes/images/` | Pasted image files |
| `<userData>/notes/.backup/YYYY-MM-DD/` | Daily backup of active notes (complete only when the app could read the notes folder and copy every active note) |
| `<userData>/settings.json` | App settings |

Each note is a full HTML document. Metadata (id, title, timestamps, pinned, tags) lives in escaped `note-*` meta tags. Body content is inside `<div class="note-content">…</div>`.

There is **no** JSON database for active notes.

## Storage Reliability

- Renderer saves are debounced (1500 ms) and serialized on one pending-save path (body, title blur, tags, Ctrl+S, delete, close).
- Edits during an in-flight write stay dirty until the newer content is written; the UI does not show “saved” early.
- After a failed save, the pending changes stay attached to that note: switching, creating, Ctrl+S or closing retries the note that actually has unsaved edits — nothing is silently discarded or saved against the wrong note. Deleting after a failed save is refused with a warning instead of dropping the edits.
- `flushPendingSave()` runs before create/switch/delete and safe app close.
- Main-process note mutations go through a serial queue.
- Saves write a temp file, then rename; old files are removed only after a successful new write (including title/filename changes).
- Delete moves to Trash; items are kept for **35 days from deletion**, then pruned on load. Deletions that could not be completed are reported and retried on the next launch.
- Close: main sends `prepare-for-close` → renderer flushes saves → `close-ready` → AppBar release if needed → window closes.
- If close hangs (no answer within ~8s, or you close again while waiting), the app force-exits after a best-effort AppBar release so you are not stuck always-on-top.
- Settings and backups also use temp-then-rename patterns.
- Failures are surfaced on screen for: loading notes (unreadable or corrupted files are named in the message), Trash move/restore/permanent-delete/empty, saving a pasted image, cleaning up images, opening a link, changing settings, saving the note after a style change, and the daily backup.
- **Clean Up images** (Settings) counts only the files it actually removed, and it runs after pending edits are flushed so a just-pasted image is already referenced on disk. If any note file cannot be read at that moment, it deletes nothing and reports the error.
- A few background fallbacks stay deliberately quiet (terminal log only): if settings or dock state cannot be loaded at startup, the app falls back to safe defaults; a failed minimize/maximize request leaves the window as it was. A failed background autosave keeps the save indicator on “unsaved” and is retried on your next edit, Ctrl+S, or close.

This suits normal single-user use. It does **not** guarantee recovery from hard power loss, OS crash, disk failure, antivirus interference, or manual file deletion.

## Titlebar Overflow (⋮)

The titlebar buttons never shrink or clip — they keep their size, and when the window is too narrow for them all, the right-most buttons collapse into a **⋮ menu** at the right end of the titlebar (just left of the window controls):

- The ⋮ button appears only while at least one button is collapsed, and the menu opens only when you click it.
- Menu items forward to the real buttons — picking **Settings** opens the settings panel, **Peek Mode** toggles peek, **Resize Window** runs the reset-size cycle — exactly as if you had clicked the button itself.
- Making the window wider again restores the real buttons and retires the ⋮ automatically.
- Window controls (minimize / maximize / close) always stay visible and never collapse.
- The switch always happens in time: a button is either fully visible or fully in the menu — nothing is ever halfway clipped, and the window controls keep their reserved space all the way down to the smallest window size (200 px).
- At the default floating width (360 px) the three right-most buttons — **Reset Window Size, Settings, Peek Mode** — start collapsed. That is why Peek Mode is turned on via **⋮ → Peek Mode** at this size; the keyboard-first can still reach every control through the menu.
- Focus mode has its own quick menu (see below); docked mode hides its buttons as before — the ⋮ only manages the floating titlebar.

## Focus Mode and Peek Mode

**Focus mode** (`F11`, the titlebar button, or the ✕ in the title row) hides the titlebar, sidebar, and bottom bars for distraction-free writing; `Esc` or `F11` leaves it. The note title sits in its own row directly above the editor — no gap, the row's bottom border is the divider — flanked by a small **✕** (exit) and a **⋮ quick menu** that mirrors the hidden titlebar controls that still work there: Typewriter Mode, Peek Mode, Pin on Top, Dock to Edge, and Resize Window (toggle entries show a dot when on). Actions that cannot do anything in the current mode are hidden automatically — Settings and Show All Notes are normal-mode actions (their panels are hidden in Focus Mode), and while docked the AppBar owns the window geometry, so Resize Window and Pin on Top drop out too. The note title keeps the same left-aligned font it has in normal mode (including your Settings font size); a long title clips with an ellipsis so the row never breaks. The editor sits nearly edge-to-edge — just a 4px hair of space on every side — so virtually the whole window is writing space (the value lives in `--focus-mode-edge-gap` in `src/styles/tokens.css`).

**Peek mode** (titlebar chevrons toggle, remembered across restarts) keeps the window out of the way while you work elsewhere:

- About 200 ms after the window loses focus, it collapses to a 44 px title-bar strip.
- Hovering the strip expands the window again **without** giving it keyboard focus.
- Hover detection works even over the strip's drag region: the main process polls the real cursor position, so no mouse events are required.
- Clicking the window pins it open (focused) until focus is lost once more.
- The collapse/expand glide never fights you: dragging or resizing the window while it is gliding stops the animation — your move stays where you put it.
- The window never collapses while docked, maximized/minimized, or while the pointer is inside it.
- With focus mode active, the collapsed strip shows the **note title** as its bar (same left-aligned font as normal mode; horizontally scrollable when very long). That title is a **drag handle** — grab the strip to move the window. While focus mode and peek are both on, the title cannot be renamed from the strip; rename in normal mode (leave focus mode with `F11`/`Esc` first).
- With **Settings → Peek Mode → Collapsed Style → App icon**, the window collapses to a 44 px square showing the **real app icon** (the same image the taskbar uses). The icon is a drag handle — grab it to move the window — and hovering it expands the window; the note content fades back in once the expand glide settles.

Peek is suspended while docked (the AppBar owns the window geometry there) and its toggle is hidden in the titlebar during docked mode.

Picking a note from the notes list — or closing the notes view with its toggle — opens the editor scrolled to the **end of the note**, so long running notes resume where you left off instead of at the top.

## Docking and Screen-Capture Protection

Docking uses `src/scripts/appbar.ps1` and the Windows AppBar API. Dock operations are serialized so only one register/unregister/reposition runs at a time.

- Dock left or right; width clamped between 200–900 px (default 320).
- Docked: always-on-top, non-resizable; undock restores floating size, always-on-top preference, and resizability.
- Display metric changes reposition an existing AppBar (`setpos`); they do not double-register.

**Screen-capture protection** (`hideDockedFromScreenShare`, default on):

- Applies only when docked.
- Uses `BrowserWindow.setContentProtection(...)`.
- Best-effort only—test with your actual meeting/capture app before relying on it.

## Performance After Idle

The notes window is kept fully awake while it sits in the background (covered by other windows, unfocused, or idle):

- Renderer background throttling is disabled (`backgroundThrottling: false` in `main.js`), so timers and rendering never slow down while the window is unfocused.
- Chromium's native occlusion tracking is disabled (`disable-features=CalculateNativeWinOcclusion` + `disable-backgrounding-occluded-windows`), so a transparent window is never misjudged as invisible and paused.

Together these remove the "typing lags for the first few seconds after returning to the app" wake-up delay. The trade-off is a negligible amount of idle CPU while the window is covered.

## Build and Run

**Requirements:** Node.js (LTS recommended), npm, Windows for AppBar docking and the NSIS installer.

```powershell
npm install
npm start                 # or: npm run dev
npm run verify            # syntax check + tests + bundles
npm run test:e2e          # end-to-end tests: launch the real app via Playwright (no browser download)
npm run build:win         # Windows installer
```

Installer output:

```text
dist\Quick Notes Setup 4.0.0.exe
dist\win-unpacked\Quick Notes.exe
```

Generated files (do not hand-edit):

- `node_modules/`
- `dist/`
- `src/app.bundle.js`
- `src/tiptap-editor.bundle.js`

Regenerate bundles:

```powershell
npm run build:assets
```

## Project Layout

| Path | Role |
|------|------|
| `main.js` | Electron composition root: window lifecycle, settings/window IPC, service wiring |
| `preload.js` | Safe `window.electronAPI` bridge |
| `src/index.html` | Renderer shell |
| `src/constants.js` | Defaults, limits, timing, settings normalization (runtime source of truth) |
| `src/config.template.js` | Not loaded; not a config twin — runtime values live in `src/constants.js` (doc map: `AGENTS.md`) |
| `src/ipc-channels.js` | Single IPC channel contract |
| `src/app.js` | Renderer UI orchestration |
| `src/tiptap-editor.js` | Tiptap setup and editor adapter |
| `src/editor/` | Spreadsheet paste + markdown typing shortcuts + typewriter scroll geometry |
| `src/main/` | Note format/repo, backups, images, settings, dock, bounds, URL policy, queues |
| `src/renderer/` | Pure helpers: shortcuts, saves, notes list, settings helpers, utils |
| `src/styles/` | tokens, shell, layout, editor, chrome, responsive |
| `src/scripts/appbar.ps1` | Windows AppBar helper |
| `test/` | Node test suite (`node --test`) |
| `tests/` | Playwright end-to-end specs + helpers (launch the real Electron app) |
| `playwright.config.js` | E2E test configuration (one fresh app launch per test) |
| `scripts/check-source.js` | Syntax-check maintained JS |
| `assets/` | App icons |
| `AGENTS.md` | Coding-agent workflow and safety rules |
| `TECHNICAL_REFERENCE.md` | Architecture for maintainers |
| `CONTINUE_ON_NEW_SYSTEM.md` | Minimal-source restore / new laptop setup |

## Current UI Limitations

- Corrupted notes are listed in **Settings → Note recovery** with a per-item Restore button; recovery is unavailable only if the preload bridge fails to load. Duplicate copies left behind when Windows blocks the cleanup of an old note file are moved here on the next launch instead of appearing twice in your notes.

## Practical Release Checklist

1. `npm run verify`
2. `npm run build:win`
3. Install or launch the build
4. Create a note; exercise headings, lists, tasks, HR, tables
5. Check Backspace/Delete/Enter around lists; toggle tasks
6. Paste an image; restart; confirm it remains
7. Edit and quit quickly; confirm persistence on reopen
8. Delete → restore from Trash; permanent-delete a trash item
9. Open Settings → open data folder
10. Dock/undock on the target display
11. If using screen-share hide, test in the real capture app

### Publishing to GitHub

12. Tag the release and push the tag: `git tag v<version>` then `git push --tags`
13. Publish the installer: `gh release create v<version> "dist/Quick Notes Setup <version>.exe"`
14. Delete the installer of every superseded version: `gh release delete-asset <old-tag> "<old installer>" -y`

Only the current version's installer is kept on GitHub. Step 14 is deliberate, so expect old
download links to stop working after a new version ships. Never run step 14 against the release you
just published — deleting the current version's only asset leaves that release with no installer.

Release v4.0.0 is published from tag `v4.0.0`; its asset was uploaded under a dotted name
(`Quick.Notes.Setup.4.0.0.exe`) while the build output uses spaces
(`Quick Notes Setup 4.0.0.exe`). Prefer the build's real filename in step 13 so the asset name is
reproducible from a fresh build.

## Maintenance Rules

- Verify from source before trusting docs.
- Filesystem and Electron only in the main process; narrow preload bridge.
- IPC names only in `src/ipc-channels.js`.
- Note HTML format in `note-format.js`; file mutations in `note-repository.js`.
- Tiptap owns structural editing; keep renderer editor integration thin.
- Prefer delegated listeners for dynamic lists.
- Never hand-edit generated bundles.
- Run `npm run verify` before and after maintained-source changes.
- When behavior changes, update **README.md** and **TECHNICAL_REFERENCE.md** in the same change.
