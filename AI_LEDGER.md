# AI_LEDGER.md — Navigation Map for AI Agents

> Living map, not a changelog. Update it when architecture, module ownership,
> IPC, or conventions change. Deep details live in `TECHNICAL_REFERENCE.md`;
> history lives in git. If docs and code disagree, code + tests win.

## What This Project Is

QuickNotes — a Windows Electron sticky-notes app (floating window + docked
AppBar sidebar mode). Notes are standalone HTML files under the user-data
folder. The owner is a non-coder: requirements arrive as natural language;
translate intent, never expect technical phrasing.

## Entry Points & Build

- `main.js` — main-process orchestrator (window lifecycle, IPC glue, dock/peek/focus/close wiring).
- `preload.js` — `contextBridge` → exposes `window.electronAPI` only.
- `src/index.html` + `src/app.js` → esbuild → `src/app.bundle.js`.
- `src/tiptap-editor.js` (+ `src/editor/*` helpers) → esbuild → `src/tiptap-editor.bundle.js`.
- `npm run verify` = syntax check + unit tests + bundle rebuild; `npm run build:assets` bundles only; `npm run build:win` makes the installer.
- **Never hand-edit:** `src/app.bundle.js`, `src/tiptap-editor.bundle.js`, `dist/`, `node_modules/`.

## Source of Truth

Source code, tests, and package scripts beat docs when they disagree. The doc
map (which doc is for whom; why `src/config.template.js` is not loaded) lives
once in `AGENTS.md` → "Source of Truth".

## Main-Process Modules (`src/main/*`)

| Module | Owns |
|--------|------|
| `note-repository.js` | Note/Trash/Corrupted file mutations (serialized via injected queue) |
| `note-format.js` | Note HTML parse/serialize (metadata + body) |
| `backup-service.js` | Daily active-note backup; day marked complete only when the notes folder was readable and every file copied |
| `image-service.js` | Pasted-image save/list/delete under the images dir; one-time legacy image-folder migration |
| `image-path-policy.js` | Safe local/file URL rules for images |
| `file-utils.js` | File exists, unique filename, note-file lookup |
| `dock-service.js` | Windows AppBar register/release; dock/undock window state (bounds, resizable, always-on-top, capture protection) |
| `dock-layout.js` | Pure dock geometry: `clampDockWidth`, floating/docked bounds |
| `window-bounds.js` | Pure initial/resize bounds math (position snapping, visibility checks, floating-position save guard) |
| `peek-layout.js` | Pure peek collapsed/expanded bounds math + glide math (`easeOutCubic`, `interpolateBounds`) |
| `peek-service.js` | Peek state machine: collapse on blur, hover expand (never focuses), pin while focused |
| `always-on-top-service.js` | Pinned-window z-order: re-assert on blur/focus/restore so the taskbar cannot bury it |
| `url-policy.js` | External URL protocol allow-list (`http`/`https` only) |
| `navigation-policy.js` | In-window navigation allow-list (the app's own `index.html` only) |
| `settings-store.js` | `settings.json` load/save |
| `settings-apply.js` | UPDATE_SETTINGS apply/rollback pipeline (`createSettingsApplier`): normalize/merge → pin/capture/peek → docked AppBar reposition with full rollback → persist with rollback; owns the settings error strings |
| `serial-queue.js` | Promise serialization helper |
| `safe-close.js` | Close handshake (`prepare-for-close` → `close-ready`) + force-close timeout |
| `register-ipc.js` | Note/backup/image IPC handler registration |
| `appbar-args.js`, `appbar-protocol.js`, `powershell-runner.js` | AppBar PowerShell bridge |

## Renderer Modules (`src/renderer/*` — pure, unit-tested)

| Module | Owns |
|--------|------|
| `keyboard-shortcuts.js` | Shortcut intent resolution + escape priority |
| `save-controller.js` | Debounced, serialized save queue (claim-before-write, one pending path) |
| `notes-list.js` / `trash-list.js` / `corrupted-list.js` | Notes/trash/corrupted-recovery list DOM controllers (filter rules live only in `notes-list.js`) |
| `note-text.js` | Empty-HTML normalization + title sanitize/counter rules — shared single source with the Tiptap adapter (invalid-filename char class comes from `CONSTANTS.INVALID_FILENAME_CHAR_CLASS`) |
| `note-search-bar.js` | Find-in-note bar DOM controller (debounced input, Enter/Shift+Enter steps, "N of M" count) |
| `tags.js` | Tag domain rules + selector/filter UI (`note.tags` on the note is the one source; persists via pending-save) |
| `settings-helpers.js` | Settings compare helpers + panel bindings / live apply |
| `popup-position.js` | Pure anchored-popup placement (`computeAnchoredPopupPosition`) |
| `title-fit.js` | Overflow-only title fit: ellipsis in the Focus row, scroll in the strip; never changes the font |
| `titlebar-overflow.js` | Titlebar ⋮ overflow + BOTH quick menus (`createTitlebarOverflowController`): collapse order, measure/probe policy, two-pass ⋮ budgeting, item availability, item rendering + divider hiding, ONE shared click forwarder |
| `dock-split.js` | Pure dock-split math: `ratioFromPointer` (pointer → editor-pane percentage) + `clampDockRatio` (the single [MIN_RATIO, MAX_RATIO] ratio clamp) |
| `tooltip.js` | Shared hover tooltip for titlebar buttons, Focus title row, ⋮ menus |
| `wheel-scroll.js` | Wheel → horizontal scroll for hidden-scrollbar strips |
| `reset-size.js` | Reset-size press decision (position cycle order, restart-after-pause) |
| `utils.js` | Normalization, escaping, relative time, sort |

## Editor Helpers (`src/editor/*` — bundled into the Tiptap editor)

- `markdown-shortcuts.js` — Space-triggered block conversions; `MARKDOWN_SHORTCUTS` is the pattern table.
- `spreadsheet-paste.js` — TSV/plain-text → table HTML (the preferred Excel paste path).
- `excel-table-html.js` — Excel HTML sanitize/fit: strips `on*` handlers, mso classes and noise media, trims phantom columns/spacer rows to the TSV shape; tested sibling of `spreadsheet-paste.js`. The adapter (`handleTablePaste`) only orchestrates the order: TSV → sanitized HTML → raw.
- `typewriter-scroll.js` — Caret-park and tail-padding geometry.
- `note-search.js` — Find-in-note matching engine: case-insensitive substring `collectMatches` (regex-escaped, `DEFAULT_MAX_MATCHES` = 2000 cap), `nextMatchIndex` wrap-around, `pickInitialMatchIndex`.

## IPC

Channel names live ONLY in `src/ipc-channels.js`, used by both `main.js` and
`preload.js`.

## Gold-Standard Siblings (reuse these — do not fork)

- **Notifications** (user-visible failures): `showNotification` in `app.js`; report failures through the `reportActionFailure(message, error)` wrapper (log + toast) — never console-only, never a second toast widget. `saveImage` returning `null` and `openPath` returning an error string are failures, not success. Deliberate console-only exceptions (do not “fix” them): startup settings/dock-state load falls back to safe defaults, window-control IPC failures leave the window unchanged, and a background autosave failure leaves the save indicator on `unsaved` for the next retry — full list in `TECHNICAL_REFERENCE.md` → Renderer UI Architecture.
- **Note lists**: `createNotesListController` (`notes-list.js`) / `createTrashListController` (`trash-list.js`) / `createCorruptedListController` (`corrupted-list.js` — Settings → Note recovery; keeps the Settings-card chrome, owns `formatByteSize`).
- **Empty note / title rules**: `normalizeEmptyHtml`, `sanitizeNoteTitle`, `titleCounterState` (`renderer/note-text.js`, also imported by `tiptap-editor.js`) — never reimplement in the orchestrator.
- **Anchored popups**: `computeAnchoredPopupPosition` (`renderer/popup-position.js`). Colour palette, tag selector, tooltip and the table context menu all place through it; stacking lives in tokens.css (`--z-popup` for popups, `--z-tooltip` above them) — never inline z-index.
- **Tags**: `note.tags` on the note object is the single source of truth (filter, selector and saved file all read it); never reintroduce a parallel `noteTags` map. Max tags = `CONSTANTS.MAX_TAGS_PER_NOTE`; both tag dropdowns use one delegated click listener each (`data-tag-action`/`data-tag`).
- **Markdown Space shortcuts**: `MARKDOWN_SHORTCUTS` (`src/editor/markdown-shortcuts.js`) — the single table driving both the Space keydown path and the Tiptap input rules (`QuickNotesInputRules`); never hardcode a second regex copy in the adapter.
- **Excel HTML paste sanitize**: `src/editor/excel-table-html.js` — the tested sibling of `spreadsheet-paste.js`. `handleTablePaste` in the adapter owns only the paste order (TSV grid → sanitized HTML → raw); if every strategy fails the event is NOT claimed — ProseMirror's default paste runs rather than swallowing the clipboard silently (never reimplement the sanitizer in the adapter or a second TSV parser in this module). Table geometry (`cellMinWidth`, 3×3 defaults) comes from `CONSTANTS` via `QuickNotesRichEditor.create()` options — never hardcoded copies.
- **Visual values** (colours, spacing, timing tokens): `src/styles/tokens.css` — the gold standard for chrome: one accent family (never indigo/old-blue rgba; exported-note link colour in `note-format.js` matches `--accent`), one danger (`--danger` / `--danger-rgb` for tints, including table-menu destructive), one thin-scrollbar recipe (`.scroll-thin` in shell.css + `--scroll-*` tokens), one stacking scale (`--z-popup` < `--z-toast` < `--z-tooltip`). Hover hints: `createTooltipController` (`data-tooltip`) owns control tooltips — titlebar, bottom-bar, Help/Trash/New/filter, list-row actions, colour swatches; `initDynamicTooltips` (app.js) only adds native `title` fallbacks for truncated text and skips buttons.
- **Saves**: `createSaveController` (`renderer/save-controller.js`) — one pending-save path.
- **Settings apply/rollback**: `createSettingsApplier` (`src/main/settings-apply.js`) — the one UPDATE_SETTINGS pipeline (normalize → pin/capture/peek → docked reposition → persist, each step rollback-aware) and the owner of the settings error strings; never re-inline merge/rollback logic in `main.js`.
- **Quick menus / titlebar overflow**: `createTitlebarOverflowController` (`renderer/titlebar-overflow.js`) — both ⋮ menus share ONE availability brain (`isQuickMenuActionAvailable`), ONE item renderer and ONE click forwarder; toggle dots take the state class each item declares (`data-toggle-class`, default `active`; Dock declares `pinned`) through `isToggleTargetOn`; the dock-split ratio rule lives in `renderer/dock-split.js` (`clampDockRatio`). Never re-inline any of these in the orchestrator.

## Invariants (do not break)

- The renderer never writes active notes: saves flow through the main-process serialized queue (temp-write → rename); an old note file is deleted only after its replacement is written.
- Find-in-note highlights are decoration-only (`NoteSearchHighlight`): search transactions never touch document content or undo history, so searching never saves a note.
- Close handshake: `prepare-for-close` → renderer flushes saves → `close-ready`; force exit only after the timeout.
- Trash retention runs from the deletion stamp (trash-file mtime), never the note's last edit time; unreadable listings and failed prunes are surfaced, never silent. Corrupted recovery behavior preserved.
- Single AppBar registration; dock operations serialized (including the quit-time release); app exit releases the AppBar. A failed unregister keeps the registered flag and marks the pairing stale — the next dock does a full unregister+register, never a `setpos` on a possibly-stale AppBar.
- Legacy image migration removes the old folder only when it is provably empty; anything left behind (locked file, subdirectory) keeps the folder and is logged.
- Docked = non-resizable + capture-protected; undock restores floating bounds, min size, always-on-top, resizable.
- `dockState` is runtime flags only (`isDocked`, `captureProtectionEnabled`); settings-derived dock values are composed at the IPC boundaries by `composePublicDockState()` — never write `dockSide`/`dockWidth`/`floatingAlwaysOnTop` copies back onto the bag.
- Peek, dock, and Focus Mode stay composed in the `main.js` / `app.js` orchestrators — do not extract new controllers for them.
- Tiptap owns structural editor keys (Backspace/Delete/Enter/lists) — never reintroduce renderer-owned handling.
- Peek never collapses while docked, maximized/minimized, or pointer-inside; hover-expand never focuses the window.

## Conventions

- Pure logic in `src/main/*` / `src/renderer/*` with unit tests in `test/` (`node --test`); DOM orchestration in `app.js`; main-process wiring in `main.js`; E2E in `tests/e2e/` (Playwright).
- Shared visual values → `src/styles/tokens.css`; shell/window rules → `src/styles/shell.css`.
- Prefer deep modules at existing seams; no new seam without a second adapter; do not split files for line count.
- Add regression tests for bug fixes and business rules; run `npm run verify` before and after maintained-source changes.

## Do Not Duplicate (one owner each — fix the owner, never add a copy)

Empty-note HTML detection · title-length warning · popup placement · tag
list/rules · quick-menu availability · dock-split ratio · accent/danger/
scrollbar/tooltip chrome · notification UX · find-in-note matching · save
queue — reuse the gold-standard sibling above.

Single-source values: title max = `CONSTANTS.MAX_NOTE_TITLE_LENGTH`;
invalid-filename character class = `CONSTANTS.INVALID_FILENAME_CHAR_CLASS`
(both consumers build their own `/g` matcher; never a second literal);
find-in-note match cap = `DEFAULT_MAX_MATCHES` in `src/editor/note-search.js`
(the Tiptap adapter imports it; never mirror the number). Static copies
that cannot import (`index.html` maxlength / counter boot text) are pinned
to the constant by architecture tests.