# 05 — Note-file mutation integrity

**What to build:** restoring a corrupted note can no longer report failure after it already succeeded (so a retry cannot create duplicates), and a failed cleanup of an old note file after a rename can no longer multiply duplicate copies of a note.

**Blocked by:** 04 — can start only after its audit passes.

**Status:** done

**Read first:** audit report F-008 and F-009.

**Evidence (2026-09-13):**
- `src/main/note-repository.js` — `restoreCorrupted` keeps the corrupted file's own note id and, if that id is already active, returns the existing note (`alreadyRestored`) instead of creating a second copy; source deletion is best-effort (`removeCorruptedSource` logs only); `.tmp` is cleaned on failure. `saveNote` retries the replaced-file unlink on transient locks and, if it still fails, returns `success:true` with `staleFile` (reported in `app.js:saveNoteToFile` as a warning toast). `loadNotes` dedupes by note id: newest mtime wins (filename tie-break), losers are moved to Corrupted and listed in `duplicates` (app toast) — files are never deleted.
- Unit (test/note-repository.test.js): `restoreCorrupted succeeds when the source cannot be deleted and a retry does not duplicate`, `a failed old-file cleanup after a rename-save is reported and cannot multiply notes`, `loadNotes keeps the newest copy of a duplicated note and quarantines the rest`; normal save/rename round-trip test unchanged. 402/402 unit tests; `npm run verify` exit 0.
- E2E: close-integrity 4/4, notes CRUD 4/4, trash 5/5, corrupted 1/1 — 14/14.
- Docs: TECHNICAL_REFERENCE repository table + Corrupted section; README Note-recovery limitation line.

**Decisions already made (do not re-litigate):**
- Restore is successful once the new active note file exists; deleting the corrupted source afterwards is best-effort. If the source deletion fails, log/warn it but return success; a retry should not create a second active copy (idempotent by source filename).
- After a rename-save, the old file removal is confirmed/retried; if it still fails, report it visibly.
- As a safety net, loading notes must deduplicate by note id: keep the newest file deterministically and quarantine/ignore the others with a warning, so copies can never multiply across saves. Never delete user files during this dedupe.
- Do not change the note id or title semantics of normal saves.

**Do not break:** save/temp-write/rename ordering; `findNoteFileById` callers; the repository unit tests; the trash restore path.

- [x] Unit: restore with a failing source unlink returns success and a retry does not create a duplicate note.
- [x] Unit: after a failed old-file unlink, repeated saves cannot produce more than one visible note; duplicates are handled deterministically and reported.
- [x] Unit: normal save/rename round-trip unchanged.
- [x] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE updated for the dedupe rule if it is user-visible.
