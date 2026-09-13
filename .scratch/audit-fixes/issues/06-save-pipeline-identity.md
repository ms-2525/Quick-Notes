# 06 — Save pipeline identity

**What to build:** after a save failure, the app keeps retrying the note that actually has unsaved changes; switching notes, creating a note, pressing Ctrl+S, closing the app, and deleting a note can no longer save or discard the wrong note's edits; deleting after a failed flush is refused with a warning instead of silently dropping edits.

**Blocked by:** None — can start immediately. This is the keystone save-pipeline fix.

**Status:** ready-for-agent

**Read first:** audit report F-002. Trace the save controller, its app wiring, and every caller (body edits, title input/blur, tags, Ctrl+S, create, switch, delete, close handshake).

**Decisions already made (do not re-litigate):**
- The save queue passes the **claimed note id** into the write, and the write persists that specific note from the in-memory notes list — never “whatever note is current”.
- Saving a non-current note must not touch the visible title input/counter; filename-collision title sync only applies when the saved note is the current one.
- Failed flush before **delete**: abort the delete, keep the note and its pending edits, and show the existing failure warning.
- Failed flush before **create/switch**: keep the existing warning; the pending note id must continue to point at the old note so a later retry (next edit, Ctrl+S, close) saves it.
- The close handshake must keep its meaning: “ready to close” is only sent when nothing is pending or the pending note was actually written.

**Do not break:** single pending-save path (claim-before-write, one timer); flush-before-switch/create/delete/close; “saved” indicator only when nothing is pending; tags saving through the same path.

- [ ] Regression test: simulate a save failure for note A, switch to note B (or create a new note), then flush/close → note A's edits are the ones written.
- [ ] Regression test: delete with a failed flush → the delete does not run, a warning is shown, and A's edits remain pending/retryable.
- [ ] Regression test: Ctrl+S with a pending note that is not the current note saves the claimed note.
- [ ] Bypass grep proves no caller routes the pending pipeline through a raw “current note” save.
- [ ] Existing close-integrity, notes and tags specs green; `cmd /c "npm run verify"` green.
- [ ] README/TECHNICAL_REFERENCE save-lifecycle wording matches the fixed behavior.
