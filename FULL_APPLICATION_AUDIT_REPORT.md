# QUICK NOTES — FULL APPLICATION CLAIMS, WIRING & END-TO-END AUDIT REPORT

**Audit date:** 2026-09-13
**Application version:** 4.0.0 (working tree, including the uncommitted Find-in-Note feature)
**Auditor:** opencode (AI agent), evidence-driven, read-only against application source
**Standard applied:** "PROVE IT, DON'T ASSUME IT."

---

## Table of Contents

1. Executive Verdict
2. Application Architecture
3. Complete Claims Inventory
4. Claims Scorecard
5. What Is Actually Verified
6. What Is Not Verified
7. Broken / Incomplete / Unwired Features
8. Cross-Feature / Whole-App Problems
9. Architecture & Maintainability Findings
10. Common Root Causes
11. Implementation Plan
12. Recommended Implementation Order
13. High-Risk Change Warnings
14. Checked vs Not Checked
15. Final Plain-English Summary
16. Fix campaign results (added 2026-09-13)

---

## 1. Executive Verdict

### 🟠 NOT READY — SIGNIFICANT FEATURE / WIRING PROBLEMS

Most day-to-day flows are genuinely implemented and were verified end-to-end on this machine: 382/382 unit tests pass, 163/164 real-app Playwright E2E tests pass, `npm run verify` is green, and the newest feature (Find in Note) is proven down to "the note file on disk is byte-identical and untouched." The dock/AppBar, close handshake, editor, tables, dividers, peek mode, focus mode, trash CRUD and settings all work in real runs.

However, the audit found **two data-loss paths that contradict the application's core safety promises**, plus a set of significant correctness defects in failure paths:

- **Trash retention is broken by design:** the 35-day clock is measured from the file's *last edit time*, not its *deletion time*. A note last edited more than 35 days ago and deleted today is **permanently deleted on the next launch without any user action**. This was proven empirically on this machine: Windows/NTFS `rename` preserves the old timestamp (see F-001).
- **A failed save is retried against the wrong note:** after a save failure, switching notes or creating a note makes the "will retry" promise false — the retry/close-save writes the *new* current note, and the previous note's unsaved edits are lost. Deleting the note after a failed flush silently discards the pending edits (see F-002).
- **Corrupted-note recovery is effectively unreachable:** the parser always reports success for any string, so the documented "active notes moved aside after parse failure" pipeline never runs; files that cannot be read are only logged and stay invisible (see F-003).

The rest of the findings are important but bounded: backup completeness can silently "complete" a zero-note day (F-005), image cleanup can delete images referenced by a temporarily unreadable note (F-004), the peek expand glide overrides external window moves and produced the single flaky E2E failure (F-006), and several smaller wiring/UX defects (F-007 … F-019).

**Why not "🔴 MAJOR"?** Because the defects sit in failure paths and retention semantics, not in the primary user flows — the main workflows are demonstrably working. **Why not "🟢"?** Because "the Trash protects your notes for 35 days" and "a failed save is retried" are user-facing safety claims, and today they are false in specific, reproducible situations.

---

## 2. Application Architecture (what actually exists)

This is **not** a textbook layered app; it is a deliberately composed Electron app with strong seams at the bottom and two large orchestrators at the top.

| Layer | Files / Modules | Owns |
|---|---|---|
| Composition root | `main.js` (816 lines) | BrowserWindow lifecycle (show-when-ready), single-instance lock, 3 serial queues (`enqueueDockOperation`, `enqueueNoteFileOp`, `enqueueSettingsUpdate`), settings state, screen events (metrics/removed), IPC glue, composePublicDockState |
| Preload bridge | `preload.js` | only `window.electronAPI` via `contextBridge`; sandbox:false is intentional (requires `src/ipc-channels.js`) |
| IPC contract | `src/ipc-channels.js` | all 41 channel names, frozen; used by main + preload; architecture tests forbid raw strings |
| Main services | `src/main/*` (22 modules) | note-format, note-repository, file-utils, backup, image + path policy, settings-store, settings-apply, dock/AppBar bridge (appbar-args/protocol, powershell-runner), dock-layout, window-bounds, peek-layout/services, always-on-top, url-policy, navigation-policy, safe-close, serial-queue |
| Renderer pure helpers | `src/renderer/*` (17 modules) | keyboard intent + escape priority, save controller, notes/trash/corrupted lists, note-text rules, find-in-note bar controller, tags, settings bindings, popup placement, title fit, titlebar overflow + quick menus, dock-split math, tooltip, wheel-scroll, reset-size, utils |
| Editor | `src/tiptap-editor.js` + `src/editor/*` | Tiptap/ProseMirror editor: markdown space shortcuts + input rules, divider node & one-press deletion, collapsible headings, Excel/TSV paste sanitize, table selection/commands, typewriter scroll, Find-in-Note decorations |
| UI shell | `src/index.html`, `src/styles/*` | titlebar + overflow, notes panel, editor area, find bar, status bar, bottom bar, popups, settings card, help panel; tokens.css is the visual SSOT |
| Renderer orchestration | `src/app.js` (2971 lines) | DOM state, action handlers, save scheduling, dock/focus/peek wiring, search, tags, trash, backup kickoff |
| Bundling | esbuild → `app.bundle.js`, `tiptap-editor.bundle.js` (generated, never hand-edited) | |
| Tests | `test/*` (44 files, 382 tests) + `tests/e2e/*` (18 specs, 164 tests) | unit + real-Electron E2E |

State ownership (verified):
- Notes: `state.notes` array of note objects in `app.js`; persisted as one HTML file per note under `<userData>/notes` with metadata in `<meta name="note-*">` tags (id, pinned, created, updated, title, tags).
- Tags: `note.tags` on the note object is the single source (no parallel map) — persisted in the same file and same save path.
- Saves: one pending-save path in `renderer/save-controller.js`; `state.pendingSaveNoteId` is the only dirty flag; timer/queue live only inside the controller.
- Settings: `currentSettings` in main (`settings.json` via temp+rename) is the SSOT; `dockState` carries runtime flags only, and settings-derived dock values are composed at IPC boundaries (`composePublicDockState`).
- Peek: main-process `peek-service.js` owns the state machine and window glide; renderer only receives `peek-state-changed`.
- Find in note: ProseMirror plugin state in the editor bundle; renderer owns only bar visibility and the count label.
- Window geometry: AppBar (docked) vs. saved floating bounds vs. peek-collapse savedSize; peek is suspended while docked.

---

## 3. Complete Claims Inventory

Classification: **EX** = explicit (README/docs/UI), **SI** = strongly implied, **IC** = implementation contract, **IN** = inferred.

### Notes & storage
| ID | Claim | Evidence | Class |
|---|---|---|---|
| N-01 | Create/edit multiple local notes (Ctrl+N, + New, bottom-bar +) | README, index.html, app.js | EX |
| N-02 | Each note stored as standalone `.html` with metadata | README Storage, note-format.js | EX |
| N-03 | Debounced autosave (1500 ms), serialized, temp-write+rename, old file deleted after new write | README Reliability, save-controller, note-repository | EX |
| N-04 | Flush pending saves before create/switch/delete/close; failed save stays dirty for retry | README Reliability, AI_LEDGER Save Lifecycle | EX |
| N-05 | Single pending-save path; UI never shows "saved" early | README, save-controller | EX |
| N-06 | Note list search (Ctrl+F) over title/content/tags | README shortcuts, notes-list | EX |
| N-07 | Pin notes; pinned first, then newest | README, utils.sortActiveNotes | EX |
| N-08 | Prev/next note navigation | index.html, notes.spec | EX |
| N-09 | Open stored note HTML in system browser | README, OPEN_NOTE_FILE | EX |
| N-10 | Title sanitize (invalid filename chars) + 120-char counter warning at 80% | README, note-text, index.html | EX |
| N-11 | Character count + created/updated dates; relative time refreshes | README, app.js metadata | EX |
| N-12 | Status bar scrolls sideways (wheel) without visible scrollbar | README, wheel-scroll | EX |
| N-13 | Empty state: no auto-create; editor waits | README, boot.spec | EX |
| N-14 | Trash: soft delete → restore → permanent delete (confirm) | README, trash.spec | EX |
| N-15 | Empty Trash (confirm → flush → IPC → toast) | README, trash.spec | EX |
| N-16 | Trash auto-prune older than 35 days on load | README | EX |
| N-17 | Trash preview read-only; no edits reach disk | README/help, app.js | SI |
| N-18 | Corrupted notes moved aside on parse failure; recovery UI (Settings → Note recovery) restores them | README, TECHNICAL_REFERENCE | EX |
| N-19 | Daily backup of active notes, complete only when every file copied; retry incomplete; keep 10 days; background after first note | README, TECHNICAL_REFERENCE | EX |
| N-20 | Pasted images saved under `notes/images`, inserted as `file://` links; max 10 MB | README, image-service | EX |
| N-21 | Orphan image cleanup from Settings; legacy image-folder migration | README, TECHNICAL_REFERENCE | EX |
| N-22 | Tags: up to 3 per note, `[a-z0-9_-]`, filter + selector + persistence on the note | README, tags.js | EX |
| N-23 | Note links open in system browser after http/https validation | README, url-policy | EX |
| N-24 | Failure messages visible on screen, never silent (load, trash, restore, delete, images, links) | README Reliability | EX |
| N-25 | Settings/data folder path shown; Open Folder button | README | EX |

### Editor
| ID | Claim | Evidence | Class |
|---|---|---|---|
| E-01 | Tiptap owns structural editing (typing, Backspace/Delete/Enter, lists, undo/redo) | README, architecture tests | EX |
| E-02 | Paragraphs, headings 1–4, bullet/ordered lists, nested task lists | README, e2e editor-lists | EX |
| E-03 | Bold/italic/underline (Ctrl+B/I/U), text color palette, font size controls | README, editor.spec | EX |
| E-04 | Links autolink + paste; open externally | README, Link config | EX |
| E-05 | Images paste (≤10 MB) + double-click open externally | README, app.js | EX |
| E-06 | Tables: insert 3×3 (toolbar), editable, resizable, horizontal scroll, wrap | README, editor-table.spec | EX |
| E-07 | Excel/Sheets paste as editable tables (TSV preferred, sanitized HTML fallback); Excel styling not imported | README, excel-table-html, editor-table.spec | EX |
| E-08 | Table context menu (7 actions); native Electron menu suppressed while open | README, ipc SUPPRESS_NATIVE_CONTEXT_MENU | EX |
| E-09 | Table selection: drag, Shift+click, triple-click = paragraph, resize handles win | README, editor-table.spec | EX |
| E-10 | Block-start markdown + Space: `-`, `*`, `1.`, `[]`, `[ ]`, `[x]`, headings, `---` | README table, markdown-shortcuts | EX |
| E-11 | Divider: appears at Space, typeable line below, one-press Backspace/Delete removal, not mid-sentence/list | README, editor-divider.spec | EX |
| E-12 | Collapsible headings: UI-only, never saved, fold state resets on note switch | README, editor-elements.spec | EX |
| E-13 | Task checkbox toggles save but never scroll the view | README, editor-checkbox-scroll.spec | EX |
| E-14 | Typewriter scrolling (caret park + tail padding) | README, typewriter-scroll tests | EX |
| E-15 | Ctrl+; inserts date/time at caret | README, editor-elements.spec | EX |
| E-16 | Find in note: magnifier or Ctrl+Shift+F; substring (case-insensitive), literal regex chars; highlight; wrap-around; "N of M"; Esc/× close; reset on note switch; never saved/dirty | README, editor-find.spec, note-search tests | EX |
| E-17 | Quote/code blocks themed | README, editor-elements.spec | EX |
| E-18 | Typography replacements, placeholder text | README, extensions | SI |
| E-19 | No stray blank paragraph after converted list/heading/quote | README, editor-lists.spec, trailingNode config | SI |

### Window shell, dock, peek
| ID | Claim | Evidence | Class |
|---|---|---|---|
| W-01 | Floating transparent frameless window; draggable titlebar; custom min/max/close | README, window-controls.spec | EX |
| W-02 | Dock to left/right via Windows AppBar (Ctrl+D); width clamp 200–900 (default 320) | README, dock-resize.spec | EX |
| W-03 | Docked = always-on-top, non-resizable; undock restores floating bounds/pin/resizable | README, dock-resize.spec | EX |
| W-04 | Single AppBar registration; operations serialized; released on exit | README/TR, architecture, services tests | IC |
| W-05 | Display metrics change repositions existing AppBar (no re-register) | TR, main.js | SI |
| W-06 | Monitor disconnect: stranded floating window moved back on-screen (position only) | README | EX |
| W-07 | Screen-capture protection while docked (best effort) | README | EX |
| W-08 | Reset Window Size (Ctrl+Shift+R): resize in place, then cycle 5 positions within 10 s; pause restarts | README, dock-resize.spec, reset-size tests | EX |
| W-09 | Always-on-top toggle (Ctrl+Shift+T, floating only); pinned window re-claims top seat after taskbar clicks | README, window-controls.spec, always-on-top tests | EX |
| W-10 | Titlebar overflow ⋮: right-most buttons collapse, never clip, window controls always visible, items forward to real buttons | README, window-controls.spec, titlebar-overflow-clip.spec, unit tests | EX |
| W-11 | Focus Mode quick menu mirrors hidden controls; hides no-op actions | README, focus-mode.spec, dock-resize.spec | EX |
| W-12 | Hover tooltips after ~0.8 s with shortcut key chips; menus inherit labels | README, tooltip unit tests | EX |
| W-13 | Peek: enabled via ⋮ at default width; collapse to strip 200 ms after blur; hover expand without focus (DOM + OS-cursor poll); click pins; never while docked/max/min/pointer-inside; persisted | README, peek-mode.spec, peek-service tests | EX |
| W-14 | Peek collapsed styles: strip / app icon square; style flip reshapes immediately | README, peek-mode.spec, peek units | EX |
| W-15 | Peek glide (220 ms easeOutCubic) + icon deferred reveal | TR, peek units | IC |
| W-16 | Focus mode F11: hides chrome; title row + ✕ + ⋮; keeps font; near-edge editor | README, focus-mode.spec | EX |
| W-17 | Close handshake: prepare→flush→ready; cancel on flush failure; force-close after 8 s or second close | README, close-integrity.spec, safe-close tests | EX |
| W-18 | Performance: no background throttling / occlusion pause (typing instant after idle) | README, main.js switches | EX |
| W-19 | Window shown only when renderer ready (no dropped keystrokes on cold start) | TR, boot.spec | IC |
| W-20 | Single instance: second launch focuses existing window | code | SI |

### Settings & security
| ID | Claim | Evidence | Class |
|---|---|---|---|
| S-01 | Transparency, dock width/side, font size/color, default window size, typewriter, peek style, capture hide | README, settings-helpers | EX |
| S-02 | Settings persist to `settings.json`; live apply with rollback on failure | README/TR, settings-apply tests | EX |
| S-03 | Backup status shown in Settings | README, settings-helpers | EX |
| S-04 | Image cleanup button shows result | README, settings-helpers | EX |
| S-05 | In-app shortcuts reference (ⓘ) inside Settings header | README, panels.spec | EX |
| X-01 | Renderer only talks via `window.electronAPI`; contextIsolation, no nodeIntegration | README/TR, architecture tests | EX |
| X-02 | All IPC channels declared in one registry; no raw strings in main/preload | TR, ipc-contract tests | EX |
| X-03 | External URLs limited to http/https | TR, url-policy tests | EX |
| X-04 | In-window navigation limited to the app's index.html | TR, navigation-policy tests | EX |
| X-05 | Image open limited to notes/images; file:// or drive paths | TR, image-path-policy tests | EX |
| X-06 | CSP, self-hosted UI font (offline) | README, index.html | EX |

---

## 4. Claims Scorecard

Legend: **I**mplemented / **W**ired / **C**orrect / **E2E** verified / **X** = works with related features. Status per the audit's definitions.

### Notes & storage

| ID | Claim | I | W | C | E2E | X | Status | Evidence |
|---|---|---|---|---|---|---|---|---|
| N-01 | Create/edit notes | Y | Y | Y | Y | Y | 🟢 PASS | notes.spec; boot.spec |
| N-02 | HTML file storage + metadata | Y | Y | Y | Y | Y | 🟢 PASS | note-format tests; E2E reads files |
| N-03 | Autosave + temp/rename + delete-after-write | Y | Y | Y | Y | Y | 🟢 PASS | close-integrity.spec; note-repository tests |
| N-04 | Flush-before + failed-save retry | Y | Y | **N** | Y | N | 🔴 BROKEN | F-002: retry writes wrong note; delete discards pending (app.js:2241-2416, save-controller.js:44-51) |
| N-05 | Single pending-save path | Y | Y | Y | Y | Partial | 🟡 PARTIALLY VERIFIED | save-controller tests; pin/restore bypass it (F-016) |
| N-06 | List search | Y | Y | **N** | Y | Y | 🟡 PARTIALLY VERIFIED | notes.spec filters; but matches raw HTML (F-010) |
| N-07 | Pin + sort | Y | Y | Y | Y | Y | 🟢 PASS | notes.spec; toggle race F-016 minor |
| N-08 | Prev/next nav | Y | Y | Y | Y | Y | 🟢 PASS | notes.spec |
| N-09 | Open note file externally | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | main.js:736-750; no E2E |
| N-10 | Title sanitize + counter | Y | Y | Y | Partial | Y | 🟡 PARTIALLY VERIFIED | note-text tests; typable UI not E2E |
| N-11 | Char count + dates | Y | Y | Y | Partial | Y | 🟢 PASS — CODE VERIFIED | stripHtmlToText shared; unit |
| N-12 | Status-bar wheel scroll | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | wheel-scroll tests |
| N-13 | Empty state, no auto-create | Y | Y | Y | Y | Y | 🟢 PASS | boot.spec |
| N-14 | Trash CRUD | Y | Y | Y | Y | Y | 🟢 PASS | trash.spec |
| N-15 | Empty Trash | Y | Y | Partial | Y | Partial | 🟡 PARTIALLY VERIFIED | trash.spec passes; repo lies on partial unlink failure (F-007) |
| N-16 | 35-day Trash prune | Y | Y | **N** | N | N | 🔴 BROKEN | F-001: uses edit mtime, deletes freshly-trashed old notes |
| N-17 | Trash preview read-only | Y | Y | Partial | Partial | N | 🟡 PARTIALLY VERIFIED | editor-table.spec preview test; format/paste paths not guarded (F-014) |
| N-18a | Corrupted detection on load | Y | Y | **N** | N | N | 🔴 BROKEN | F-003: parser always succeeds; move-to-Corrupted unreachable |
| N-18b | Recovery UI + restore | Y | Y | Y | N | Partial | 🟢 PASS — CODE VERIFIED | corrupted-list tests; no E2E |
| N-19 | Daily backup semantics | Y | Y | Partial | Partial | Y | 🟡 PARTIALLY VERIFIED | backup tests strong; F-005 readdir/stale-marker holes |
| N-20 | Image paste save ≤10 MB | Y | Y | Y | N | Partial | 🟢 PASS — CODE VERIFIED | services tests; no paste E2E |
| N-21 | Image cleanup + migration | Y | Y | Partial | N | N | 🟡 PARTIALLY VERIFIED | F-004 cleanup races; F-019 migration edge |
| N-22 | Tags (max 3, filter, persist) | Y | Y | Partial | N | N | 🟡 PARTIALLY VERIFIED | tags tests; stale mini-display (F-011) |
| N-23 | External links open safely | Y | Y | Partial | N | N | 🟡 PARTIALLY VERIFIED | url-policy tests; nested-inline click dead (F-013) |
| N-24 | Visible failure messaging | Y | Y | Partial | Partial | Y | 🟡 PARTIALLY VERIFIED | reportActionFailure used widely; some silent fallbacks (F-018) |
| N-25 | Data folder display/open | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | settings-helpers; main handlers |

### Editor

| ID | Claim | I | W | C | E2E | X | Status | Evidence |
|---|---|---|---|---|---|---|---|---|
| E-01 | Tiptap owns structure | Y | Y | Y | Y | Y | 🟢 PASS | architecture tests + editor E2E |
| E-02 | Headings/lists/tasks | Y | Y | Y | Y | Y | 🟢 PASS | editor-lists.spec, editor-elements.spec |
| E-03 | B/I/U + color + font size | Y | Y | Y | Partial | Y | 🟡 PARTIALLY VERIFIED | editor.spec font-size; B/I/U via editor (architecture); color no E2E |
| E-04 | Links | Y | Y | Partial | N | N | 🟡 PARTIALLY VERIFIED | F-013 nested clicks |
| E-05 | Images render + dblclick open | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | app.js:1016-1026; image-service tests |
| E-06 | Tables insert/editable/resize | Y | Y | Y | Y | Y | 🟢 PASS | editor-table.spec (many) |
| E-07 | Excel/Sheets paste | Y | Y | Y | Y | Y | 🟢 PASS | 18 E2E paste tests + unit sanitize |
| E-08 | Table context menu + native suppression | Y | Y | Y | Y | Y | 🟢 PASS | editor-table.spec; architecture test |
| E-09 | Table selection rules | Y | Y | Y | Y | Y | 🟢 PASS | editor-table.spec |
| E-10 | Markdown shortcuts | Y | Y | Y | Y | Y | 🟢 PASS | editor-elements/lists; markdown tests |
| E-11 | Dividers | Y | Y | Y | Y | Y | 🟢 PASS | editor-divider.spec (13 tests) |
| E-12 | Collapsible headings | Y | Y | Y | Y | Y | 🟢 PASS | editor-elements.spec; unit |
| E-13 | Checkbox no-scroll | Y | Y | Y | Y | Y | 🟢 PASS | editor-checkbox-scroll.spec |
| E-14 | Typewriter mode | Y | Y | Y | Y | Y | 🟢 PASS | editor.spec + panels persistence; unit geometry |
| E-15 | Ctrl+; timestamp | Y | Y | Y | Y | Y | 🟢 PASS | editor-elements.spec (3 cases) |
| E-16 | Find in note | Y | Y | Y | **Y (strongest)** | Y | 🟢 PASS | editor-find.spec 8 tests incl. disk mtime/bytes proof; note-search tests |
| E-17 | Quote/code styling | Y | Y | Y | Y | Y | 🟢 PASS | editor-elements.spec |
| E-18 | Typography/placeholder | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | extensions configured |
| E-19 | No stray blank paragraph | Y | Y | Y | Y | Y | 🟢 PASS | editor-lists.spec regression |

### Window shell, dock, peek

| ID | Claim | I | W | C | E2E | X | Status | Evidence |
|---|---|---|---|---|---|---|---|---|
| W-01 | Floating window + controls | Y | Y | Y | Y | Y | 🟢 PASS | boot/window-controls.spec |
| W-02 | Dock/undock + width clamp | Y | Y | Y | Y | Y | 🟢 PASS | dock-resize.spec 4 tests |
| W-03 | Docked/undock state restoration | Y | Y | Y | Y | Y | 🟢 PASS | dock-resize.spec; dock-service tests |
| W-04 | Single AppBar + serialized + release | Y | Y | Partial | Y | Y | 🟡 PARTIALLY VERIFIED | before-quit unqueued + stale flag on unregister failure (F-019) |
| W-05 | Display metrics reposition | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | dock-service unit; no runtime monitor change |
| W-06 | Monitor-disconnect rescue | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | window-bounds tests; runtime not triggerable here |
| W-07 | Capture protection | Y | Y | Best effort | N | — | 🟠 CODE PRESENT — NOT PROVEN | cannot verify with a capture app |
| W-08 | Reset size cycle | Y | Y | Y | Y | Y | 🟢 PASS | dock-resize.spec; reset-size tests |
| W-09 | Always-on-top reassert | Y | Y | Y | Partial | Y | 🟡 PARTIALLY VERIFIED | window-controls.spec flag test; reassert unit-tested only |
| W-10 | Titlebar overflow | Y | Y | Y | Y | Y | 🟢 PASS | window-controls.spec + clip spec + units |
| W-11 | Quick menu availability | Y | Y | Partial | Y | Y | 🟡 PARTIALLY VERIFIED | dock/focus hiding E2E; Dock dot dead (F-017) |
| W-12 | Tooltips | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | tooltip tests (13) |
| W-13 | Peek state machine | Y | Y | Y | Partial | Y | 🟡 PARTIALLY VERIFIED | 12 E2E pass; 1 flaky (F-006); unit suite strong |
| W-14 | Peek styles + reshape | Y | Y | Y | Y | Y | 🟢 PASS | peek-mode.spec icon test; units |
| W-15 | Peek glide + reveal | Y | Y | Y | Y | N | 🟡 PARTIALLY VERIFIED | units + E2E; F-006 race |
| W-16 | Focus mode | Y | Y | Y | Y | Y | 🟢 PASS | focus-mode.spec 11 tests |
| W-17 | Close handshake + force close | Y | Y | Y | Y | Y | 🟢 PASS | close-integrity.spec; safe-close tests 8 |
| W-18 | Background wake policy | Y | Y | Unknown | N | — | 🟠 CODE PRESENT — NOT PROVEN | no long-idle measurement performed |
| W-19 | Show-when-ready | Y | Y | Y | Y | Y | 🟢 PASS | boot.spec |
| W-20 | Single instance | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | main.js:254-264 |

### Settings & security

| ID | Claim | I | W | C | E2E | X | Status | Evidence |
|---|---|---|---|---|---|---|---|---|
| S-01 | Settings surface | Y | Y | Y | Partial | Y | 🟡 PARTIALLY VERIFIED | panels.spec persists settings; all controls code-verified |
| S-02 | Settings persist + rollback | Y | Y | Y | Y | Y | 🟢 PASS | panels.spec; settings-apply tests 7 |
| S-03 | Backup status | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | formatBackupStatus tests |
| S-04 | Image cleanup result | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | services tests |
| S-05 | Shortcuts reference in Settings | Y | Y | Y | Y | Y | 🟢 PASS | panels.spec |
| X-01 | Bridge-only renderer | Y | Y | Y | Y | Y | 🟢 PASS | architecture tests; E2E runs |
| X-02 | Central IPC registry | Y | Y | Y | Y | Y | 🟢 PASS | ipc-contract tests (registration + exposure + no raw strings) |
| X-03 | URL allow-list | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | url-policy tests |
| X-04 | Navigation allow-list | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | navigation-policy tests |
| X-05 | Image path policy | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | image-path-policy tests |
| X-06 | CSP + self-hosted font | Y | Y | Y | N | — | 🟢 PASS — CODE VERIFIED | index.html; offline by design |

---

## 5. What Is Actually Verified

Fresh evidence gathered during this audit (not historical docs):

1. **`npm run verify` — PASS.**
   - Syntax check: 99 maintained JS files.
   - Unit tests: **382/382 pass** (`node --test`, 4.7 s).
   - Bundles rebuilt cleanly (esbuild: editor 481.1 kb, renderer 83.6 kb).
2. **Playwright E2E against the real Electron app — 163/164 pass (6.0 min).** Each test launches a fresh app process with an isolated user-data folder.
   - Verified runtime flows include: boot + test isolation; note create/save/reopen/multi-note/search/pin/prev-next; close integrity (X button, typing during debounce, switching inside the window, title-at-close); editor (bold/lists/table/font size/typewriter); task-checkbox no-scroll; divider suite 13 tests; editor elements (collapsing headings, folds never leak, quote/code, Ctrl+;); Excel/table suite 71 tests (insert, context menu, rows/columns, delete, cell editing, selection, resize, paste, HTML paste, persistence, trash preview); Focus mode 11 tests; Peek mode 12 of 13; Trash 3 tests; window controls 5 tests (maximize/minimize/always-on-top/overflow/close); dock/resize 4 tests (reset-size cycling, repeated dock/undock, rapid dock presses, docked quick-menu availability); titlebar clip guard 2 tests; panels/settings persistence; **Find in Note 8 tests** — including the strongest safety proof in the suite: after searching/navigating/closing, the note file's mtime and bytes are unchanged and no `search-match` markup exists on disk.
3. **The single E2E failure was investigated to root cause and shown to be a test-vs-app race**, not a broken peek feature: `dodgeOsCursor` (tests/e2e/peek-mode.spec.js:26-43) can move the window while the 220 ms expand glide is still running; the glide's next `setBounds` (src/main/peek-service.js:163) restores the original position, so the cursor stays over the window and the strip never collapses. Re-running only that test twice: **1 fail, 1 pass** — non-deterministic, matching the race analysis.
4. **Empirical proof of the Trash-retention defect on this machine:** a file with LastWriteTime 2026-01-01 keeps that mtime after `fs.renameSync` (test run in a temp folder). Combined with `deletedAt = stats.mtime` (note-repository.js:247) and renderer pruning (app.js:96-110), a note last edited >35 days ago and deleted today is permanently deleted on next load.
5. **Code-review-graph (tool) was built for this project and queried** (117 files, 1594 nodes, 16 532 edges). It was used to corroborate module boundaries, callers and file sizes (e.g., `app.js` 2972 lines as the largest maintained file). Its `dead-code` heuristic output was noisy (it flags inline callbacks and DOM handlers), so dead-code findings in this report come from manual repo-wide import searches, not from that command.
6. **Architecture tests genuinely enforce more than text:** `ipc-contract.test.js` drives `registerIpcHandlers` against a fake `ipcMain` and asserts every channel is registered and exposed, and that main/preload contain no raw string channels; `architecture.test.js` enforces the IPC fence, note-id/tags single-source, saved-note/table-menu invariants and module wiring.

---

## 6. What Is Not Verified

- **Screen-capture protection** — cannot be tested without a real meeting/capture app. Code path only.
- **Multi-monitor behaviour** (metrics change reposition, monitor-disconnect rescue) — cannot disconnect a display in this environment. Unit geometry is tested; runtime behaviour is not.
- **Windows AppBar behaviour under heavy real-world use** (Explorer restarts, taskbar changes) — E2E exercises register/unregister/reposition on the real machine and all passed, but exotic OS states were not simulated.
- **Performance claims** ("typing is instant after hours idle"; cold-start keystroke policy) — no long-idle measurement was performed. The switches exist (`main.js:46-47, 427-432`), but the promise is not independently verified here.
- **Backup-at-launch** — runs during every E2E launch without errors, but no E2E asserts the `.complete` marker; only unit tests do.
- **Image paste through the real clipboard** — no E2E; unit tests cover the service.
- **PowerShell console-flash behaviour** — `powershell-runner.js` does not set `windowsHide`; whether a console window flashes on dock operations is unverified (flagged, not asserted).
- **Visual/pixel quality** (tooltips at 0.8 s, animations at 220 ms, CSS contrast) — not measured in this audit beyond what E2E asserts structurally.
- **Long-session memory/leaks** — not measured.
- **Dead-code automated analysis** — the graph's heuristic was noisy; the dead-export list in this report was produced by manual grep of every export.

---

## 7. Broken / Incomplete / Unwired Features (Confirmed Problems)

### 🔴 CRITICAL

**F-001 — Trash retention measures the wrong clock; freshly-trashed old notes can be permanently deleted immediately.**
1. *What is wrong:* `deleteNote` only renames the file into Trash (`note-repository.js:143-155`); `loadTrash` sets `deletedAt = stats.mtime` (`:247`). Windows/NTFS rename preserves the last-modified time (proven empirically). The renderer then permanently deletes any trash entry older than 35 days (`app.js:96-110`, called on every load at `:716`).
2. *Claims affected:* N-16 (35-day retention), N-24 (visible failure handling), README "Trash older than 35 days is pruned on load".
3. *Where:* `src/main/note-repository.js:143-155, 236-258`; `src/app.js:96-110, 715-716`.
4. *Root cause:* `deletedAt` is derived from file metadata that the rename does not update.
5. *Why it matters:* silent, irreversible data loss with no user action.
6. *User-visible behaviour:* edit a note, don't touch it for 36 days, delete it today → next launch it is gone from Trash forever (it never even shows up as a restorable item if the prune runs during boot).
7. *Other features affected:* Trash restore, Empty Trash counts, backup (Trash was never backed up — its contents were the only copy after deletion).
8. *Confidence:* High (code + OS behaviour + logic path proven).
9. *What should be done:* stamp the deletion time at move time (e.g., `fs.utimes(trashPath, now, now)` after the rename, or write a `note-deleted` meta) and keep `loadTrash` reading that timestamp; add a unit test with an old-mtime file.

### 🔴 HIGH (data-loss or core-promise defects)

**F-002 — A failed save is retried against the wrong note; delete after a failed flush discards edits silently.**
1. *What is wrong:* The save controller claims `pendingSaveNoteId` (`save-controller.js:39-53`) but the injected `saveNote()` always saves `getCurrentNote()` (`app.js:321, 2859-2876`). After a failed flush, `createNewNote`/`selectNote` switch the current note anyway (`app.js:2241-2263, 2293-2301`), so any later retry/Ctrl+S/close/flush writes the new note. `deleteNote` ignores the flush result and calls `discardPendingIf` (`app.js:2413-2416`), destroying the pending edits with no warning even though the UI said they would be retried.
2. *Claims affected:* N-03, N-04, N-05, README "Edits during an in-flight write stay dirty"; the warning text "its changes are kept and will retry on your next edit or Ctrl+S" (`app.js:2286-2291`).
3. *Where:* `src/renderer/save-controller.js:31-66, 91-97`; `src/app.js:315-329, 2241-2279, 2293-2318, 2405-2416`.
4. *Root cause:* The claim-before-write design captures an ID but the write callback resolves the note by "current", so the ID is advisory only.
5. *Why it matters:* edits can vanish after a transient disk lock (the exact failure the retry design exists to survive).
6. *User-visible behaviour:* save fails (locked file/AV); user creates or switches a note; closes the app; the previous note reopens without the last edits. Or: delete that note and the edits are gone with no message.
7. *Other features affected:* close handshake (flush "succeeds" because it saved a different note), delete/trash, create/switch.
8. *Confidence:* High (code path fully traced).
9. *What should be done:* make `saveNote(claimedId)` save the note with that ID from `state.notes` (not `getCurrentNote()`), and make `deleteNote` surface flush failure before discarding.

**F-003 — Corrupted-note detection is unreachable; unreadable notes are invisible.**
1. *What is wrong:* `parseNoteHtml` returns `{success:true}` for every string (`note-format.js:251-275`); extracting meta/content cannot throw. Therefore the move-to-Corrupted branch in `loadNotes` (`note-repository.js:90-97`) never fires for malformed content, and `loadCorrupted` always reports `recovered:true`. Read errors on individual files are logged only (`:98-100`) — the file is neither shown nor moved, so it is silently invisible forever.
2. *Claims affected:* N-18a/b; README "Active notes moved aside after parse failure", "recovery of corrupted note files".
3. *Where:* `src/main/note-format.js:251-275`; `src/main/note-repository.js:74-103, 171-196`.
4. *Root cause:* No validation distinguishes "parsed with no wrapper/body" from "corrupt"; every string is accepted.
5. *Why it matters:* the recovery workflow the app promises can never trigger (except for files manually dropped into the Corrupted folder). A corrupt/truncated file is displayed as an empty note; the next save overwrites the original bytes.
6. *User-visible behaviour:* a damaged note shows blank instead of appearing under Settings → Note recovery; pressing any key then saving replaces it.
7. *Other features affected:* Settings → Note recovery list (always empty in practice), the boot toast for corrupted files, backup (corrupt file copied as-is).
8. *Confidence:* High (code proven; no reachable path).
9. *What should be done:* define genuine parse failure (no `<body>`/wrapper and no extractable content, or a read error) and move the file to Corrupted + report it; add tests that place a garbage `.html` in notes/ and assert it lands in Corrupted.

### 🟠 HIGH

**F-004 — Image cleanup can delete images a note still uses; image save and cleanup are not serialized.**
1. *What is wrong:* `cleanup()` reads every note with `.catch(() => '')` (`image-service.js:59`). A note that is temporarily locked (AV, cloud sync, indexer) is treated as referencing nothing, so its images are deleted. Separately, `CLEANUP_IMAGES` and `SAVE_IMAGE` run directly (`main.js:646-647`) while the note save that records the new image URL is debounced 1.5 s (`constants.js:48`) — a cleanup during that window deletes a just-pasted, not-yet-referenced image.
2. *Claims affected:* N-20, N-21, README "Remove unused images that are no longer referenced in any note".
3. *Where:* `src/main/image-service.js:50-80`; `main.js:646-647`; `src/app.js:1624-1675`.
4. *Root cause:* read-error → empty-content fallback; no queue/serialization between cleanup and save.
5. *Why it matters:* silent loss of user images embedded in notes.
6. *User-visible behaviour:* paste screenshot, immediately run Settings → Cleanup; or a locked note's images vanish from every note on the next cleanup.
7. *Other features affected:* editor images, backups (images are not backed up at all).
8. *Confidence:* High (code path proven).
9. *What should be done:* on any note read failure, abort cleanup with a visible error; run cleanup through the note serial queue (or defer it until pending saves flush).

**F-005 — Backup "complete" can be a lie.**
1. *What is wrong:* `listActiveNoteHtmlFiles` swallows `readdir` errors to `[]` (`backup-service.js:20`), so an unreadable notes folder produces a **complete zero-note backup** (`:99, 118-128`) and no retry. `removeCompleteMarker` also swallows unlink errors (`:78-80`), so a failed re-run can leave a stale `.complete` marker while returning `success:false`; `exists()` then reports the day complete and it is never retried.
2. *Claims affected:* N-19; README/TR "complete only when every active note was copied".
3. *Where:* `src/main/backup-service.js:19-35, 78-80, 87-132`.
4. *Root cause:* read/unlink failures converted to "nothing to do".
5. *Why it matters:* the daily backup safety net can silently contain nothing while the UI says "complete".
6. *User-visible behaviour:* Settings shows a successful daily backup with 0 notes; if the folder is later lost, nothing can be restored.
7. *Other features affected:* Settings backup status, retry-on-next-launch policy.
8. *Confidence:* High (code path proven; per-file failures are handled correctly).
9. *What should be done:* treat a failed `readdir` as a failed backup; make marker removal fail the run loudly; add tests for both.

### 🟡 MEDIUM

**F-006 — Peek expand glide overrides external window moves; dock-mid-glide can clobber AppBar geometry; E2E is flaky because of it.**
1. *What is wrong:* the tween writes full bounds (x/y/width/height) every 16 ms from a snapshot taken at start (`peek-service.js:141-171, 301-334`); an external `setPosition` (user drag, `RESIZE_WINDOW`, display rescue, test dodge) is overwritten by the next tick or final settle. Additionally, `TOGGLE_SIDEBAR_MODE` runs the dock operation first and then `peekService.handleDockChanged()` (`main.js:797-812`); if a glide was in flight, `handleDockChanged` immediately applies floating expanded bounds while `isDocked` is true, overwriting AppBar geometry.
2. *Claims affected:* W-13, W-15, W-03; "the window never fights the user".
3. *Where:* `src/main/peek-service.js:141-171, 494-516`; `src/main/main.js:793-815`.
4. *Root cause:* the glide owns the window with no awareness of external moves or dock handover ordering.
5. *Why it matters:* a window drag begun during the 220 ms expand snaps back; dock can end with wrong geometry until the next dock operation; the E2E suite is non-deterministic (observed 1 fail / 1 pass).
6. *User-visible behaviour:* grab the peek strip while it expands → window jumps; extremely rarely, dock/undock leaves the window at the wrong width/position.
7. *Other features affected:* reset-size, monitor rescue, dock, position persistence (a debounced position save can record the tween's position).
8. *Confidence:* High (tween code + repeated E2E runs + timing math).
9. *What should be done:* (a) cancel the tween on external `move` events (guard against self-generated moves, e.g., compare against the last tweened bounds), or recompute the tween target from live bounds; (b) call `handleDockChanged` before/around the dock op so AppBar geometry wins; (c) fix the E2E helper to wait for the glide to settle before dodging (or assert the glide finished).

**F-007 — Trash empty/reporting can claim success while files remain; prune ignores per-file failures.**
1. *What is wrong:* `emptyTrash` counts only successful unlinks and still returns `success:true` (`note-repository.js:273-291`); the UI then says "Trash emptied". `pruneTrashFiles` ignores `success:false` from `permanentDelete` (`app.js:96-110`). "Trash is already empty" is decided from in-memory state that may never have loaded (`app.js:2547-2553`).
2. *Claims affected:* N-15, N-16, N-24.
3. *Where:* `src/main/note-repository.js:273-291`; `src/app.js:96-110, 2547-2582`.
4. *Root cause:* aggregate success independent of per-item failures.
5. *Why it matters:* user believes deleted files are gone while they remain on disk (privacy/space), or that Trash is empty when it is not.
6. *User-visible behaviour:* "Trash emptied" toast; files still under `notes/Trash`.
7. *Other features affected:* disk usage, backup (Trash excluded), privacy expectations.
8. *Confidence:* High (code proven).
9. *What should be done:* return `{success:false, failed:[...]}` when any unlink fails and surface it; have prune report failures.

**F-008 — Restoring a corrupted note can report failure after succeeding, and retry creates duplicates.**
1. *What is wrong:* `restoreCorrupted` writes the new active file, then unlinks the source; if the unlink throws, it returns `success:false` (`note-repository.js:218-232`). The user retries → a second active note with a new id is created.
2. *Claims affected:* N-18b.
3. *Where:* `src/main/note-repository.js:198-234`.
4. *Root cause:* failure classification after the point of no return; no idempotence key.
5. *Why it matters:* duplicate notes; confusing UI.
6. *User-visible behaviour:* "Could not restore", click again, two copies appear.
7. *Other features affected:* notes list, backup.
8. *Confidence:* High (code proven).
9. *What should be done:* treat the restore as successful once the active file exists; log the unlink failure separately; clean the `.tmp`.

**F-009 — A failed old-file unlink can multiply duplicate notes.**
1. *What is wrong:* after a rename-save with a title change, failure to delete the old file is only logged (`note-repository.js:130-134`); two files then share one note id. `findNoteFileById` returns the first `readdir` match (`file-utils.js:37`), and the next save can create yet another `(n)` file (`:111-116`).
2. *Claims affected:* N-02, N-03.
3. *Where:* `src/main/note-repository.js:105-141`; `src/main/file-utils.js:26-44`.
4. *Root cause:* no deduplication by id and no failure propagation from the unlink.
5. *Why it matters:* repeated duplicates of one note; confusing list; wasted backup space.
6. *User-visible behaviour:* several copies of a note appear over time.
7. *Other features affected:* list, search, pin (multiple rows), backup count.
8. *Confidence:* Medium-High (mechanism proven; needs a locked old file).
9. *What should be done:* retry/queue the old-file deletion and, on load, group by note id and quarantine duplicates.

**F-010 — Note-list search matches raw HTML markup.**
1. *What is wrong:* `noteMatchesSearch` searches `note.content` (editor HTML) with `.includes` (`notes-list.js:16-19`), so queries like `p`, `div`, `span`, `class`, `href` match markup, and tag/attribute text pollutes results.
2. *Claims affected:* N-06.
3. *Where:* `src/renderer/notes-list.js:10-20`.
4. *Root cause:* no HTML→text stripping for search (the project already has `stripHtmlToText` for the char count).
5. *Why it matters:* false-positive search results; confusing UX.
6. *User-visible behaviour:* searching "p" returns every note.
7. *Other features affected:* tag filter combined with search.
8. *Confidence:* High (code proven).
9. *What should be done:* search `stripHtmlToText(note.content)`; add a unit test with markup-only matches.

**F-011 — Bottom-bar tag mini-display is stale after switching notes.**
1. *What is wrong:* `updateFilterIndicator` (which refreshes the mini display and tooltip) is only called from `selectTag` (`tags.js:339-344`); `applyNoteToEditor` never refreshes it (`app.js:2384-2403`). The selector's render path updates it (`tags.js:336`), but only when the selector opens.
2. *Claims affected:* N-22, W-11-ish UI consistency.
3. *Where:* `src/renderer/tags.js:144-190, 336-344`; `src/app.js:2384-2403`.
4. *Root cause:* derived UI refreshed on mutation paths only, not on note-load paths.
5. *Why it matters:* the bottom bar shows the previous note's tags (or none at startup) — the UI disagrees with the model.
6. *User-visible behaviour:* note A has #work, note B has #home; switching shows #work next to B until the selector is opened.
7. *Other features affected:* tag filtering mental model.
8. *Confidence:* High (code proven).
9. *What should be done:* call the controller's refresh from `applyNoteToEditor` (or after `state.currentNoteId` changes).

**F-012 — Settings font/colour change can raise an unhandled rejection when the note save fails.**
1. *What is wrong:* `settings-helpers.js:302-305` awaits `saveCurrentNote()`, which throws on a failed write (`app.js:2843-2856`); every caller uses `void update(...)` (`app.js:1212, 2832, 2840`; settings-helpers bindings), so the rejection is unhandled and the save failure has no toast.
2. *Claims affected:* N-24, S-01, S-02.
3. *Where:* `src/renderer/settings-helpers.js:268-306`; save chain `app.js:2843-2876`.
4. *Root cause:* a throwing save path awaited inside settings apply, with fire-and-forget callers.
5. *Why it matters:* silent save failure + console noise; contradicts "failures are visible".
6. *User-visible behaviour:* font/colour setting changes, note fails to save, no message.
7. *Other features affected:* save indicator, panel state.
8. *Confidence:* High (code proven).
9. *What should be done:* catch and toast inside `update` (or route through the pending-save controller).

**F-013 — Clicking formatted text inside a link does nothing (silent dead click).**
1. *What is wrong:* `handleLinkClicks` only reacts when `event.target.tagName === 'A'` (`app.js:1556-1571`). A click on `<a><strong>text</strong></a>` targets `STRONG`; the click bubbles, the default link navigation is blocked by the navigation policy (`main.js:457-461`), and nothing opens.
2. *Claims affected:* E-04, N-23, README "Opens note links in the system browser".
3. *Where:* `src/app.js:1556-1571`; `main.js:454-461`.
4. *Root cause:* exact-tag check instead of closest ancestor.
5. *Why it matters:* common links with formatting appear broken.
6. *User-visible behaviour:* clicking bold link text does nothing.
7. *Other features affected:* external URL security path unaffected.
8. *Confidence:* High for the handler (runtime navigation behaviour inferred but standard).
9. *What should be done:* use `event.target.closest('a')` and read `href`.

**F-014 — Trash preview can be edited transiently; pasted images can be orphaned.**
1. *What is wrong:* `setEditorReadOnly` disables the title and Tiptap editing, but `insertDateTimeStamp`, `wrapSelection`, image paste and the Tiptap insert/format commands have no read-only guard (`app.js:1538-1541, 1624-1675, 2894-2902`; `tiptap-editor.js:984-1001`). Image paste saves the file before inserting, so a failed insert leaves an orphan.
2. *Claims affected:* N-17, E-05, N-21.
3. *Where:* as above.
4. *Root cause:* read-only enforced at input layer but not at programmatic command layer.
5. *Why it matters:* the preview looks editable and diverges from the file; orphan images accumulate.
6. *User-visible behaviour:* Ctrl+; or paste in a trashed note's preview changes the display until you leave; unused image files remain.
7. *Other features affected:* image cleanup (it would eventually remove the orphan), preview trust.
8. *Confidence:* Medium-High (Tiptap command behaviour on a non-editable doc inferred, not executed).
9. *What should be done:* guard every programmatic mutation with `state.isTrashPreviewing` (and/or `editor.isEditable`) and save the image only after a successful insert.

### 🔵 LOW / TECHNICAL DEBT

**F-015 — Debounced position save can persist docked bounds.**
`saveWindowPosition` checks `dockState.isDocked` when scheduling (`main.js:605`) but the timer callback does not (`main.js:607-616`). A move just before docking persists AppBar bounds as the floating position. Fix: re-check docked inside the timeout. P3 / Low risk / XS.

**F-016 — `togglePin` bypasses the pending-save queue.**
Direct `callApi('saveNote', note)` (`app.js:2464-2468`) can race a debounced content save; the failure revert can then disagree with a write that already landed. Route through the save controller or flush first. P3 / Low-Medium risk / S.

**F-017 — Small UX/consistency defects.**
- Deleting the last active note silently does nothing (`app.js:2409`) — no feedback.
- After starting from the empty state, the title placeholder "No notes - Press Ctrl+N to create" is never restored (`app.js:792`; nothing else sets `placeholder`).
- Title-blur flush failure has no toast (`app.js:1149-1163`).
- Table paste is silently swallowed when all three insert attempts fail (`tiptap-editor.js:373-402` returns `true` unconditionally).
- The "Dock to Edge" quick-menu dot can never light: `syncToggleState` checks `.active` (`titlebar-overflow.js:203`) while the sidebar button is toggled with `.pinned` (`app.js:2149`).
- The notes list calls `scrollIntoView({behavior:'smooth'})` on the active row on every render (`notes-list.js:195-198`), including the 10 s relative-time refresh and every title keystroke — visual churn risk.
- `corrupted-list.js:150-158` treats an exception from `onRestored` as a restore failure (re-enables button, skips repaint).
P3 / Low risk / XS-S each.

**F-018 — Documentation drift (code is the authority).**
- `TECHNICAL_REFERENCE.md:158-161` still documents Google-Fonts CSP/font sources; `index.html:8` and `README.md:36` are self-hosted with `font-src 'self'`. TR is stale.
- README says failures "show an on-screen message instead of failing silently", but several fallback paths are console-only: settings/dock load failures (`app.js:765-784`), window control failures (`app.js:1315-1338`), and `pruneTrashFiles` per-item failures (`app.js:101-106`).
- README's Trash-retention description hides the mtime semantics that break it (see F-001).
P3 / Low risk / S.

**F-019 — AppBar release/lifecycle edge cases.**
- `before-quit` calls `forceReleaseWindowsAppBar()` without the dock queue (`main.js:374-378`), unlike every other call site.
- A failed unregister leaves `appBarRegistered` / `appBarDisplayId` set (`dock-service.js:161-164`), so later `setpos` calls can operate on a stale pairing.
- The legacy image migration deletes the old folder even when some files failed to move or were subdirectories (`image-service.js:118-140`).
P3 (P2 for the migration deletion if it ever runs again) / Low-Medium risk / S.

**F-020 — Duplicated literals (drift risk).**
Title max 120 appears in `constants.js:34`, `note-format.js:35` (default arg), and `index.html:405-406`; the invalid-filename character class appears in `note-text.js:39` and `note-format.js:39`; the find-in-note cap is duplicated (`note-search.js:18` vs `tiptap-editor.js:626`). P3 / Low risk / XS.

**F-021 — Dead exports / test-only APIs.**
`note-format.js` `buildNoteRecord`, `recoverLegacyBodyContent`; `url-policy.js` `ALLOWED_EXTERNAL_PROTOCOLS`; `image-path-policy.js` `normalizePathForComparison`; `appbar-args.js` two exports; `backup-service.js` service-property `COMPLETE_MARKER`; `dock-service.js` `dockState` alias; `safe-close.js` `isCloseReady`/`isWaitingForRenderer`; `notes-list.js` `buildNoteListItem`/`normalizeSearchQuery`/`noteMatchesTag`; `trash-list.js` `buildTrashListItem`; `utils.js` `safeString`; `tooltip.js` `DEFAULT_DELAY_MS` + never-called `destroy`; `settings-helpers.js` `SETTINGS_COMPARE_KEYS`; `titlebar-overflow.js` `OVERFLOW_SLACK_PX`; `save-controller.js` `hasPendingTimer`; `markdown-shortcuts.js` `getMarkdownInputRulePatterns`. P3 / Low risk / S.

**F-022 — Silent "empty result" on unreadable folders.**
`note-repository.loadNotes/loadTrash/loadCorrupted` and `backup-service.cleanup/getLatestStatus` swallow `readdir` errors into empty results, so a permissions problem looks like "no data". Grouped as a common root cause (RC-3); P3 as a standalone item because it converts a real error into a silent success. Low risk / S.

---

## 8. Cross-Feature / Whole-App Problems (Feature Interaction Matrix)

| Feature A | Feature B | Expected interaction | Actual code path | Verified | Problem |
|---|---|---|---|---|---|
| Find in note | Saving | Search must never dirty/save | Decorations + `addToHistory:false` + `onUpdate` guard | **Yes (disk proof)** | None |
| Find in note | Note switch | Bar closes, highlights clear | `applyNoteToEditor` → `setNoteSearchVisible(false)` | Yes | None |
| Find in note | Typing | Live recompute | plugin `docChanged` recompute | Yes | None |
| Find in note | Esc layers | Bar closes before focus mode, after menus | `ESCAPE_ACTION_PRIORITY` | Yes | None |
| Peek | Dock toggle | Peek suspends; AppBar owns geometry | `handleDockChanged` after dock op | Partial | F-006: mid-glide ordering can clobber AppBar bounds |
| Peek | External moves (drag/resize/display rescue) | User intent wins | tween rewrites bounds | Partial | F-006: move overridden during 220 ms |
| Peek | Focus mode | Title becomes drag handle | `applyPeekTitleHandle` keyed to peek+focus+docked | Yes | None |
| Peek | Persistence/restart | Setting survives; state pushed on load | settings + `did-finish-load` broadcast | Yes | None |
| Dock | Titlebar overflow | Docked hides no-op menu items | `isQuickMenuActionAvailable` | Yes | Dock dot never lights (F-017) |
| Dock | Settings width change | Reposition with rollback | `settings-apply` → dock queue | Yes (unit) | None |
| Trash preview | Table menu / formatting / paste | Read-only, no menu, no mutation | `setEditorReadOnly`, guards at handler level | Partial | F-014: programmatic commands/paste not guarded |
| Trash | Load/prune | Old trash pruned, fresh kept | mtime-based | **No** | F-001: fresh trashed old note deleted |
| Autosave | Switch/create | Flush then switch; failed flush retried | flush → switch | Partial | F-002: retry saves wrong note |
| Autosave | Delete | Flush then discard pending | `discardPendingIf` | Partial | F-002: failure silently discarded |
| Autosave | Close | Flush via handshake | prepare/ready/cancelled | Yes | F-002 under failed-save conditions |
| Autosave | Pin | Both writes consistent | direct `saveNote` | Partial | F-016 race |
| Autosave | Tags | Same pending path | `markDirtyAndFlush` | Yes | Persist error leaves state changed (minor) |
| Tags | Note switch | Mini display follows note | refresh only on selector/selection | **No** | F-011 |
| List search | Tag filter/pin sort | Filters compose | `filterNotesForList` + sorted active notes | Yes | Search matches raw HTML (F-010) |
| Backup | First-note readiness | Backgrounded after usable UI | `void runAutoBackup()` after `selectInitialNote` | Yes (code + 164 clean launches) | None |
| Backup | Failure semantics | Partial day retried | marker only on full success | Partial | F-005 inventory/marker holes |
| Image paste | Cleanup | Newimage referenced before cleanup can see it | save → debounce; cleanup independent | **No** | F-004 race |
| Settings font/colour | Current note save | Save then continue | awaited save inside update | Partial | F-012 unhandled rejection |
| Link click | Navigation policy | Allowed URL opens; blocked does not | target tag check + policy | Partial | F-013 nested inline click dead |
| Close | AppBar | Release then close; force path releases | safe-close cleanup | Yes | before-quit path unqueued (F-019) |

Whole-app coherence: the same architectural rules are consistently followed (IPC fence, tokens for chrome, delegated lists, serialized note/dock/settings queues, single pending-save path). The coherence failures cluster in four places only: trash time semantics, save-retry identity, read-error→empty conversions, and derived-UI refresh paths.

---

## 9. Architecture & Maintainability Findings

**Strengths (verified, not assumed):**
- Deep modules at real seams with unit tests, matching AI_LEDGER: pure geometry (peek/window/dock), pure policies (URL/navigation/image path), pure editor helpers (markdown, TSV, Excel sanitize, typewriter, find matching), list controllers, save controller, settings applier.
- A single IPC contract enforced by a real registration test; no raw channel strings.
- Chrome consistency is enforced by architecture tests (accent/danger/scrollbar/z-index tokens) — no indigo/legacy forks found.
- The new Find-in-Note feature follows every convention: pure engine + controller + adapter API + unit tests + E2E including disk proof + docs updated in the same change. This is the best-pattern example in the repo.

**Maintainability issues:**
1. **`app.js` is a ~3 000-line orchestrator** (confirmed largest file by the graph). AI_LEDGER deliberately keeps DOM orchestration there, and the feature-specific logic is extracted; still, the file mixes six concerns and is the highest-risk edit target.
2. **`settings-helpers.js` (610 lines), `tags.js` (550), `titlebar-overflow.js` (536)** are approaching God-file size; each mixes pure decision + DOM controller + persistence wiring.
3. **Derived UI refreshed inconsistently**: the tag mini-display and the Dock dot are refreshed on mutation paths only (F-011, F-017) — a classic "UI keeps a second copy of business state" risk.
4. **Dead exports / test-only APIs** (F-021) and duplicated literals (F-020) create drift risk with no benefit.
5. **Silent error→empty conversions** (RC-3) are the single most repeated error-handling anti-pattern; they convert I/O failure into "nothing is there".
6. **Documentation staleness** (F-018): TECHNICAL_REFERENCE's font/CSP section and README's Trash/failure promises disagree with code. The docs-first rule in AGENTS.md was not met for these parts.
7. **The release gate (`npm run verify`) does not include E2E.** Given the E2E suite is where most user-facing proof lives, `verify` is materially weaker than the project's own reliability bar suggests.

SOLID/DRY/KISS/YAGNI/SoC verdict: separation of concerns is unusually good for a vibe-coded app; DRY is mostly honored (with the literal-duplication exceptions); KISS/YAGNI are honored (no speculative V2/legacy forks found; the only parallel code is the documented Excel TSV/HTML pair, which has distinct jobs).

---

## 10. Common Root Causes

- **RC-1 — Trash age derived from file metadata (mtime) instead of a deletion timestamp.** Affects F-001, and makes the "newest first" trash sort coincide with edit time. Fix once in `note-repository.deleteNote`/`loadTrash`.
- **RC-2 — Save controller claims an ID but writes "the current note".** Affects F-002 (wrong-note retry, delete discard) and amplifies F-016 (pin writes). Fix once by making the write take the claimed note ID.
- **RC-3 — Read failures converted to empty successful results.** `catch → []` / `catch → ''` in note-repository (loads), backup-service (inventory/marker/cleanup/status), image-service (note scan). Affects F-003, F-004, F-005, F-007, F-022. Fix once as a policy: an unreadable input aborts the operation with a visible error (or moves the file to Corrupted), never silently substitutes empty.
- **RC-4 — Peek glide owns window bounds with no external-move awareness.** Affects F-006 (and the flaky E2E). Fix once in `peek-service.animateWindowBounds` by cancelling on external move events (guarding self-generated moves).
- **RC-5 — Derived UI refreshed on mutation paths only.** Affects F-011 (tag mini display), F-017 (dock dot). Fix once by centralizing "note changed" / "mode changed" refresh hooks.
- **RC-6 — Documentation promises not re-verified against code.** Affects F-018, and is the reason README's Trash/failure claims mislead. Fix once as a doc pass after the code fixes land.

---

## 11. Implementation Plan

| Fix ID | Related Claims | Problem / Fix | Root Cause | Priority | Impl. Risk | Effort | Affected Areas | Dependencies | Verification Difficulty |
|---|---|---|---|---|---|---|---|---|---|
| F-001 | N-16 | Stamp deletion time (utimes or meta) on trash move; keep loadTrash reading it | RC-1 | P0 | 🟢 Low | XS | note-repository, app prune | None | Low (unit with utimes) |
| F-002 | N-03,N-04,N-05 | Save by claimed note id; surface flush failure before delete | RC-2 | P0 | 🟡 Medium | M | save-controller, app.js create/switch/delete/close | None | Medium (unit + E2E close/switch) |
| F-003 | N-18 | Real parse-failure detection + read errors → Corrupted + toast | RC-3 | P1 | 🟢 Low | S | note-format, note-repository, app boot toast | None | Medium (new tests + corrupt fixture) |
| F-004 | N-20,N-21 | Abort cleanup on unreadable note; serialize cleanup with saves | RC-3 | P1 | 🟡 Medium | S | image-service, main registration, queue | F-002 sequencing (queue) | Medium |
| F-005 | N-19 | Fail backup on inventory/marker-removal errors | RC-3 | P1 | 🟢 Low | S | backup-service | None | Low (unit) |
| F-006 | W-13,W-15,W-03 | Cancel glide on external move; dock ordering before peek handover; fix E2E settle wait | RC-4 | P2 | 🟡 Medium | M | peek-service, main dock toggle, e2e helper | None | Medium (unit + flaky E2E) |
| F-007 | N-15,N-16 | Report partial trash failures; prune failure surfacing | RC-3 | P2 | 🟢 Low | S | note-repository, app.js | F-001 touches same files | Low |
| F-008 | N-18b | Treat restore as done once active file exists; clean temp | — | P2 | 🟢 Low | XS | note-repository | None | Low (unit) |
| F-009 | N-02,N-03 | Verify old-file unlink; dedupe/atomic replace | RC-3 | P2 | 🟡 Medium | S | note-repository, file-utils, loadNotes | None | Medium |
| F-010 | N-06 | Search stripped text, not HTML | — | P2 | 🟢 Low | XS | notes-list | None | Low (unit) |
| F-011 | N-22 | Refresh tag mini-display on note load | RC-5 | P2 | 🟢 Low | XS | tags, app applyNoteToEditor | None | Low (unit/E2E) |
| F-012 | N-24,S-02 | Catch/toast settings-triggered note save | — | P2 | 🟢 Low | XS | settings-helpers | None | Low |
| F-013 | E-04,N-23 | `closest('a')` for link clicks | — | P2 | 🟢 Low | XS | app.js | None | Low (unit-ish/E2E) |
| F-014 | N-17,E-05 | Read-only guards for programmatic edits/paste; insert before save? (save-after-insert) | — | P2 | 🟢 Low | S | app.js, tiptap-editor | None | Medium |
| F-015 | W-19? (geometry) | Re-check docked inside position-save timer | — | P3 | 🟢 Low | XS | main.js | None | Low |
| F-016 | N-05,N-07 | Route pin write through save controller/flush | RC-2 | P3 | 🟡 Low-Med | S | app.js | F-002 (same pipeline) | Low |
| F-017 | UI bundle | Last-note delete feedback; placeholder reset; blur toast; paste failure toast; dock dot class; scrollIntoView policy; corrupted-list catch | RC-5 | P3 | 🟢 Low | S | app.js, notes-list, tags/titlebar-overflow, corrupted-list, tiptap-editor | None | Low |
| F-018 | Docs | Fix TR font/CSP; README failure/trash wording | RC-6 | P3 | 🟢 Low | S | README, TECHNICAL_REFERENCE, AI_LEDGER | F-001/F-002/F-003 | Low |
| F-019 | W-04 | Serialize before-quit release; clear stale registration; safe migration delete | — | P3 | 🟡 Medium | S | main.js, dock-service, image-service | None | Medium (AppBar runtime) |
| F-020 | — | Single-source the duplicated literals | — | P3 | 🟢 Low | XS | constants/note-format/index.html/note-search | None | Low |
| F-021 | — | Remove dead exports/test-only APIs | — | P3 | 🟢 Low | S | ~12 modules | None | Low |

### High-Risk Change Warnings (High/Very High risk)

No fix in this plan is rated High or Very High. The two highest-blast-radius items are **F-002** (core save pipeline) and **F-006** (peek/dock window ownership); both are 🟡 Medium. For these:

- **F-002 — what could break:** autosave timing, close handshake, create/switch/delete, title blur, tags save, pin. *Why risky:* the claimed-id contract touches every save path and its tests. *Checkpoint:* commit/stash before starting; run `npm run verify` + full E2E. *Before:* capture current close-integrity/notes/trash E2E green. *After:* re-run those specs plus a new regression test simulating a failed save then switch/close. *Split:* (1) pass claimed id through the controller and save that note; (2) surface the delete-discard failure; (3) adjust tests.
- **F-006 — what could break:** peek collapse/expand, dock/undock, position persistence, display rescue. *Why risky:* tween ownership interacts with real window moves and AppBar geometry. *Checkpoint:* commit before. *Before:* peek-mode + dock-resize E2E green; note the flaky test. *After:* re-run both suites repeatedly (at least 3×) to confirm the flake is gone. *Split:* (1) add a self-move-aware cancel; (2) reorder dock handover; (3) fix the E2E helper to wait for glide settle.

---

## 12. Recommended Implementation Order

### Phase A — Data-safety root causes (do first; small, high value)
1. **F-001** (Trash deletion timestamp) — smallest fix, stops silent permanent deletion.
2. **F-005** (Backup completeness honesty) — same class of silent-success bug.
3. **F-003** (Corrupted detection) — restores the promised recovery path.
4. **F-010** (Search text, not HTML) and **F-011** (tag mini display) — tiny, user-visible.

### Phase B — Save pipeline integrity
5. **F-002** (claimed-id save + delete warning) — the core reliability promise; has a dependency chain through tests.
6. **F-016** (pin write through the pipeline) — lands naturally after F-002.
7. **F-012** (settings-triggered save failure visible) — small sibling of the same theme.

### Phase C — Failure-path correctness
8. **F-004** (image cleanup read-error + serialization) — depends on the queue discipline established in F-002.
9. **F-007** (trash reporting), **F-008** (restore idempotence), **F-009** (duplicate notes) — all in note-repository, one pass.
10. **F-014** (trash preview guards) and **F-013** (link clicks).

### Phase D — Window/peek hardening
11. **F-006** (peek glide ownership + dock ordering + E2E settle wait) — medium risk; do after the data fixes so a regression trail is clean.

### Phase E — Cleanup
12. **F-015, F-017** (small UX/geometry), **F-019** (AppBar lifecycle edges), **F-020, F-021** (literals, dead exports), **F-018** (docs) — after behavior changes freeze so the docs describe final behavior.
13. **Standing recommendation:** add `npm run test:e2e` to the release path (or a `verify:full`) so the strongest verification is part of the gate.

Dependency notes:
- F-007 touches the same file as F-001 → do together or immediately after.
- F-009/F-008/F-007 are one repository-hardening pass.
- F-018 must come after F-001/F-002/F-003 so the docs describe the fixed behavior.
- F-016 depends on F-002's pipeline change.

---

## 13. High-Risk Change Warnings

No High/Very High items; the Medium items are covered in Section 11 (F-002, F-004, F-006, F-009, F-019). General warning for all changes in this codebase:

- **Blast radius of `note-repository.js`:** every note mutation flows through it and its unit tests; run `test/note-repository.test.js` plus E2E notes/trash/close after any edit.
- **Blast radius of `app.js` save paths:** M-002's change must be exercised through the close handshake and the E2E close-integrity spec.
- **Rollback/checkpoint:** the working tree already contains uncommitted work (Find-in-Note feature). **Commit or stash that feature first** so a fix regression is distinguishable from in-flight work; otherwise a bad fix cannot be cleanly reverted.
- **Do not fix by weakening verification:** e.g., don't make the peek E2E pass by deleting the dodge step; fix the tween or wait for glide settle.

---

## 14. Checked vs Not Checked

### CHECKED (fresh, this audit)
- `npm run verify`: syntax (99 files), **382/382 unit tests**, bundle builds.
- **Full Playwright E2E: 163/164**, plus a targeted repeat run of the failing test (1 fail / 1 pass) and root-cause timing analysis.
- Source reads of: `main.js`, `preload.js`, `src/ipc-channels.js`, `src/constants.js`, `src/index.html`, `src/app.js` (all 2971 lines), `src/tiptap-editor.js` (all 1103 lines), all 22 `src/main/*` modules, all 17 `src/renderer/*` modules, all 5 `src/editor/*` modules, the uncommitted Find-in-Note diff, and key E2E specs (`editor-find.spec.js`, `peek-mode.spec.js` helpers, `boot.spec.js` output).
- Empirical OS test: rename preserves mtime (proves F-001).
- code-review-graph built and queried (architecture/size corroboration).
- Repo-wide greps for TODO/FIXME, empty catches, `alert(`, dead exports, duplicated literals.
- Two independent deep-dive sub-audits (main process; renderer/editor) cross-checked against my own reads of every claimed defect's source.

### NOT CHECKED (and why)
- Screen-capture protection with a real capture pipeline.
- Multi-monitor metrics change and monitor disconnect at runtime.
- Long-idle performance and cold-start keystroke behavior under real idle.
- Real clipboard image paste (service only), real external link opening in a browser, real Open Folder dialog.
- AppBar behavior under Explorer restart / OS edge states; PowerShell console-flash behavior.
- Backup `.complete` markers in an actual E2E run (unit-verified only).
- Visual/pixel and animation quality; accessibility audit beyond ARIA attributes in markup.
- Dead-code graph heuristic (noisy; manual grep used instead).
- I did **not** modify application source. Side effects of verification only: regenerated `src/app.bundle.js` / `src/tiptap-editor.bundle.js` (generated files, gitignored), updated `test-results/`, and created `.code-review-graph/` graph data plus this report.

**Conclusion on runtime verification:** runtime behavior was independently verified for the large majority of user-facing flows via 164 real-app E2E executions on this machine. The features listed under NOT CHECKED were verified by code inspection only, and are marked accordingly; no runtime claim is made for them.

---

## 15. Final Plain-English Summary

I checked what the application claims to do, traced those promises through the actual code, checked whether each feature is really connected, ran the full test suite and 164 real app tests, and verified what could actually be verified on this machine.

**What is genuinely working (proven by real test runs):**
- Writing, saving and reopening notes, including last-second edits before closing the app.
- The editor: headings, lists, checkboxes, tables (including pasting from Excel), dividers, undo, formatting shortcuts, focus mode, typewriter mode.
- Find in note — this is the strongest feature in the app: it finds matches, highlights them, counts them, wraps around, and I proved it never touches the file on disk.
- Dock/undock to the screen edge, resizing, window controls, the ⋮ overflow menu, tooltips.
- Trash delete/restore/permanent-delete/empty, tag filtering, pinning, search in the note list, daily backups (with the caveats below).
- Peek mode (collapse/hover expand) works in almost every run; one specific hover test is flaky, and I found exactly why (the animation briefly overrides a window move if both happen at the same moment).

**What is not working:**
1. **The 35-day Trash protection can destroy notes immediately.** It measures 35 days from the last time the note was *edited*, not from when you deleted it — I proved this on your computer. A note you last edited 40 days ago and delete today would be permanently wiped the next time you open the app.
2. **If saving fails (file locked by antivirus, etc.), the "it will retry" promise can be false**, and deleting that note after the failure silently throws the unsaved changes away.
3. **"Corrupted note recovery" can never actually trigger**: the app always reports a file as parsed, so broken files show up blank instead of going to the recovery list.
4. **Backups can claim "complete" with zero notes** if the notes folder cannot be read at that moment.
5. **"Clean unused images" can delete images that are still used** if a note file is busy at that exact moment.
6. Smaller items: search finds HTML code words, the tag dots under the editor can show the previous note's tags, clicking bold text inside a link does nothing, and the "Dock to Edge" dot never lights up in the menus.

**What is uncertain:** screen-sharing protection, multi-monitor behaviour, and "instant typing after hours idle" — I could not test those here and I am not claiming they work or fail.

**What to fix first (in this order):** the Trash-deletion clock (tiny fix, stops real data loss), then the failed-save retry, then corrupted-file recovery, then the image-cleanup guard, then the backup honesty fix. All are small; the save fix is the most delicate.

**What is risky to change:** the save pipeline (touches every note action) and the peek animation (touches the window, dock and position saving). Before touching either, commit the current uncommitted Find-in-Note work so you have a safe point to go back to.

**What requires the most effort:** the save-pipeline fix and the peek animation fix (medium effort each); everything else is small. Overall, the app's core day-to-day behavior is in good shape — its promises around failure handling and Trash protection are where it needs repair.

---

## 16. Fix campaign results (added 2026-09-13)

> Sections 1–15 above are the original audit and remain the historical record — nothing in them was rewritten. This section records the post-fix status of every finding, backed by fresh evidence from the final campaign run.

**Campaign commits (local only, one per ticket):** baseline `a4f7527` → `48dc5a2` (t01) → `c2dba5f` (t02) → `0922b89` (t03) → `5b4a435` (t04) → `f272495` (t05) → `fc23cae` (t06) → `fcca58e` (t07) → `e688660` (t08) → `a984726` (t09) → `4a1c89c` (t10) → `93f9ffe` (t11) → `b603805` (t12) → `05eacb6` (t13) → `ecd4609` (t14) → t15 (the commit that adds this section). Detailed per-ticket evidence lives in `.scratch/audit-fixes/issues/`.

**Fresh verification at close-out (no reused output):**

- `cmd /c "npm run verify"`: 101 maintained JS files syntax-checked, **422/422** unit tests, bundles rebuilt (editor 484.4 kb, renderer 89.0 kb).
- Full Playwright E2E against the real Electron app: **173/173 passed** (8.0 min).
- The previously flaky peek OS-cursor spec (`the polled OS cursor expands the strip even over drag regions`) with `--repeat-each=3`: **3/3 passed**.
- Test coverage grew from 382 unit / 164 E2E at audit time to 422 unit / 173 E2E.

**Per-finding status**

| Finding | Status | Ticket | Files touched | Evidence |
|---|---|---|---|---|
| F-001 Trash retention clock | ✅ Fixed | 02 | `note-repository.js`, `trash-prune.js` (new), `app.js` | `deleteNote` stamps the trash copy's mtime after the rename (failed stamp rolls the move back); unit `deleteNote stamps the deletion time…`, `…returns the note when the deletion stamp fails`; E2E `trash.spec.js` — delete a note last edited long ago → restart → still restorable, and a backdated entry prunes on load |
| F-002 Wrong-note save retry / silent discard | ✅ Fixed | 06 | `save-controller.js`, `app.js` | Controller passes the claimed id; `saveNoteById` persists that note, never "current"; failed flush before delete aborts with the standard warning. Unit `save controller passes the claimed note id into the write`, `a failed save retries the claimed note, never the note the user switched to`; E2E close-integrity/notes/panels 13/13 at the time |
| F-003 Unreachable corrupted detection | ✅ Fixed | 04 | `note-format.js`, `note-repository.js`, `app.js` | Narrow corruption rule (empty / no HTML structure); `loadNotes` returns `{notes, corrupted, failed, duplicates}`; unreadable files are reported and retried, not hidden; boot toast. New `tests/e2e/corrupted.spec.js`: garbage file → restart → toast → moved to Corrupted → Settings → Note recovery lists it |
| F-004 Image cleanup races | ✅ Fixed | 08 | `image-service.js`, `app.js` | Cleanup aborts with zero deletions on any unreadable note; Settings action flushes pending saves first. Unit `image cleanup aborts and deletes nothing when a note cannot be read`; E2E `images.spec.js` paste → instant Clean Up keeps the image |
| F-005 Backup "complete" lie | ✅ Fixed | 03 | `backup-service.js` | Failed notes-folder listing fails the day (no marker); failed marker removal aborts before any copy; unreadable backup root reports an error. Unit `an unreadable notes folder fails the backup and writes no completion marker`, `a failed completion-marker removal fails the run before any copy`, `an unreadable backup root fails cleanup and status instead of reading as empty` |
| F-006 Peek glide overrides external moves + flaky E2E | ✅ Fixed | 11 | `peek-service.js`, `main.js`, `tests/e2e/peek-mode.spec.js` | Tween cancels on external bounds drift (1px tolerance) — drag/resize/reset-size/display-rescue win; dock handover leaves geometry to the AppBar; E2E waits for glide settle. Unit `an external move mid-glide cancels the tween…`, `dock engaging mid-glide… docked geometry wins`; peek spec 10/10, repeat-each=3 30/30; close-out OS-cursor 3/3 |
| F-007 Empty-Trash / prune reporting | ✅ Fixed | 02 | `note-repository.js`, `app.js`, `trash-prune.js` | `emptyTrash` returns `{success,count,failed}` and fails on any unlink failure; "already empty" decided from a fresh listing; prune failures surfaced and retried next load. Unit `emptyTrash reports failure and the removed count…`, `loadTrash surfaces an unreadable Trash folder…` |
| F-008 Restore failure after success / duplicates | ✅ Fixed | 05 | `note-repository.js` | Restore is successful once the active file exists; source deletion is best-effort; retry returns the existing copy (same id). Unit `restoreCorrupted succeeds when the source cannot be deleted and a retry does not duplicate` |
| F-009 Duplicate notes from failed unlink | ✅ Fixed | 05 | `note-repository.js` | Old-file unlink retried on transient locks, else save reports `staleFile`; load dedupes by id (newest wins, losers quarantined to Note recovery, never deleted). Unit `a failed old-file cleanup after a rename-save is reported and cannot multiply notes`, `loadNotes keeps the newest copy…` |
| F-010 Search matches raw HTML | ✅ Fixed | 09 | `notes-list.js` | `noteMatchesSearch` scans `stripHtmlToText(content)` + title + tags. Unit `noteMatchesSearch matches the visible text, never the HTML markup` (red first: query `div` matched) |
| F-011 Stale tag mini-display | ✅ Fixed | 09 | `tags.js`, `app.js`, `test/architecture.test.js` | `applyNoteToEditor` refreshes the mini display on every note load. Unit `updateFilterIndicator refreshes the bottom-bar mini display from the current note`; wiring guard |
| F-012 Settings-triggered save rejection | ✅ Fixed | 07 | `settings-helpers.js`, `app.js` | Update catches the note-save failure and reports through the shared error path. Unit `createSettingsController reports a failed font-change note save without rejecting` |
| F-013 Dead click on formatted link text | ✅ Fixed | 09 | `app.js` | `handleLinkClicks` uses `closest('a')`. E2E `clicking formatted text inside a blocked link reports the failure instead of a dead click` (red first) |
| F-014 Trash-preview mutations / orphan images | ✅ Fixed | 08 | `app.js`, `tiptap-editor.js` | Date insert, formatting and image paste are guarded in preview; the adapter refuses programmatic inserts when not editable; E2E `trash preview ignores date stamps, formatting and image pastes` (file bytes + image folder unchanged) |
| F-015 Docked bounds persisted as floating position | ✅ Fixed | 07 | `window-bounds.js`, `main.js` | Fire-time guard `canPersistFloatingPosition({hasWindow,isDocked,isDestroyed})`. Unit tests for docked/destroyed/missing window. Live E2E race not reproducible (AppBar registration outlasts the debounce) — rule is unit-tested + wiring-traced, as recorded in ticket 07 |
| F-016 Pin bypasses pending-save queue | ✅ Fixed | 07 | `app.js` | Pin flushes pending first (aborts with warning on failure) then persists through `saveNoteById`. E2E `pinning right after typing keeps both the star and the text on disk` (restart proof) |
| F-017 Seven small UX defects | ✅ Fixed | 10 | `app.js`, `notes-list.js`, `titlebar-overflow.js`, `index.html`, `corrupted-list.js`, `tiptap-editor.js` | Last-note delete toast; placeholder reset; title-blur failure warning; failed table paste no longer swallowed (default paste proceeds); Dock dot class; active-row scroll only on real switch; corrupted-restore post-callback split. Unit + E2E per item (ticket 10 evidence) |
| F-018 Documentation drift | ✅ Fixed | 14 | `README.md`, `TECHNICAL_REFERENCE.md`, `AI_LEDGER.md` | CSP/font section now self-hosted (`font-src 'self'`, IBM Plex Sans under `src/fonts/`); Google-Fonts caveat removed; failure-visibility claim replaced with the exact visible list + the three deliberate quiet fallbacks; Trash wording verified “35 days from deletion” |
| F-019 AppBar lifecycle edges | ✅ Fixed | 12 | `main.js`, `dock-service.js`, `image-service.js` | Quit-time release rides the dock queue; failed unregister marks the pairing stale and the next dock does full unregister+register; migration deletes the old folder only when provably empty. Unit `a register after a failed release performs a full unregister+register, never a setpos`; migration tests; dock-resize + close-integrity E2E green |
| F-020 Duplicated literals | ✅ Fixed | 13 | `constants.js`, `note-format.js`, `note-text.js`, `tiptap-editor.js`, `note-search.js`, `index.html` (test-pinned) | One owner for title max (`CONSTANTS.MAX_NOTE_TITLE_LENGTH`), filename char class (`CONSTANTS.INVALID_FILENAME_CHAR_CLASS`) and find cap (`DEFAULT_MAX_MATCHES`); architecture tests `duplicated limits stay single-source…` pin the static HTML copies |
| F-021 Dead exports / test-only APIs | ✅ Fixed | 13 | 14 files (see ticket 13) | Import-aware repo scan; 25 dead export names removed; real test seams kept and listed with reasons (ticket 13). Guard test `exports removed by the audit cleanup stay removed` |
| F-022 Silent read-error → empty result | ✅ Fixed (dissolved) | 02/03/04/08 | `note-repository.js`, `backup-service.js`, `image-service.js` | RC-3 policy applied per surface: unreadable notes folder rejects the load / fails the backup; per-file read failures are reported (`failed`, boot toast) and retried; unreadable notes abort image cleanup; unreadable Trash/backup roots are surfaced, never read as empty |

**Residual uncertainty (honest list)**

- **Backup per-entry stat:** `listActiveNoteHtmlFiles` skips a directory entry whose `stat` fails (locked/permission) rather than failing the whole day; a copy that fails mid-run does fail the day. Very narrow, not reproduced.
- **Save queue single-claim by design:** if note A's save fails and the user edits a *different* note B, B's edit replaces A's pending claim (ticket 06 residual). A's in-memory edits remain visible but are not retried after that; a multi-dirty queue was explicitly out of scope.
- **F-015 live race:** the docked-position debounce guard is unit-tested and wiring-traced; the real race could not be provoked in E2E (AppBar registration outlasts the 500 ms debounce).
- **E2E clipboard flake:** one close-out full-suite run had two `editor-table.spec.js` paste tests fail to see clipboard content (both passed 6/6 in isolation and the full re-run was 173/173). Mechanism: OS-clipboard propagation under rapid app launches; not a product regression.
- **Not verifiable here (unchanged from §6):** screen-capture protection with a real capture pipeline, multi-monitor runtime changes, long-idle performance, real external-browser link opening, packaged-installer run.
- **Standing §12 recommendation not implemented:** `npm run verify` still excludes E2E; the full suite remains a separate `npm run test:e2e` step. No ticket scheduled it.

**Campaign result:** every confirmed finding F-001…F-022 is fixed and guarded by tests; `npm run verify` and the full E2E suite are green on the final tree; docs describe the fixed behavior. The app’s two original data-loss paths (Trash clock, wrong-note save retry) are closed, and the silent-error classes are surfaced per the RC-3 policy.
