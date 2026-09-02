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
| `peek-layout.js` | Pure peek collapsed/expanded bounds math (work-area clamped) + glide math (`easeOutCubic`, `interpolateBounds`) |
| `peek-service.js` | Peek state machine: collapse on blur, hover expand (never focuses), pin while focused; two pointer feeds (DOM hover IPC + OS-cursor polling); cancellable window-bounds glide between collapsed/expanded shapes |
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
| `wheel-scroll.js` | Wheel → horizontal scroll for hidden-scrollbar strips (`scrollHorizontalOnWheel`); used by the status bar metadata row |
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
- Peek glide (`TIMING.PEEK_ANIMATION_MS`, ticked by `peek-service.js`, math in
  `peek-layout.js`): the tween is a visual layer — `collapsed` flips at the
  decision and EVERY re-decision (focus, pointer, dock, style flip, disable)
  cancels the in-flight tween; `collapseNow` returns early when already
  collapsed; a blur mid-expand saves the expand TARGET (never mid-flight
  bounds) as `savedSize`; the docked expand applies instantly (`instant`
  flag — the AppBar owns geometry there), and a dock engage during ANY
  in-flight glide (even a mid-expand, where `collapsed` is already false)
  lands the full expanded shape instantly before the handover. The renderer
  broadcast is timed per
  style: icon = immediate (the fixed `--peek-icon-size` square holds still,
  CSS pops it in over `--peek-icon-pop-ms` fed from `PEEK_ANIMATION_MS`, and
  `.app` fades at `--transition-fast` so the fade lands with the glide),
  strip = at the settle so content is clipped away by the shrinking window
  (a mid-glide style flip flushes the pending broadcast). With the constant
  absent the tween is a synchronous `setBounds` — unit tests and the docked
  path depend on that. `#peek-icon`'s pixel size and pop duration come from
  `PEEK_ICON_SIZE` / `PEEK_ANIMATION_MS` via the `--peek-icon-size` /
  `--peek-icon-pop-ms` tokens set in app.js — never hardcode them in CSS —
  and the `.app` surface fade must stay fast (`--transition-fast`): a slower
  fade trails the finished glide and the whole gesture reads sluggish. Peek's
  own bounds writes never pass Electron's `setBounds` animate flag — the
  tween owns the motion and `instant` must mean instant on every platform.
- Titlebar overflow: the collapse decision must stay idempotent — app.js
  re-probes every button's natural width on every measure (one batched
  reveal → measure → restore turn; NO width cache — a cached width goes stale
  across the ≤240px compact breakpoint and under-reserves the row on the way
  back up) and re-derives the set from the FULL `TITLEBAR_COLLAPSE_ORDER`.
  The hidden ⋮ is modeled out-of-flow (no phantom gap slots) and the
  zero-width drag strip in-flow (its gap slots stay budgeted); `#titlebar-drag`
  must keep zero horizontal padding — a zero-basis flex item never shrinks
  below its own padding, so padding there would pin the strip and clip the
  window controls. The ResizeObserver applies the decision synchronously (no
  rAF hop — that painted one overflowed frame per resize step). The ⋮
  button's visibility is owned solely by
  `collapsed.size > 0`; its popup close path stays popup-only (window blur
  closes the popup, never the button). `#reset-size-btn-titlebar`'s floating
  visibility rule in `layout.css` must NOT use `!important` — an
  ID-specificity `!important` beats `.titlebar-btn.is-collapsed`, the button
  could never actually hide, and the decision would permanently disagree with
  the rendered row (root cause of the measure-oscillation bug).
- Quick-menu item availability: BOTH quick menus (Focus Mode ⋮ + titlebar ⋮)
  forward item clicks to the real titlebar buttons, and `renderQuickMenuItems`
  (app.js) is the single source of item visibility — an item shows only when
  its action can still show something in the current mode (docked no-ops:
  Resize Window / Pin on Top / Show All Notes; Focus-Mode-hidden panels:
  Settings / Show All Notes) AND, for the ⋮ overflow, its button was actually
  collapsed. Dividers hide when a neighboring item group went empty. Do not
  add a mirrored item without deciding its availability: forwarding a click to
  an action whose UI the current mode hides "works" invisibly (Settings in
  Focus Mode opened nothing) or blanks the window (Show All Notes in Focus
  Mode hid the editor along with the notes panel).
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
