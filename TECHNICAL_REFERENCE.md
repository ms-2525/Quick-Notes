# Quick Notes Technical Reference

Architecture and implementation notes for engineers and coding agents.  
Operator-facing product behavior lives in **README.md**.

**Version:** 4.0.0  
**Docs refreshed:** 2026-09-13 from the current source tree.

Do not assume this document stays correct after code changes. Verify source and tests first; update this file when behavior changes.

---

## Stack

| Piece | Choice |
|-------|--------|
| Shell | Electron 34 |
| Packaging | electron-builder 25 (NSIS, unsigned) |
| Renderer | Vanilla JS (no React/Vue/Svelte) |
| Editor | Tiptap 3 + ProseMirror |
| Bundling | esbuild → `app.bundle.js`, `tiptap-editor.bundle.js` |
| Tests | Node built-in `node:test` |
| Dock | Windows AppBar via `src/scripts/appbar.ps1` |

No cloud backend. No local database engine. Active notes are HTML files.

---

## Build Scripts

From `package.json`:

| Script | Behavior |
|--------|----------|
| `build:editor` | `tiptap-editor.js` → `tiptap-editor.bundle.js` (IIFE, minified) |
| `build:renderer` | `app.js` → `app.bundle.js` (IIFE, minified) |
| `build:assets` | Both bundles |
| `check` | `scripts/check-source.js` (`node --check` on maintained JS) |
| `test` | `node --test` |
| `verify` | check + test + build:assets |
| `start` / `dev` | `pre*` runs `build:assets`, then `electron .` |
| `build` / `build:win` / `dist` | electron-builder (win NSIS); `pre*` rebuilds assets |

Runtime requires the generated bundles. Packaged app includes Tiptap inside `tiptap-editor.bundle.js`, so production does not `require` Tiptap packages at runtime.

Electron Builder `files`: `main.js`, `preload.js`, `src/**/*` (explicitly excludes nesting `node_modules`/`dist` in that list).  
`asarUnpack`: `src/scripts/*.ps1` so AppBar can run outside asar.

**Generated / non-source:** `node_modules/`, `dist/`, `src/app.bundle.js`, `src/tiptap-editor.bundle.js` (also listed in `.gitignore`).

---

## Process Boundaries

### Main process (`main.js` + `src/main/*`)

`main.js` owns:

- Single-instance lock
- BrowserWindow creation/lifecycle and spellcheck context menu
- Directory creation and image-folder migration
- Window lifecycle wiring for safe/force close (logic in `safe-close.js`)
- Background wake-up policy: `app.commandLine.appendSwitch` with `disable-features=CalculateNativeWinOcclusion` and `disable-backgrounding-occluded-windows` (before `app.whenReady()`), plus `webPreferences.backgroundThrottling: false` — the transparent, frameless window can be misjudged as occluded and Chromium otherwise pauses/throttles hidden renderers; waking from that paused state made the first seconds of typing lag after a long idle
- Settings state + serialized settings updates
- Screen-capture protection
- Window controls and composition of services
- Peek mode collapse/expand wiring (state machine in `peek-service.js`; collapsed geometry + glide math in `peek-layout.js` — a title-bar strip or, with the `peekStyle: "icon"` setting, a small square showing the real app icon image). Collapse/expand glide the window between shapes over `TIMING.PEEK_ANIMATION_MS` (easeOutCubic both ways — an ease-in-out expand sat near-still for its first ~80ms and read as lag); any new decision cancels the in-flight tween, and so does an external move (user drag, reset-size, display rescue, AppBar) — the live bounds win, the tween never writes over them. While docked the AppBar owns geometry and minimum size; peek only drops its collapsed presentation there. The keys MUST live under `TIMING` in `src/constants.js` — a misplaced top-level `PEEK_ANIMATION_MS` silently degrades every `TIMING.*` reader to 0/synchronous (both the window glide and the renderer's deferred reveal vanish; that regression shipped once, which is why the keys sit under `TIMING` today)
- Peek strip title drag handle: with peek + focus mode on (and not docked), `applyPeekTitleHandle` makes the note title a read-only window drag handle (`.peek-title-handle` in `shell.css`); re-decided on settings, focus-mode and dock changes
- Always-on-top wiring: pins with the strong Windows topmost level (`ALWAYS_ON_TOP_LEVEL`, `'screen-saver'`) and re-claims the seat on blur/focus/restore (state machine in `always-on-top-service.js`), so a taskbar click or Start-menu flyout cannot leave a pinned window buried; no-ops while docked (the AppBar owns the z-order) or minimized
- IPC registration (declarative handlers + some direct handlers using shared constants)
- Shell open for data folder, notes, URLs, images

Services under `src/main/`:

| Module | Responsibility |
|--------|----------------|
| `note-format.js` | Note HTML serialize/parse (meta + content extractors) |
| `note-repository.js` | Active / Trash / Corrupted file operations |
| `backup-service.js` | Daily backup create / exists / retention cleanup |
| `image-service.js` | Image save, open (path-restricted), orphan cleanup (aborts on any unreadable note), one-time legacy image-folder migration |
| `settings-store.js` | settings.json load/save (temp + rename) |
| `settings-apply.js` | UPDATE_SETTINGS pipeline: normalize/merge → pin/capture/peek → docked AppBar reposition with full rollback → persist with rollback; owns the user-facing settings error strings |
| `dock-service.js` | AppBar dock/undock/reposition/unregister |
| `dock-layout.js` | Pure dock/floating geometry |
| `window-bounds.js` | Floating placement and resize bounds; stranded-window rescue bounds after a display is removed; fire-time floating-position save guard |
| `peek-layout.js` | Pure peek geometry: collapsed/expanded bounds clamped to the work area; glide math (`easeOutCubic`, `interpolateBounds`) |
| `peek-service.js` | Peek state machine: collapse on blur (200 ms grace), hover expand without focus, pin while focused; window-bounds glide between the shapes that cancels both on a new decision and on an external move (live bounds win), and never writes floating bounds/minimums while docked |
| `always-on-top-service.js` | Window pin state: applies `ALWAYS_ON_TOP_LEVEL` ('screen-saver' — above the taskbar), re-asserts on blur/focus/restore; no-ops while docked/minimized/unpinned |
| `url-policy.js` | External URL protocol allow-list |
| `appbar-protocol.js` / `appbar-args.js` / `powershell-runner.js` | PowerShell AppBar bridge |
| `serial-queue.js` | Serialized async queue |
| `safe-close.js` | Prepare/flush/close-ready handshake + force-close timeout |
| `file-utils.js` | Exists, unique filename, note-file lookup |
| `image-path-policy.js` | Safe local/file URL rules for images |
| `register-ipc.js` | Declarative IPC handler registration |

Queues in `main.js`: `enqueueDockOperation`, `enqueueNoteFileOp`, `enqueueSettingsUpdate` (all `createSerialQueue()`).

### Preload (`preload.js`)

Exposes only `window.electronAPI` via `contextBridge`.  
Renderer must not import Electron, Node FS, or raw IPC.

### Renderer (`src/app.js` + `src/renderer/*`)

`app.js` owns DOM orchestration and UI state. Pure helpers:

| Module | Responsibility |
|--------|----------------|
| `keyboard-shortcuts.js` | Escape priority + Ctrl shortcut resolution |
| `save-controller.js` | Debounced serialized saves; claim-before-write; single pending path |
| `notes-list.js` | Search/tag filter helpers + sidebar list controller (`createNotesListController`); list search scans `stripHtmlToText(content)` plus title and tags — markup words (`div`, `class`) never match; the active row scrolls into view only when the active note actually changed (relative-time refreshes and title keystrokes never re-scroll) |
| `note-search-bar.js` | Find-in-note bar controller (`createNoteSearchBarController`): debounced query input (`TIMING.SEARCH_DEBOUNCE_MS`), Enter/Shift+Enter step direction, "N of M" count label, prev/next/close buttons (count warning-tinted while nothing matches); owns no search logic — matches come from the Tiptap adapter |
| `trash-list.js` | Trash panel list controller (`createTrashListController`); merge/sort helpers |
| `trash-prune.js` | Expired-Trash selection + prune orchestration (`pruneExpiredTrashNotes`; load/delete injected); reports per-item failures |
| `corrupted-list.js` | Note-recovery list controller (`createCorruptedListController`, Settings → Note recovery): row DOM, empty/load-failure states, delegated `data-corrupted-action="restore"`; owns `formatByteSize`; keeps the Settings-card chrome, not the trash skin. Restore separates the API result from post-success refresh: an `onRestored` failure never re-enables the button or reports a restore failure (the file is already back) |
| `tags.js` | Tag domain rules + selector/filter UI controller; `note.tags` on the note object is the single source of truth; delegated clicks; persists via pending-save |
| `settings-helpers.js` | Settings compare helpers + panel bindings / live apply (`createSettingsController`) — appearance, dock, fonts, backup status, image cleanup; no list DOM |
| `reset-size.js` | Reset-size press decision: position cycle order + restart-after-pause rule |
| `title-fit.js` | Overflow-only title fit for the Focus Mode title row and the peeked strip (`fitTitleInput` / `resetTitleFit`); never changes the font — the normal-mode settings font applies everywhere. Ellipsis class (row) vs horizontal-scroll widening (strip) |
| `titlebar-overflow.js` | Titlebar overflow + BOTH quick menus. Pure decision (`computeTitlebarOverflow`): which right-most buttons collapse into the ⋮ menu for a given width — collapses in order until the row fits; the two-pass check models the hidden ⋮ as out-of-flow (no phantom gap slots) and the zero-width drag strip as in-flow (its flex-gap slots stay budgeted). DOM controller (`createTitlebarOverflowController`): the collapse order, the measure/probe policy (batched reveal → measure → restore in one synchronous turn — no width cache), the two-pass ⋮ in-flow budgeting, quick-menu item availability (`isQuickMenuActionAvailable` — docked no-ops: Resize/Pin on Top/Show All Notes; focus-mode-hidden panels: Settings/Show All Notes), item rendering + divider hiding (`computeDividerVisibility`) for the Focus Mode ⋮ AND the titlebar ⋮, popup visibility, and the ONE shared click forwarder (`forwardItemClick`); toggle dots read the state class each item declares (`data-toggle-class`, default `active`) via `isToggleTargetOn` — the Dock item declares `pinned`, the class the sidebar button really toggles; app.js only attaches the ResizeObserver and binds events |
| `dock-split.js` | Pure dock-split math: `ratioFromPointer` (pointer → editor-pane percentage; the editor-height clamps keep both panes in view) and `clampDockRatio` (the single owner of the [MIN_RATIO, MAX_RATIO] ratio clamp with DEFAULT_RATIO fallback); app.js keeps pointer capture, the rAF hop and the `--dock-editor-ratio` write |
| `popup-position.js` | Pure anchored-popup placement (`computeAnchoredPopupPosition`): clamp inside the viewport, open above the anchor, flip below when out of headroom. Shared by the color palette (app.js), the tag selector (tags.js), the table context menu (app.js — the click point acts as a 0×0 anchor) and the tooltip. Popup stacking is tokenized in tokens.css: `--z-popup` (colour palette, tag selector, table menu, focus menu, tag-filter dropdown) sits under `--z-toast` and `--z-tooltip` so tooltips are never covered — never use inline z-index |
| `wheel-scroll.js` | Vertical-wheel → horizontal-scroll translation for hidden-scrollbar strips (`scrollHorizontalOnWheel`); the status bar metadata row scrolls sideways with no visible scrollbar when it overflows |
| `tooltip.js` | Shared hover tooltip (`createTooltipController` + pure helpers): one tooltip element for all titlebar buttons, the Focus Mode title row, the ⋮ menus, the bottom-bar buttons and the save indicator. Sources opt in via `data-tooltip` / `data-shortcut` / `data-forward-target`; ⋮ menu items inherit BOTH the label and the shortcut from the real button they forward to (`data-forward-target`), so each tooltip is written once and menu items always match their button. Shows after `TOOLTIP_SHOW_DELAY_MS` of hover or keyboard focus; hides on leave/click/scroll/Escape/window blur. Positioned via `computeAnchoredPopupPosition`. `initDynamicTooltips` (app.js) is a separate fallback: native `title` on truncated TEXT only, never on buttons |
| `utils.js` | Normalization, escaping, relative time, sort |

`app.js` still owns: state object, DOM refs, action handlers (select/pin/delete/restore/preview), shell chrome (reset size clicks — decision logic in `reset-size.js` —, dock splitter, safe-close), dock layout, focus mode, titlebar overflow wiring (attaches the ResizeObserver so the decision lands synchronously, in the same frame as the resize; the measure/probe policy — batched natural-width reveal, no width cache, correct across the ≤240px compact breakpoint —, the two-pass ⋮ budgeting, the collapse order and both quick menus live in the `titlebar-overflow.js` controller), quick menus (the Focus Mode ⋮ and the titlebar ⋮ are both owned by that controller: item availability is decided once by `isQuickMenuActionAvailable` — docked no-ops: Resize/Pin on Top/Show All Notes; focus-mode-hidden panels: Settings/Show All Notes — AND, for the ⋮ overflow, the button was collapsed; dividers hide when a neighboring item group went empty; re-derived at menu open, on every overflow re-measure and on dock changes via `renderMenus()`; item clicks go through ONE shared `forwardItemClick`), dock-split wiring (pointer capture, rAF coalescing and the `--dock-editor-ratio` write; the ratio math lives in `dock-split.js`), save indicator, metadata, debounce scheduling, `flushPendingSave()`, Tiptap adapter calls, table context menu integration.

Settings: `createSettingsController` owns panel control wiring (transparency, dock width/side, fonts, typewriter, screen-capture hide, data folder open, image cleanup), `applyToUi` / `update` / `loadDataLocation`. App injects IPC and dock apply so live behaviour stays the same. The Note-recovery list is NOT part of the settings controller: `corruptedListController` (renderer/corrupted-list.js) owns those rows; app.js still reloads it on init, when the Settings panel opens and when load notes reports newly corrupted files.

Peek reveal (icon style): `handlePeekStateChange` (app.js) defers the expand reveal by the same `TIMING.PEEK_ANIMATION_MS` the main glide runs on — `#app` keeps `.peek-collapsed` for one glide, then marks `.peek-reveal` and swaps the UI in at the settle — so the note UI is never squeezed into the growing window and re-laid-out per frame. Docked expands and missing/zero-constant fallbacks flip immediately.

Tags: `createTagsController` owns filter dropdown, bottom-bar selector, mini-display, sanitisation (max = `CONSTANTS.MAX_TAGS_PER_NOTE`, `[a-z0-9_-]`), and toggle/create mutations. `note.tags` on the note object is the single source of truth — the filter, the selector and the saved file all read it; there is no parallel `noteTags` map. The mini-display and tooltip refresh on every note load (`updateFilterIndicator` from `applyNoteToEditor`), so switching notes never leaves the previous note's tags on screen. Both dropdowns use one delegated click listener each (`data-tag-action`/`data-tag`, bound once). Persistence injects `markDirtyAndFlush` so tag changes join the same pending-save path as body/title (no direct `saveNoteToFile` side path).

Lists: notes/trash/corrupted row DOM and delegated `data-note-action` / `data-trash-action` / `data-corrupted-action` wiring live in the list controllers. Filter rules stay only in `notes-list.js` (`filterNotesForList`). App injects save/delete/restore/preview handlers so ticket 01 behaviour is unchanged.

Failure visibility: `reportActionFailure(userMessage, detail)` (app.js) is the one user-visible failure path — console log plus the shared toast (`showNotification`). It covers note loads, Trash operations, image save/cleanup/open, external link open, settings apply, and backup runs. Deliberate console-only fallbacks (listed so a future agent does not mistake them for bugs): startup settings/dock-state load failures fall back to safe defaults, window-control IPC failures (minimize/close/maximize) leave the window unchanged, and the debounced background autosave error relies on the save indicator staying `unsaved` (the next edit/Ctrl+S/close retries it).

---

## Security and BrowserWindow

Current `BrowserWindow` options:

- `frame: false`, `transparent: true`, `resizable: true` (floating)
- `show: false` — the window is shown only when the renderer can respond (`ready-to-show`, with `did-finish-load` as the deterministic fallback for transparent/frameless windows). A visible-but-not-ready window silently drops the user's first keystrokes on a cold start; do not revert to showing at creation.
- `alwaysOnTop` from settings
- `contextIsolation: true`, `nodeIntegration: false`
- `sandbox: false` (**intentional** — preload `require`s local modules such as `src/ipc-channels.js`; sandboxed preload would break `electronAPI`)
- `devTools: false`, `spellcheck: true`
- preload: `preload.js`
- icon: `assets/sticky-notes.ico`

Native context menu: spellcheck suggestions / dictionary, unless the renderer has called `suppressNativeContextMenu()` (table cell menu) within the suppression window (`SUPPRESS_CONTEXT_MENU_MS` = 1000).

Renderer CSP (`src/index.html`):

- `default-src 'self'`
- `script-src 'self' 'unsafe-inline'`
- `style-src 'self' 'unsafe-inline'`
- `font-src 'self'`
- `img-src 'self' data:`

Font face: **IBM Plex Sans**, self-hosted as `woff2` files under `src/fonts/` and declared in `src/styles/fonts.css` (`@font-face` with relative URLs). No network font source — the app works fully offline, and `test/architecture.test.js` asserts every referenced font file exists on disk.

External open: `url-policy.js` / main allow only `http:` and `https:` before `shell.openExternal`; the renderer resolves the nearest anchor from the click target (`closest('a')` in `handleLinkClicks`), so clicking bold/italic text inside a link opens it too.  
Image open: local paths and `file://` via `image-service.js` + path policy.

---

## IPC Contract

Single registry: `src/ipc-channels.js`. Architecture tests forbid raw string IPC in `main.js` / `preload.js`.

Exposed `window.electronAPI` groups:

| Group | Methods |
|-------|---------|
| Notes | `loadNotes`, `saveNote`, `deleteNote`, `restoreNote` |
| Trash | `loadTrash`, `permanentDelete`, `emptyTrash` |
| Corrupted | `loadCorrupted`, `restoreCorrupted` |
| Maintenance | `checkBackupExists`, `createBackup`, `cleanupOldBackups`, `cleanupImages` |
| Images | `saveImage`, `openImageExternal` |
| Window | `minimizeWindow`, `closeWindow`, `toggleMaximize`, `resizeWindow` |
| Dock | `toggleSidebarMode`, `getSidebarMode` |
| Peek | `notifyPeekHoverStart`, `notifyPeekHoverEnd`, `onPeekStateChanged` |
| Settings / path | `getSettings`, `updateSettings`, `getDataPath`, `openDataFolder` |
| Open | `openExternal`, `openNoteFile` |
| Events / close | `onWindowStateChanged`, `onPrepareForClose`, `confirmCloseReady`, `cancelClose` |
| Context menu | `suppressNativeContextMenu` (sync) |

Note/maintenance handlers use `registerIpcHandlers`; some window/settings/dock handlers register directly in `main.js` with the same channel constants.

---

## Constants and Settings

**Runtime source of truth:** `src/constants.js` (`CONSTANTS`, `SETTINGS_LIMITS`, `normalizeSettings`).  
`src/config.template.js` is **not loaded** and is not a config twin—do not edit limits/timing there. The doc map (which doc is for whom) lives once in `AGENTS.md` → "Source of Truth".

Default settings:

```js
{
  transparency: 8,
  dockWidth: 320,
  dockSide: "right",
  floatingAlwaysOnTop: true,
  fontSize: 14,
  defaultFontSize: 14,
  fontColor: "#e8e8f0",
  defaultWindowWidth: 360,
  defaultWindowHeight: 500,
  typewriterMode: false,
  peekMode: false,
  peekStyle: "strip",
  hideDockedFromScreenShare: true
}
```

Limits: transparency 0–100; dock width 200–900; font sizes 10–32; floating size width 200–2000, height 320–2000.

Other important constants:

- `MAX_NOTE_TITLE_LENGTH`: 120  
- `TITLE_COUNTER_WARNING_RATIO`: 0.8  
- `INVALID_FILENAME_CHAR_CLASS`: regex source for the Windows-invalid filename characters (`[\\/:*?"<>|]`). The main-process filename builder (`note-format.js`) and the renderer title sanitizer (`renderer/note-text.js`) each build their own `/g` matcher from it — never a second character-class literal, and no shared stateful `/g` RegExp. The static copies in `index.html` (`maxlength`, counter boot text) are pinned to `MAX_NOTE_TITLE_LENGTH` by `test/architecture.test.js`.
- `MAX_TAGS_PER_NOTE`: 3  
- `MAX_IMAGE_BYTES`: 10 MB  
- `TRASH_RETENTION_DAYS`: 35  
- `BACKUP_RETENTION_DAYS`: 10  
- `SAVE_DEBOUNCE_MS`: 1500
- `DISPLAY_REMOVED_RECOVERY_DELAY_MS`: 250 (grace after `display-removed` before relocating a floating window stranded off-screen; a no-op when Windows already moved it back) 

- `PEEK_COLLAPSED_HEIGHT`: 44 (height of the collapsed title-bar strip)
- `PEEK_COLLAPSE_DELAY_MS`: 200 (grace period between blur and collapse)
- `PEEK_ICON_SIZE`: 44 (side of the collapsed square in the "App icon" peek style)
- `PEEK_ANIMATION_MS`: 220 (collapse/expand window glide — easeOutCubic both ways; absent/0 = synchronous setBounds)
- `PEEK_ANIMATION_TICK_MS`: 16 (glide tick interval)
- `PEEK_POINTER_POLL_MS`: 60 (main-process OS-cursor poll for peek hover — over the icon drag region the poll is the ONLY hover feed, so its interval is the hover latency; 120ms read as "nothing happens")

Settings file: `<userData>/settings.json` via `settings-store.js` (`.tmp` + rename). Updates serialized by `enqueueSettingsUpdate`; the apply/rollback pipeline lives in `settings-apply.js` (`createSettingsApplier`), invoked by the thin `UPDATE_SETTINGS` handler in `main.js`. Queues stay in `main.js`; the dock reposition is enqueued through the existing dock queue (settings → dock nesting direction only).

---

## Storage Model

Created in `main.js` / `ensureDirectories()`:

| Path | Role |
|------|------|
| `USER_DATA_PATH` | `app.getPath('userData')` |
| `NOTES_DIR` | `<userData>/notes` |
| `TRASH_DIR` | `…/notes/Trash` |
| `CORRUPTED_DIR` | `…/notes/Corrupted` |
| `IMAGES_DIR` | `…/notes/images` |
| `SETTINGS_FILE` | `<userData>/settings.json` |

`imageService.migrateLegacyImages()` (owned by `image-service.js`) moves legacy `<userData>/images` → `notes/images` once at startup when needed. The old folder is removed **only when provably empty** after the pass: a locked file, a subdirectory, or an unreadable listing keeps the folder and logs what stayed behind — the migration never deletes content it did not move.

---

## Note HTML Format

Owned by `src/main/note-format.js`.

`createNoteHtml(note)` writes a full document with escaped meta tags:

- `note-id`, `note-pinned`, `note-created`, `note-updated`, `note-title`, `note-tags`
- document title, simple export stylesheet, body heading
- `<div class="note-content">…</div>` with Tiptap HTML fragment

`parseNoteHtml(htmlContent, filename, attemptRecovery)`:

- Reads known meta tags; unescapes tags on load (renderer keeps up to 3 tags)
- Extracts `.note-content` (nested div–aware)
- Falls back to body extraction / recovery strip of style/script/meta/head
- Rejects corruption narrowly: empty files and non-empty files with no HTML tag at all fail; a valid document with an empty body stays a normal empty note
- Filename or timestamp-derived IDs when needed

`sanitizeFilename(title)`: strips invalid Windows chars/control chars, caps at `CONSTANTS.MAX_NOTE_TITLE_LENGTH` (120), default `Untitled.html`.

---

## Note Repository

`src/main/note-repository.js` owns all active/trash/corrupted mutations. Queue from main: `enqueueNoteFileOp`.

| Operation | Behavior |
|-----------|----------|
| `loadNotes()` | Parse active `.html`; move unparseable/non-HTML files to Corrupted; unreadable files are reported via `failed` (not moved) and retried next load; duplicate note ids are deduped (newest kept, others moved to Corrupted and listed in `duplicates`); returns `{ notes, corrupted, failed, duplicates }`; a readdir failure rejects |
| `saveNote(note)` | Validate id; sanitize title; collision-safe path; write `.tmp` then rename; delete the replaced file only after success (retried on transient locks); if it still cannot be removed the save succeeds with `staleFile` reported |
| `deleteNote` | Move active → Trash (unique name); stamp the trash copy's mtime with the deletion time (retention clock); on stamp failure move it back and report |
| `restoreNote` | Move Trash → active (unique name) |
| `loadTrash` | Parse trash; `deletedAt` = trash-file mtime (set at deletion); a readdir failure rejects instead of reporting empty |
| `permanentDelete` | Unlink trash file by id |
| `emptyTrash` | Unlink all trash `.html` (Trash panel header button); returns `{success,count,failed}` — failure when any file could not be removed |
| `loadCorrupted` / `restoreCorrupted` | List / recovery parse + new active note + delete source (UI: Settings → Note recovery); an unreadable corrupted file is listed as not recoverable; a readdir failure rejects |

---

## Save Lifecycle

Single pending-save model (`src/renderer/save-controller.js` + `state.pendingSaveNoteId`):

1. Tiptap `onUpdate` → `handleEditorInput({ type: 'tiptap-update', skipScroll? })` — the editor bundle sets `skipScroll: true` for task-checkbox toggles (they save like any edit but never scroll to the caret)
2. Read `getEditorHTML()`; normalize empty placeholder HTML to `''`
3. On content change: bump `updatedAt`, set `pendingSaveNoteId`, mark unsaved, schedule save (`SAVE_DEBOUNCE_MS`)
4. Title input uses the **same** pending id + debounce; title blur only flushes that path (no separate save/clear-dirty)
5. Tag add/remove/create marks `pendingSaveNoteId` and flushes through the same controller (no direct file write side path)
6. Controller claim-before-write: clears pending before calling `saveNote(claimedId)`, so edits mid-write re-set pending; loops until clean before emitting “saved”
7. `saveNote(claimedId)` → `saveNoteById(noteId)` → `saveNoteToFile(note)` → `electronAPI.saveNote` → `noteRepository.saveNote` — the write always persists the **claimed** note from `state.notes`, never “whatever note is current”. Filename-collision title sync applies to the saved note, and only touches the on-screen title/counter when it is the current note
8. A failed write restores the claimed id; a later flush (next edit, Ctrl+S, close) retries that same note even after the user switched notes or created a new one

`flushPendingSave()`: clear timer, chain dirty save, await full chain — used before create/switch/delete/close and after tag mutations.

Delete: `flushPendingSave()`; a failed flush **aborts the delete** with the standard warning (the note and its pending edits stay), otherwise `discardPendingIf(noteId)` so a later queue tick cannot recreate a just-trashed file.

Ctrl+S: retries a claimed non-current note first, then captures and flushes the current note — it can never overwrite another note's claim.

Timer and promise queue live only inside the save controller — not on `state`.

---

## Safe Close

Owned by `src/main/safe-close.js` (wired from `main.js`).

**Healthy path**

1. Intercept `close` unless already close-ready
2. Main → `PREPARE_FOR_CLOSE`
3. Renderer flushes saves
4. On success: renderer → `CLOSE_READY` → main releases AppBar if needed → allows close
5. On flush failure: renderer → `CLOSE_CANCELLED` → main clears the force-close wait; user keeps editing

**Force-close** (renderer hung or unresponsive)

- Second close attempt while still waiting, **or**
- No `CLOSE_READY` / `CLOSE_CANCELLED` within `CONSTANTS.TIMING.FORCE_CLOSE_MS` (8s)

Then: best-effort AppBar unregister (`forceReleaseWindowsAppBar`), then close anyway.

Does not rely on async `beforeunload`.

---

## Editor Architecture

`src/index.html` script order:

1. `constants.js`
2. `tiptap-editor.bundle.js`
3. `app.bundle.js`

`window.QuickNotesRichEditor.create` returns an adapter:

| Method | Purpose |
|--------|---------|
| `destroy`, `focus`, `blur`, `setEditable` | Lifecycle / focus |
| `setContent`, `clear`, `getHTML`, `getText`, `isEmpty` | Content |
| `insertText`, `insertImage` | Insertions |
| `toggleBold`, `toggleItalic`, `toggleUnderline`, `setColor` | Marks |
| `insertTable({ rows, cols, withHeaderRow })` | Default 3×3 with header |
| `selectTableCellAtPoint`, `runTableCommand` | Table UI commands |
| `scrollToSelection(container, typewriterMode)` | Cursor scroll; typewriter mode parks the caret one text row below the 40%-of-editor-height anchor line (one caret-height, so it stays one row at any font size) and adds tail padding below the last line so end-of-note typing still reaches the parked line (`src/editor/typewriter-scroll.js`) |
| `setNoteSearch(query)`, `noteSearchStep(direction)`, `clearNoteSearch()`, `getNoteSearchState()`, `focusPreserveSelection()` | Find in note: matches + active index computed by `src/editor/note-search.js`, rendered as `NoteSearchHighlight` decorations; wrap-around stepping; `getNoteSearchState` feeds the "N of M" count |

Configured extensions: `StarterKit` (link/underline off; `horizontalRule: false` — the divider node is provided by `QuickNotesHorizontalRule` instead; `trailingNode: { notAfter: [bulletList, orderedList, taskList, heading, blockquote] }` so a converted list, heading, or quote is never followed by an auto-inserted blank paragraph — the blank line used to make the next Enter look like a double line break; horizontal rules and code blocks keep the trailing paragraph so the caret/clicks can land below them), `Underline`, `TextStyle`, `Color`, `Link`, `Image`, `TaskList`/`TaskItem` (nested), `TableKit` (resizable, min cell 60, wrapper), `Typography`, `QuickNotesInputRules` (registered before `StarterKit`), `QuickNotesHorizontalRule`, `AdjacentDividerDeletion`, `CollapsibleHeadings`, `Placeholder`, `NoteSearchHighlight` (find-in-note decorations — UI-only, never serialized).

Also in editor props: space shortcuts, table triple-click, table mousedown selection, table HTML paste.

**Task checkbox toggles never scroll the view:** a capture-phase `change` guard in `createQuickNotesEditor` (capture runs before Tiptap's own checkbox handler, which dispatches the update synchronously) marks the next update `skipScroll` and holds the container scroll position for `CHECKBOX_SCROLL_GUARD_FRAMES` animation frames — covering the delayed `editor.commands.focus()` re-focus whose browser focus-scroll would otherwise pull the view to the caret (usually the end of the note). Any user wheel/touch/key/pointer input releases the hold immediately; a read-only toggle that dispatches no transaction is neutralized by a same-task timeout reset so later typing still scrolls. Guard: e2e `tests/e2e/editor-checkbox-scroll.spec.js` + wiring test in `test/editor-elements-wiring.test.js`.

**Boundary:** Structural editing stays in Tiptap. `app.js` must not reintroduce Backspace/Delete/Enter/list DOM handlers. Test: structural behavior owned by Tiptap.

### QuickNotesInputRules / space shortcuts

Block-start patterns → Tiptap commands (lists, tasks, HR, headings), applied by the shared `applyMarkdownShortcutConversion` builder so both paths stay identical.  
`handleSpaceShortcut` in `handleKeyDown` covers the same patterns for Space at block start; it prevents the Space from being inserted, so during normal typing it is the path that fires and the input rules act as a fallback.  
`QuickNotesInputRules` is registered before `StarterKit` so its stricter patterns win the input-rule dispatch over StarterKit's built-in list rules.

**Divider (`---` + Space) specifics:**
- The Typography extension rewrites `--` into an em dash the moment the second dash is typed, so by Space time the paragraph contains `—-`, never `---`. The horizontalRule patterns therefore accept BOTH forms (`/^(?:---|—-)$/` space pattern, `/^(?:---|—-)\s$/` input rule) — source of truth in `src/editor/markdown-shortcuts.js`.
- StarterKit's own horizontal-rule input rules (space-less `---`/`—-`) are disabled via `horizontalRule: false` + `QuickNotesHorizontalRule` (`HorizontalRule.extend` with empty `addInputRules`). Before that, StarterKit's space-less `—-` pattern fired on the third dash — one keystroke before Space — and the Space then landed as a stray leading space on the line below every divider.
- All divider creation goes through `setHorizontalRule`, which guarantees the typeable paragraph below the rule; do not bypass it.
- `isInsideListItem` guards both typing paths: `---` + Space inside a bullet/ordered/task item stays literal text (a divider inside a list item renders as a stray line under a bullet).
- `AdjacentDividerDeletion` gives one-press Backspace (caret at block start, divider before) / Delete (caret at block end, divider after) removal of an adjacent rule — ProseMirror's default silently Node-selects the atom first, which felt like a dead key. Every other case falls through to the default keymap; a clicked/arrow-selected rule still deletes via the normal NodeSelection path and glows with the accent (`hr.ProseMirror-selectednode` in `editor.css`).

### Collapsible headings

Plugin state only; click gutter toggles; not serialized to note HTML. Fold state is cleared whenever note content is swapped (`setContent`/`clear` dispatch a clear-meta to the plugin) — otherwise a heading folded in one note would hide the same-position content in the next note. Hidden blocks: top-level siblings after the heading until a same-or-higher-level heading or a horizontal rule. The toggle/`H1`–`H6` tabs render 16px left of the heading text (`left: -16px` in `editor.css`). Invariant: title and body text always start 22px from the window edge in EVERY mode and width — normal mode via the editor's 22px padding (also enforced at ≤220px widths in `responsive.css`, replacing older 10px/20px values that let the tabs clip), focus mode via a ProseMirror gutter of `calc(22px - 2 * var(--focus-mode-edge-gap))` plus a title left padding of `calc(22px - var(--focus-mode-edge-gap))` in `layout.css`, because the editor's own padding must stay near-zero. `tests/e2e/focus-mode.spec.js` guards both the near-zero padding and the no-sideways-jump invariant on F11; the tabs therefore always sit 6px from the edge.

### Find in note (Ctrl+Shift+F)

Substring search inside the current note, opened from the bottom-bar magnifier or `Ctrl+Shift+F` (Ctrl+F remains the notes-list search). Matching is a pure engine, `src/editor/note-search.js`: `collectMatches` (case-insensitive, regex metacharacters escaped, 2000-match cap; matches never span text-node boundaries — a word broken across formatting boundaries counts as two matches), `nextMatchIndex` (wrap-around stepping) and `pickInitialMatchIndex` (first match at/after the caret, else the first match).

`NoteSearchHighlight` (`tiptap-editor.js`) renders matches as ProseMirror **decorations** driven by a `PluginKey` state — yellow for every match, a stronger style for the active one (`.ProseMirror .search-match` / `.search-match-active` in `editor.css`, colours tokenized in `tokens.css`). Invariants:

- Decorations only: highlight state is never document content, so searching cannot dirty the note, trigger a save or reach disk. All search transactions set `addToHistory: false`, and `onUpdate` ignores `noteSearchKey` transactions (no phantom saves).
- `app.js` owns the bar UI via `createNoteSearchBarController` (`renderer/note-search-bar.js`): debounced query (`TIMING.SEARCH_DEBOUNCE_MS`), Enter = next / Shift+Enter = previous, "N of M" count label, prev/next/close buttons. The bar closes and highlights clear on note switch and on editor clear; reopening keeps the last query.
- Esc closes the bar after the table menu and quick menus, before focus mode (`ESCAPE_ACTION_PRIORITY`).

Guards: `test/note-search.test.js` (engine edge cases — overlap, 2000 cap, punctuation/unicode, wrap indices — count-label phrasing, bar controller) and `tests/e2e/editor-find.spec.js` (real-app run: open via shortcut/magnifier, substring highlights + moving active match, wrap-around navigation, live recompute while typing, Esc/×/note-switch close with focus policy, and the decorations-never-save invariant proven against the note file on disk). The bar's own layout is guarded at the narrowest floating width (200px) by the same spec; visual states can be reviewed with `npm run shots:find`.

### App-owned integrations (outside Tiptap)

Save scheduling, title/metadata, link clicks, image open/paste, table paste/selection/context menu, toolbar, app keyboard shortcuts, typewriter scroll, trash preview read-only mode.

`app.js` attaches editor DOM for click, double-click, paste, and contextmenu—not generic keydown/beforeinput for structure.

---

## Image Handling

Renderer: intercept paste → reject >10 MB → ArrayBuffer → `saveImage` → `insertImage` with returned `file://` URL.

Main: store under `notes/images`; cleanup scans active + trash HTML for referenced filenames; deletes unreferenced png/jpg/jpeg/gif. Cleanup **aborts with `success:false` and deletes nothing** when any note file cannot be read (a locked note may still reference images); the Settings action flushes pending saves first, so a just-pasted image's reference is on disk before the scan. A missing images/content folder is nothing-to-clean, not an error.

---

## Backup Behavior

On renderer startup, after the first note is selected and the UI is usable: `runAutoBackup()` runs **in the background** (`void runAutoBackup()` — it is not awaited). It used to be awaited before the first note was shown, which delayed a usable editor by the full backup duration (worst on cold starts, scales with the notebook size). It still surfaces its own errors/notifications and refreshes the backup-status UI in its `finally`.

- Date: `new Date().toISOString().split('T')[0]`
- If today is **not complete** → `createBackup`
- Always → `cleanupOldBackups(BACKUP_RETENTION_DAYS)` (default 10)

Storage: `<userData>/notes/.backup/YYYY-MM-DD/`.  
Copies **active note `.html` only** (top-level under `notes/`) — not Trash, Corrupted, images, or settings.

**Completeness**

- A day is complete only after every active note HTML file at backup time is copied and a `.complete` marker is written.
- Partial failure returns `success: false`, leaves **no** `.complete` marker, and `checkBackupExists` stays false so the next launch retries.
- A failed notes-folder listing is a failed backup (never a zero-note complete day); a failed removal of a previous marker aborts the run before any copy, so a stale "complete" claim can never cover a rewritten folder.
- Empty active set is a valid complete day (`count: 0`).
- Cleanup and backup status surface an unreadable backup root as an error; a missing root (no backups yet) reads as empty.
- Retention deletes day folders older than N days (complete and incomplete).

---

## Trash and Corrupted

**Trash:** soft-delete moves (deletion time stamped on the trash copy); restore moves back; permanent delete unlinks; Empty Trash unlinks every trash `.html` (Trash panel header button: confirm → flush pending saves → `emptyTrash` IPC → info/error toast). Renderer prunes items whose deletion stamp is older than 35 days via `pruneExpiredTrashNotes` (failed removals are reported and retried on the next load). Empty Trash checks a fresh Trash listing for "already empty", and a partial failure keeps the remaining files listed. UI: restore, per-item permanent delete, Empty Trash, trash preview.

**Corrupted:** active files that cannot be parsed (empty, or non-empty with no HTML structure) are moved to Corrupted during `loadNotes`; the boot toast points to recovery. Files that cannot be *read* (locked/AV/permissions) stay in place and are warned about, then retried next launch. Duplicate copies left behind by a failed save cleanup are also moved here (newest active copy wins) so the notes list never shows the same note twice. UI: **Settings → Note recovery** — list with per-item Restore; restore parses the file, writes a fresh active note keeping the **same note id** (idempotent: a retry after a failed source cleanup returns the existing copy instead of duplicating), and deletes the corrupted source best-effort.

---

## Dock / AppBar

Serialized via `enqueueDockOperation`. Implementation: `dock-service.js`.

Dock state (runtime flags only): `isDocked`, `captureProtectionEnabled`. The settings-derived values (`dockSide`, `dockWidth`, `floatingAlwaysOnTop`) are **not** stored on the bag — `composePublicDockState()` in `main.js` mirrors them from live settings at the three IPC boundaries (`GET_SIDEBAR_MODE`, `TOGGLE_SIDEBAR_MODE`, `UPDATE_SETTINGS`), so settings stay the single source of truth.

Dock path: `toggleSidebarMode` → clamp width → `appbar.ps1` register → parse `Success|x|y|width|height` → apply bounds, `screen-saver` always-on-top, disable resize, capture protection.

Undock: force unregister → clear dock/capture → restore floating bounds, min size, always-on-top, resizable.

Failed release: a failed unregister keeps `appBarRegistered` true (a registration may survive) and marks the pairing stale — the next dock action performs a full unregister+register instead of a `setpos` against an AppBar the shell may no longer track. A successful register clears the stale mark; ABM_NEW keys on the window handle, so a full re-register can never double-register. The quit-time release (`before-quit`) rides the same `enqueueDockOperation` queue as every other dock operation — never a bare call beside an in-flight register/unregister.

Display metrics: suppress AppBar-caused work-area noise briefly; real changes → `repositionDockedAppBar` with `setpos` (no second register).

Floating display removal: `display-removed` → after `DISPLAY_REMOVED_RECOVERY_DELAY_MS`, if the floating window is not visible on any remaining display (`resolveStrandedWindowBounds` in `window-bounds.js`), it is relocated **position-only** onto the nearest remaining display's work area (size never changed; skipped while docked, minimized, or maximized). Windows normally relocates windows itself; this is the mid-session safety net when it does not — the same guard `resolveInitialWindowBounds` applies at startup.

The AppBar registration and the docked `setBounds` settle asynchronously on Windows: a bounds read immediately after the toggle can still observe the pre-dock size. Tests must poll until the docked geometry settles (see `tests/e2e/dock-resize.spec.js` helpers).

Reset Window Size (floating only): first press resizes in place; presses within `RESET_SNAP_WINDOW_MS` (10s) cycle `center → top-left → top-right → bottom-left → bottom-right`; a pause restarts the cycle. Decision logic: `src/renderer/reset-size.js` (pure, unit-tested).

Packaged script path rewrites `app.asar` → `app.asar.unpacked`.

Main logs `[dock] …`; renderer shows error notification if dock state does not change as requested.

---

## Screen-Capture Protection

`applyCaptureProtection()` → `setContentProtection(shouldProtect)`.

`shouldProtect` when main window exists, docked, and `hideDockedFromScreenShare !== false`.

Reapplied after window create, settings update, dock, undock, dock-failure cleanup. Not a full privacy guarantee.

---

## Renderer UI Architecture

Important `state` fields: `notes`, `currentNoteId`, `searchQuery`, `selectedTag`, `pendingSaveNoteId`, dock flags, `settings`, dock split, trash preview, focus mode, `isNoteSearchVisible` (find-in-note bar), `richEditor`, etc. Tag UI is driven by `tagsController` (`src/renderer/tags.js`); sidebar/trash lists by `notesListController` / `trashListController`; timer/queue live only in `save-controller.js`.

Dynamic lists use delegated actions: `data-note-action`, `data-trash-action`, `data-corrupted-action` (each wired inside its own list module — `notes-list.js`, `trash-list.js`, `corrupted-list.js`).

Keyboard: `resolveKeyboardIntent` / `resolveEscapeAction` (see README shortcut table). Escape priority order is defined in `keyboard-shortcuts.js` (the Focus Mode quick menu and the find-in-note bar close before Focus Mode itself). The document keydown handler skips keys another handler already consumed (`event.defaultPrevented`) — that keeps Tiptap's Mod+B/I/U from double-toggling — except **Escape**: ProseMirror's key capture preventDefaults Esc/Enter unconditionally (`captureKeyDown`) without consuming them semantically, so Escape must run the app's priority chain even when the editor is focused; otherwise the table context menu could never be dismissed with Esc.

Peek hover: pointer "inside" comes from two independent feeds — renderer `mouseenter`/`mousemove`/`mouseleave` IPC (`notifyPeekHoverStart`/`End`) and a main-process OS-cursor poll (`peekService.pollPointer`, interval in `main.js`, `TIMING.PEEK_POINTER_POLL_MS`) that covers Electron drag regions where DOM mouse events never fire. Either feed saying "inside" keeps the window open; a leave starts the same grace timer as a blur so a bogus drag-region leave is cancelled by the next move.

Peek strip title: while peek mode and focus mode are both on (and the window is not docked), the note title is a read-only window drag handle — `applyPeekTitleHandle` (app.js) toggles `.peek-title-handle` on `#app`, and `shell.css` maps the title input (plus the char counter) to `-webkit-app-region: drag` with the row's ⋮/✕ buttons kept `no-drag`. The state is keyed to peek + focus, NOT to the collapsed flag: the click that pins the strip open flips collapsed→expanded mid-gesture, and a collapsed-only rule would swap the title's behavior under the cursor. Renaming stays a normal-mode action; the strip-title hover-expand path still works because the OS-cursor poll covers drag regions.

Peek collapsed styles: the persisted `peekStyle` setting (`"strip"` default | `"icon"`, normalized in `constants.js`) selects the collapsed shape; one shared blur/hover/pin/pointer state machine covers both. With `"icon"`, `peek-service.js` shrinks the window to a `PEEK_ICON_SIZE` square (`computeIconCollapsedBounds` in `peek-layout.js`) and `peek-service.setMode()` re-shapes it immediately when the setting flips while collapsed (base bounds = pre-collapse size, so an icon→strip flip rebuilds the full-width strip). Presentation is split the same way as the collapsed flag: `settings-helpers.js` toggles `.peek-style-icon` on `#app` from the setting (plus the `#peek-style-select` dropdown), while `peek-service.js` owns `.peek-collapsed`. When both classes are set, `layout.css` hides every direct child of `#app` except `#peek-icon` (which shows the REAL app icon image — `src/index.html` loads `assets/app-icon-256.png` relative to `src/`; the file is `src/assets/app-icon-256.png`, emitted by `scripts/build-app-icon.py` next to the `assets/` copies because the packaged app ships only `src/**/*`; never hand-edit it — including Focus Mode's title row; the icon style ignores it by design) and maps the whole icon to `-webkit-app-region: drag`; hover-expand over it still works via the OS-cursor poll. On expand with the icon style the renderer defers the reveal to the glide settle: `handlePeekStateChange` (app.js) holds `.peek-collapsed` for one `PEEK_ANIMATION_MS`, then marks `#app` with `peek-reveal` and flips — the window grows around a static icon (cheap frames) and the UI fades in once at the end instead of being squeezed into the tiny window and re-laid-out on every growth frame. The hide rule is `display:none !important` because `.status-bar` is armored `display:flex !important` — a plain hide loses and the bar rides the expanding window's bottom edge.

---

## CSS Architecture

Load order in HTML:

1. `styles/tokens.css`
2. `styles/shell.css`
3. `styles.css` → imports layout, editor, chrome, responsive

| File | Responsibility |
|------|----------------|
| `tokens.css` | CSS custom properties: accent/danger families (`--danger-rgb` for alpha tints), `--font-family`, `--scroll-*` thin-scrollbar recipe, stacking scale (`--z-popup` / `--z-toast` / `--z-tooltip`) |
| `shell.css` | Reset, shell, focus border, drag regions, dock shell |
| `layout.css` | Titlebar, main layout, panels (settings, trash), focus mode, peek strip |
| `editor.css` | Editor / ProseMirror / lists / tables |
| `chrome.css` | Status/bottom bars, popups, notification toast, help panel, controls |
| `responsive.css` | Narrow/docked and a11y overrides |

Shared values → `tokens.css`. Window chrome → `shell.css`. Scrollable strips opt into the one thin-scrollbar recipe with `scroll-thin` (shell.css); the Tiptap-generated table wrapper joins the same rules via grouped selectors because it cannot carry the class.

---

## Tests

Suite under `test/` (run with `npm test`):

| Area | Files (representative) |
|------|------------------------|
| Architecture / assets / IPC | `architecture.test.js`, `ipc-contract.test.js` (full wiring matrix: every channel registered in main + exposed on the bridge) |
| AppBar / dock | `appbar-args`, `appbar-protocol`, `dock-layout`, `dock-service` |
| Notes | `note-format`, `note-repository`, `file-utils` |
| Images / URL | `image-path-policy`, `url-policy` |
| Settings / services | `settings`, `settings-helpers`, `services` (backup/settings/image integration-style) |
| Editor pure | `markdown-shortcuts`, `spreadsheet-paste`, `excel-table-html`, `editor-table-paste`, `typewriter-scroll` |
| Renderer pure | `keyboard-shortcuts`, `reset-size`, `save-controller`, `notes-list`, `trash-list`, `corrupted-list`, `tags`, `renderer-utils` |
| Geometry / queue / close | `window-bounds`, `serial-queue`, `safe-close` |

E2E: `tests/e2e/*.spec.js` (Playwright drives the real Electron app; isolated per-test user-data folder; helpers in `tests/helpers/`). Specs: boot, editor, editor-elements, editor-lists, editor-divider, close-integrity, notes, panels, trash, window-controls, focus-mode, peek-mode, dock-resize. The dock specs drive the real Windows AppBar and must poll for settled geometry — a one-shot bounds read right after a dock toggle can still see the pre-dock size. Every dock test ends undocked; app exit releases the AppBar. Collapsed titlebar buttons must be driven through the ⋮ overflow menu (the `launchQuickNotes()` session helper's `toggleSettingsPanel()` tries the direct button, then falls back) — at the default 360px floating width the settings button starts collapsed, so clicking it directly is machine- and state-dependent. Visual checks: `node scripts/screenshot-settings.js` (`npm run shots:settings`) launches the app the same isolated way and saves Settings-popup interaction shots (open, hover, focus, toggle, docking select, compact) to `%TEMP%\quick-notes-settings-shots\` for pixel review — it is not part of `npm test`.

Manual checks still needed for UX, multi-monitor dock, and screen-share.

---

## Maintenance Invariants

- No renderer→main path except `preload.js` / `electronAPI`.
- No IPC channel strings outside `src/ipc-channels.js`.
- No direct active-note FS writes from renderer.
- Note parse/serialize only in `note-format.js`; mutations only in `note-repository.js`.
- Keep note mutations serialized; temp-then-rename; delete old only after new exists.
- Preserve `flushPendingSave` before switch/delete/close and the close handshake.
- Window is created with `show: false` and shown via `showWhenReady` (`ready-to-show`, `did-finish-load` fallback) in `main.js` — showing the window earlier puts a dead editor on screen that drops keystrokes on cold starts.
- Background throttling stays OFF (`webPreferences.backgroundThrottling: false` plus the occlusion switches in `main.js`): the notes window must type instantly after hours idle; re-enabling throttling resurrects the "first keystrokes crawl after returning to the app" bug.
- The daily backup (`runAutoBackup`) is backgrounded at the end of renderer `init()`; do not move it back before `selectInitialNote()` — it would delay the first note and re-open the wipe-typed-text race.
- Tiptap owns structural editing; AppBar ops stay serialized; no double registration.
- Do not hand-edit generated bundles.
- Titlebar overflow: a button's width must be budgeted even while it is collapsed — `updateTitlebarOverflow` keeps a natural-width cache (`titlebarNaturalWidths`) and re-derives the collapse set from the FULL `TITLEBAR_COLLAPSE_ORDER` on every measure, so the result is idempotent per width (measuring the live collapsed DOM would read 0 px and oscillate). The ⋮ button's visibility is owned solely by `collapsed.size > 0`; its popup close path must stay popup-only. The floating-visibility rule for `#reset-size-btn-titlebar` in `layout.css` must stay `display: flex` WITHOUT `!important` — an ID-specificity `!important` beats `.titlebar-btn.is-collapsed`, the button could never actually hide, and the collapse decision would permanently disagree with the rendered row (root cause of the measure-oscillation bug).
- Peek strip title: the drag-handle state must stay keyed to "peek + focus + not docked" (`applyPeekTitleHandle` in app.js) — never to `peek-collapsed`, or it would flip mid-click when the pin expands the strip. The row's ⋮/✕ buttons must keep their `no-drag` rule, and no ID-specificity `!important` app-region/visibility rule may target `#note-title-input` or `#title-char-counter` — it would silently defeat the `.peek-title-handle` drag region (same hazard class as the titlebar-overflow `!important` bug).
- Peek glide: the tween is a visual layer over the state machine — `collapsed` flips at the decision, every re-decision cancels the in-flight tween, `collapseNow` returns early when already collapsed, and a blur mid-expand saves the expand TARGET (never mid-flight bounds) as `savedSize`. The glide also yields to external moves: every tick compares the live bounds with the last frame the tween wrote (1px rounding tolerance) and an external move — user drag, reset-size, display rescue, AppBar — cancels the glide; the window stays where it was moved and only the non-geometry settle runs (the strip broadcast still flushes, the floating minimums return). The tween eases easeOutCubic both ways (instant reaction, gentle landing; the expand's old ease-in-out lift-off sat near-still for ~80ms and read as lag). The renderer broadcast is timed per style: icon = immediate on collapse (and on expand the RENDERER defers its own reveal to the settle — `handlePeekStateChange` in app.js — so the UI is never squeezed into the growing window and re-laid-out per frame), strip = at the settle (flushed by a mid-glide style flip). With `PEEK_ANIMATION_MS` absent the tween is a synchronous `setBounds` — the unit tests depend on that. The AppBar owns window geometry AND the minimum size while docked: the dock service applies them before `handleDockChanged` runs, and peek must never write floating bounds or minimums on top — a dock engage during any in-flight glide or while the strip is showing only cancels the glide and drops the collapsed presentation; the docked shape is the final winner. `#peek-icon` is sized by the `--peek-icon-size` token and popped in over `--peek-icon-pop-ms`, both fed at runtime from `PEEK_ICON_SIZE` / `PEEK_ANIMATION_MS` in app.js; do not hardcode the pixel size or pop duration in CSS. The icon-style reveal fade (`.peek-reveal`, added once by `handlePeekStateChange` and left on `#app`) only replays when children return from `display:none`, so it needs no class churn. The `.status-bar` armors (chrome.css / responsive.css) must stay display/visibility/position-only: the icon-style hide rule needs `display:none !important` to beat their `display:flex !important` (a plain hide loses and the bar rides the expanding window's bottom edge), and an `opacity:1 !important` there would defeat the reveal fade (CSS animations lose to !important declarations) — the bar would pop instead of fading. The `.app` surface fade uses `--transition-fast` (0.15s) so it lands with the glide instead of trailing it — a slower fade there makes the collapse feel sluggish after the window has already stopped. Peek's own bounds writes never pass Electron's `setBounds` animate flag — the glide owns the motion.
- Prefer deep modules at existing seams (`src/main/*`, `src/renderer/*`, `src/editor/*`) over growing `main.js` / `app.js` with untestable logic.

---

## Known Release Caveats

- Unsigned installer.
- Capture protection is platform/pipeline dependent.
- Backups cover active note HTML only.
- Hard failures and external file interference can still lose data.
- Trash has full UI: restore, per-item permanent delete, and an Empty Trash header button (confirm → flushPendingSave → `emptyTrash` IPC). Corrupted recovery has UI: Settings → Note recovery.
