# AI_LEDGER.md — Navigation Map for AI Agents

> Living document. Update it when architecture, shared behavior, reusable
> modules, data schemas, IPC contracts, or conventions change. Keep it a
> concise map — not a changelog or code dump.

## What This Project Is

QuickNotes — a Windows Electron sticky-notes app (floating window + docked
AppBar sidebar mode). Notes are standalone HTML files under the user-data
folder. The owner is a non-coder: requirements arrive as natural language;
translate intent, never expect technical phrasing.

## Entry Points & Build

- `main.js` — Electron main process orchestrator (window lifecycle, IPC glue, dock/close wiring).
- `preload.js` — `contextBridge` → exposes `window.electronAPI` only.
- `src/index.html` + `src/app.js` → bundled by esbuild to `src/app.bundle.js`.
- `src/tiptap-editor.js` (+ `src/editor/*` pure helpers) → bundled to `src/tiptap-editor.bundle.js`.
- Full verification: `npm run verify` (syntax check + unit tests + rebuild bundles).
  Bundles only: `npm run build:assets`. Installer: `npm run build:win`.
- **Never hand-edit:** `src/app.bundle.js`, `src/tiptap-editor.bundle.js`, `dist/`, `node_modules/`.

## Source of Truth & Docs

| Doc | Audience |
|-----|----------|
| `src/constants.js` | Runtime defaults, limits, timing — single source for magic numbers |
| `src/config.template.js` | Human-readable config mirror only (not loaded at runtime) |
| `README.md` | User-visible behavior, shortcuts, storage, build/run |
| `TECHNICAL_REFERENCE.md` | Architecture, IPC, modules, invariants |
| `AGENTS.md` | Mandatory project rules (boundaries, safety invariants) |

## Main-Process Modules (`src/main/*`)

| Module | Owns |
|--------|------|
| `note-repository.js` | Note/Trash/Corrupted file mutations (serialized via injected queue) |
| `note-format.js` | Note HTML parse/serialize |
| `dock-service.js` | Windows AppBar register/release; dock/undock window state (bounds, resizable, always-on-top, capture protection) |
| `dock-layout.js` | Pure dock geometry: `clampDockWidth`, floating/docked bounds |
| `window-bounds.js` | Pure initial/resize bounds math (position snapping, visibility checks) |
| `peek-layout.js` | Pure peek collapsed/expanded bounds math (work-area clamped) |
| `peek-service.js` | Peek state machine: collapse on blur, hover expand (never focuses), pin while focused; two pointer feeds (DOM hover IPC + OS-cursor polling) |
| `always-on-top-service.js` | Pinned-window z-order: 'screen-saver' level + re-assert on blur/focus/restore so the taskbar cannot bury the pinned window |
| `settings-store.js` | `settings.json` load/save |
| `serial-queue.js` | Promise serialization helper |
| `safe-close.js` | Close handshake (`prepare-for-close` → `close-ready`, force close) |
| `register-ipc.js` | Note/backup/image IPC handlers |
| `appbar-args.js`, `appbar-protocol.js`, `powershell-runner.js` | AppBar PowerShell bridge |

## Renderer Modules (`src/renderer/*` — pure, unit-tested)

| Module | Owns |
|--------|------|
| `keyboard-shortcuts.js` | Shortcut intent resolution + escape priority |
| `reset-size.js` | Reset-size press decision (position cycle order, restart-after-pause) |
| `title-fit.js` | Overflow-only title fit: ellipsis in the Focus row, horizontal scroll in the strip; the title font is never overridden |
| `titlebar-overflow.js` | Pure titlebar overflow decision (`computeTitlebarOverflow`): which right-most buttons collapse into the ⋮ menu for a given width; app.js measures and applies it with a natural-width cache so the decision is idempotent per width |
| `popup-position.js` | Pure anchored-popup placement (`computeAnchoredPopupPosition`): clamp inside viewport, above the anchor, flip below when out of headroom — shared by the color palette (app.js) and tag selector (tags.js) |
| `save-controller.js` | Debounced, serialized save queue |
| `notes-list.js` / `trash-list.js` | List DOM controllers + filter rules |
| `tags.js` | Tag domain rules + UI controller |
| `settings-helpers.js` | Settings panel bindings / live apply |
| `utils.js` | Normalization, escaping, formatting, sort |

## IPC

Channel names live ONLY in `src/ipc-channels.js`, used by both `main.js` and
`preload.js`.

## Tests

- Unit: `test/*.test.js` (`node --test`) — pure logic (renderer helpers, main services).
- E2E: `tests/e2e/*.spec.js` — Playwright driving the real Electron app with an
  isolated per-test user-data folder (`tests/helpers/app-session.js` + `fixtures.js`).
- Specs: `boot`, `editor`, `editor-elements`, `editor-lists`, `editor-divider`,
  `close-integrity`, `notes`, `panels`, `trash`, `window-controls`,
  `focus-mode`, `peek-mode`, `dock-resize`.

## Invariants (do not break)

- Renderer never writes active notes directly; saves flow through the main
  process serialized queue with temp-write/rename.
- An old note file is deleted only after its replacement is written.
- Trash and Corrupted recovery behavior preserved.
- Single AppBar registration; dock operations serialized (`enqueueDockOperation`);
  app exit releases the AppBar.
- `prepare-for-close` / `close-ready` handshake preserved.
- Docked window is `setResizable(false)` + capture-protected; undock restores
  floating bounds, min size, always-on-top and `setResizable(true)`.
- Peek mode: the window never collapses while docked, maximized/minimized, or
  pointer-inside; hover-expand never focuses the window (a click pins it until
  focus is lost). Geometry math stays in `peek-layout.js`, side effects in
  `peek-service.js`; the renderer only toggles the `peek-collapsed` class from
  `peek-state-changed` broadcasts (initial state is also pushed on load).
  Pointer-inside is OR of two feeds — renderer hover IPC and the main-process
  OS-cursor poll (drag regions never deliver DOM events); a leave starts the
  same grace timer as a blur, and a mousemove inside cancels it. In Focus
  Mode the strip title is a read-only window drag handle: `applyPeekTitleHandle`
  (app.js) toggles `.peek-title-handle`, keyed to peek + focus + not docked —
  never to `peek-collapsed`, so it cannot flip mid-click — and the ⋮/✕ row
  buttons stay `no-drag`. The collapsed shape follows the persisted
  `peekStyle` setting (`"strip"` default | `"icon"`): icon geometry comes from
  `computeIconCollapsedBounds`, `peek-service.setMode()` re-shapes a collapsed
  window the moment the style flips, and the renderer's `.peek-style-icon`
  class is keyed to the setting (never to `peek-collapsed`) — when both are
  set, `layout.css` hides every direct child of `#app` except the `#peek-icon`
  drag handle.
- Titlebar overflow: the collapse decision must stay idempotent — app.js
  budgets every button at its natural (cached) width even while collapsed
  (`titlebarNaturalWidths`) and re-derives the set from the FULL
  `TITLEBAR_COLLAPSE_ORDER` on every measure (measuring the live collapsed DOM
  would read 0 px and oscillate). The ⋮ button's visibility is owned solely by
  `collapsed.size > 0`; its popup close path stays popup-only (window blur
  closes the popup, never the button). `#reset-size-btn-titlebar`'s floating
  visibility rule in `layout.css` must NOT use `!important` — an
  ID-specificity `!important` beats `.titlebar-btn.is-collapsed`, the button
  could never actually hide, and the decision would permanently disagree with
  the rendered row (root cause of the measure-oscillation bug).
- `BrowserWindow.setContentProtection(...)` stays best-effort docked protection.
- Editor invariants: StarterKit `trailingNode.notAfter` must exclude
  `[bulletList, orderedList, taskList, heading, blockquote]` (a stray blank
  paragraph after converted blocks made Enter look like a double break);
  collapsible-heading fold state must reset when note content swaps
  (`setContent`/`clear` → `resetCollapsibleHeadingState`) or folds leak across
  notes; divider/hr conversions always leave a typeable paragraph below the
  rule (Tiptap's `setHorizontalRule` does this — do not bypass it).
- Divider invariants (added after the `---` stress sweep): StarterKit's
  horizontal-rule input rules stay OFF (`horizontalRule: false` +
  `QuickNotesHorizontalRule`) — its space-less `---`/`—-` rule fired on the
  third dash, one keystroke early, leaving a stray leading space on the line
  below every divider; the horizontalRule patterns must accept the em-dash
  form `—-` because Typography rewrites `--` into `—` while typing;
  `isInsideListItem` must guard both divider conversion paths (`---` inside a
  list stays text); `AdjacentDividerDeletion` keeps one-press
  Backspace/Delete removal of an adjacent rule (ProseMirror's default
  Node-selects the atom first — a dead-key feel); clicked/arrow-selected
  rules must stay visibly highlighted (`hr.ProseMirror-selectednode`).
- Typewriter invariants: the parked caret sits `TYPEWRITER_ANCHOR_ROW_OFFSET`
  caret-rows below the `TYPEWRITER_CARET_ANCHOR` line, and
  `typewriterTailPadding` must be given the caret height so the tail room
  includes the same offset — otherwise typing on a note's last line can no
  longer scroll the caret up to its parked position.

## Conventions

- Pure logic lives in `src/renderer/*` / `src/main/*` with unit tests in
  `test/`; DOM orchestration stays in `app.js`, main-process wiring in `main.js`.
- Shared visual values → `src/styles/tokens.css`; shell/window rules →
  `src/styles/shell.css`.
- Add regression tests for bug fixes and business rules; run `npm run verify`
  before and after maintained-source changes.
