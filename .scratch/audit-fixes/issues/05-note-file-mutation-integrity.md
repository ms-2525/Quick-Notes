# 05 — Note-file mutation integrity

**What to build:** restoring a corrupted note can no longer report failure after it already succeeded (so a retry cannot create duplicates), and a failed cleanup of an old note file after a rename can no longer multiply duplicate copies of a note.

**Blocked by:** 04 — can start only after its audit passes.

**Status:** ready-for-agent

**Read first:** audit report F-008 and F-009.

**Decisions already made (do not re-litigate):**
- Restore is successful once the new active note file exists; deleting the corrupted source afterwards is best-effort. If the source deletion fails, log/warn it but return success; a retry should not create a second active copy (idempotent by source filename).
- After a rename-save, the old file removal is confirmed/retried; if it still fails, report it visibly.
- As a safety net, loading notes must deduplicate by note id: keep the newest file deterministically and quarantine/ignore the others with a warning, so copies can never multiply across saves. Never delete user files during this dedupe.
- Do not change the note id or title semantics of normal saves.

**Do not break:** save/temp-write/rename ordering; `findNoteFileById` callers; the repository unit tests; the trash restore path.

- [ ] Unit: restore with a failing source unlink returns success and a retry does not create a duplicate note.
- [ ] Unit: after a failed old-file unlink, repeated saves cannot produce more than one visible note; duplicates are handled deterministically and reported.
- [ ] Unit: normal save/rename round-trip unchanged.
- [ ] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE updated for the dedupe rule if it is user-visible.
