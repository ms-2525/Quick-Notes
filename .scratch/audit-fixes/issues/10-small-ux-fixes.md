# 10 — Small UX fixes

**What to build:** the seven small confirmed UX defects from the audit, each independently verifiable.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** audit report F-017 (each item lists its location).

**Decisions already made (do not re-litigate):**
1. Deleting the only active note shows an info toast explaining why it is not allowed (create another note first) instead of doing nothing.
2. The title placeholder returns to “Note Title” whenever a note is shown (the empty-state “No notes — press Ctrl+N” hint never lingers after a note exists).
3. A failed flush on title blur shows the same visible warning style used elsewhere for failed saves (do not introduce a new toast widget).
4. A table paste that fails every insert path must not be silent: allow the default paste to proceed or surface a visible message — pick the simplest approach that keeps all existing paste tests green and document the choice in the ticket report.
5. The quick-menu “Dock to Edge” dot reflects the real docked state of its button (match the class the app actually toggles), with a unit test.
6. The notes list auto-scrolls to the active row only when the active note actually changed — not on every re-render (relative-time refresh, title keystrokes, saves).
7. In the corrupted-recovery list, an exception thrown by the success callback is no longer treated as a restore failure (the file was already restored); separate the API call result from post-success callback errors.

**Do not break:** keyboard reachability and ARIA states of the affected controls; delegated list behavior; existing unit tests for the list controllers.

- [ ] Each item has evidence: a unit test where feasible, otherwise E2E/behavioral evidence in the ticket report.
- [ ] Item 4 documents which approach was chosen and why.
- [ ] `cmd /c "npm run verify"` green; notes/trash/focus E2E specs green.
