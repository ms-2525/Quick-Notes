# 10 — Small UX fixes

**What to build:** the seven small confirmed UX defects from the audit, each independently verifiable.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-017 (each item lists its location).

**Evidence (2026-09-13):**
- **1. Last-note delete feedback:** `deleteNote` (app.js) shows the info toast `Cannot delete the only note — create another note first.` instead of returning silently. E2E `notes.spec.js` → `deleting the only note keeps it and explains why` (red first: no `.notification`; green after; the row and the file are still there).
- **2. Title placeholder reset:** `DEFAULT_NOTE_TITLE_PLACEHOLDER` is captured from `index.html` at load (single source, no duplicated literal); `applyNoteToEditor` restores it on every note show (startup, switch, create, delete, restore, trash-preview return). E2E `notes.spec.js` → `the empty-state title hint yields to Note Title once a note exists` (red first: the hint stayed after `startNewNote`).
- **3. Failed title-blur flush is visible:** the blur handler now checks `flushPendingSave()` and calls the existing `notifyFlushFailure()` warning (same style as every other failed flush; no new toast widget). Wiring guard in `test/architecture.test.js`.
- **4. Table paste never silently swallowed — CHOSEN APPROACH: let the default paste proceed.** `insertTablePasteContent(editor, html, plain)` keeps the proven order (TSV grid → sanitized HTML → raw); `handleTablePaste` now claims the event (`preventDefault` + `stopPropagation`, return true) only after one strategy inserted. When every strategy fails it returns `false` without claiming the event, so ProseMirror's default paste runs and the clipboard content still lands visibly. Why this over a toast: zero new widget/message surface, no false error for a rare path, and all existing paste behavior is untouched — the structural test plus the 20 Excel/HTML paste E2E tests prove no regression.
- **5. Dock dot lights:** `isToggleTargetOn(target, item)` reads the state class each item declares (`data-toggle-class`, default `active`); both Dock items in `index.html` declare `pinned`, the class app.js really toggles on the sidebar button. Unit test (`isToggleTargetOn` incl. missing target/item) + wiring test (both items + `sidebarToggleBtn.classList.toggle('pinned', ...)`) in `test/titlebar-overflow.test.js`; focus-mode quick-menu E2E green.
- **6. Active-row scroll churn:** `createNotesListController` tracks `lastScrolledActiveId` and only calls `scrollIntoView` when the active note actually changed. Unit test with a fake DOM in `test/notes-list.test.js` (first paint scrolls once; two same-id re-renders add none; a real switch scrolls; a filtered-out active row never scrolls).
- **7. Corrupted restore semantics:** `restore()` splits the API outcome (throw or `success:false` → `onRestoreError` + button reset) from post-success work (`onRestored` + repaint): a throwing `onRestored` is logged with `console.warn`, never reported as a restore failure, the button stays disabled and the list still repaints. Unit test `a post-restore callback failure is not treated as a restore failure` in `test/corrupted-list.test.js` (plus the existing failure-path tests unchanged).
- **Commands:** `cmd /c "npm test"` → **415/415**; `cmd /c "npm run verify"` exit 0 (101 files syntax-checked, bundles rebuilt); E2E targeted: `notes`, `trash`, `focus-mode`, `editor-table` → **73 passed**, `corrupted`, `panels` → **6 passed**. Graph refreshed (`code-review-graph update`: 15 files, 707 nodes, 5602 edges).
- **Docs:** `TECHNICAL_REFERENCE.md` (notes-list scroll policy, corrupted-list restore split, titlebar-overflow toggle-dot class); `AI_LEDGER.md` (quick-menu toggle class, paste fallback).

**Decisions already made (do not re-litigate):**
1. Deleting the only active note shows an info toast explaining why it is not allowed (create another note first) instead of doing nothing.
2. The title placeholder returns to “Note Title” whenever a note is shown (the empty-state “No notes — press Ctrl+N” hint never lingers after a note exists).
3. A failed flush on title blur shows the same visible warning style used elsewhere for failed saves (do not introduce a new toast widget).
4. A table paste that fails every insert path must not be silent: allow the default paste to proceed or surface a visible message — pick the simplest approach that keeps all existing paste tests green and document the choice in the ticket report.
5. The quick-menu “Dock to Edge” dot reflects the real docked state of its button (match the class the app actually toggles), with a unit test.
6. The notes list auto-scrolls to the active row only when the active note actually changed — not on every re-render (relative-time refresh, title keystrokes, saves).
7. In the corrupted-recovery list, an exception thrown by the success callback is no longer treated as a restore failure (the file was already restored); separate the API call result from post-success callback errors.

**Do not break:** keyboard reachability and ARIA states of the affected controls; delegated list behavior; existing unit tests for the list controllers.

- [x] Each item has evidence: a unit test where feasible, otherwise E2E/behavioral evidence in the ticket report.
- [x] Item 4 documents which approach was chosen and why.
- [x] `cmd /c "npm run verify"` green; notes/trash/focus E2E specs green.
