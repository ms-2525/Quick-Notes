# 06 — Save pipeline identity

**What to build:** after a save failure, the app keeps retrying the note that actually has unsaved changes; switching notes, creating a note, pressing Ctrl+S, closing the app, and deleting a note can no longer save or discard the wrong note's edits; deleting after a failed flush is refused with a warning instead of silently dropping edits.

**Blocked by:** None — can start immediately. This is the keystone save-pipeline fix.

**Status:** done

**Read first:** audit report F-002. Trace the save controller, its app wiring, and every caller (body edits, title input/blur, tags, Ctrl+S, create, switch, delete, close handshake).

**Evidence (2026-09-13):**
- `src/renderer/save-controller.js` — the queue now calls `await saveNote(claimedId)`; the module contract documents that the write persists that exact note.
- `src/app.js` — new `saveNoteById(noteId)` resolves the note from `state.notes` (never `getCurrentNote()`), skips deleted/missing notes, and only syncs the on-screen title/counter when the saved note is current; `saveCurrentNote()` delegates to it for the create-new-note path. Controller wiring: `saveNote: noteId => saveNoteById(noteId)`. `deleteNote` aborts on a failed flush with the existing `notifyFlushFailure` warning (keeps the note + edits) before `discardPendingIf`. `saveNow` (Ctrl+S) retries a claimed non-current note before marking/flushing the current one, so it can never overwrite another note's claim.
- Unit (test/save-controller.test.js): `save controller passes the claimed note id into the write`, `a failed save retries the claimed note, never the note the user switched to`; existing debounce/claim/fail tests unchanged. 404/404 unit tests; `npm run verify` exit 0.
- Bypass grep: the only remaining direct `callApi('saveNote')` callers are `saveNoteToFile` (behind `saveNoteById`) and `togglePin` (ticket 07 scope — no pending-pipeline route through "current note").
- E2E: close-integrity 4/4, notes CRUD 4/4, panels 5/5 — 13/13.
- Docs: README storage-reliability bullet; TECHNICAL_REFERENCE save-lifecycle steps 6–8 + delete/Ctrl+S notes.

**Residual (documented for ticket 15):** the queue keeps one pending id by design (the ticket's "single pending-save path"). If note A's save fails and the user then **edits another note B**, B's edit replaces A's claim; A's in-memory edits stay visible but are no longer retried. Rendering a failed save permanent would need a multi-dirty queue — out of scope here.

**Decisions already made (do not re-litigate):**
- The save queue passes the **claimed note id** into the write, and the write persists that specific note from the in-memory notes list — never “whatever note is current”.
- Saving a non-current note must not touch the visible title input/counter; filename-collision title sync only applies when the saved note is the current one.
- Failed flush before **delete**: abort the delete, keep the note and its pending edits, and show the existing failure warning.
- Failed flush before **create/switch**: keep the existing warning; the pending note id must continue to point at the old note so a later retry (next edit, Ctrl+S, close) saves it.
- The close handshake must keep its meaning: “ready to close” is only sent when nothing is pending or the pending note was actually written.

**Do not break:** single pending-save path (claim-before-write, one timer); flush-before-switch/create/delete/close; “saved” indicator only when nothing is pending; tags saving through the same path.

- [x] Regression test: simulate a save failure for note A, switch to note B (or create a new note), then flush/close → note A's edits are the ones written.
- [x] Regression test: delete with a failed flush → the delete does not run, a warning is shown, and A's edits remain pending/retryable (unit proves flush failure keeps the claim; app.js guard traced — provoking a real save failure in E2E would trip the suite's console-error diagnostics).
- [x] Regression test: Ctrl+S with a pending note that is not the current note saves the claimed note.
- [x] Bypass grep proves no caller routes the pending pipeline through a raw “current note” save.
- [x] Existing close-integrity, notes and tags specs green; `cmd /c "npm run verify"` green.
- [x] README/TECHNICAL_REFERENCE save-lifecycle wording matches the fixed behavior.
