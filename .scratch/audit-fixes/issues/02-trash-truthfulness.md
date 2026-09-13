# 02 — Trash truthfulness

**What to build:** deleting a note today keeps it restorable for its full 35 days even if the note was last edited months ago; Empty Trash only claims success for files it actually removed; old-item pruning reports what it could not delete.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-001 and F-007 (and the trash share of F-022). The exact code locations are in the report.

**Evidence (2026-09-13):**
- `src/main/note-repository.js` — `deleteNote` stamps the trash copy with `fsPromises.utimes(now)` after the rename and moves the note back (returning failure) if the stamp fails; `loadTrash` no longer swallows `readdir` errors; `emptyTrash` returns `{success,count,failed}` and fails when any unlink failed.
- `src/renderer/trash-prune.js` (new) — `pruneExpiredTrashNotes` deletes only entries whose `deletedAt` is past retention, collects per-item failures, keeps missing/blank stamps, and propagates listing errors. `app.js` wires it and reports failures through `reportActionFailure`.
- `app.js:emptyTrash` decides “already empty” from a fresh `loadTrash` listing (error toast if unreadable) and, on partial failure, keeps only surviving trash rows and exits a preview of a deleted file.
- Unit: `deleteNote stamps the deletion time…`, `deleteNote returns the note to the notes folder when the deletion stamp fails`, `emptyTrash reports failure and the removed count…`, `loadTrash surfaces an unreadable Trash folder…` (note-repository.test.js); 4 tests in `test/trash-prune.test.js`. 390/390 unit tests, `npm run verify` exit 0.
- E2E: `trash.spec.js` 5/5, including `deleting a note last edited long ago keeps its full 35 days in Trash` (delete → restart → still restorable) and `a Trash entry past its 35 days is pruned on the next launch`.
- Docs: README retention wording; TECHNICAL_REFERENCE (repository table, trash-prune row, Trash paragraph); AI_LEDGER invariant.

**Decisions already made (do not re-litigate):**
- Deletion age is measured from the moment the file moves into Trash. Chosen approach: after the move to Trash succeeds, stamp the trash file's last-modified time to “now” (the trash listing keeps reading that timestamp). Rationale: no note-format change, works for existing files, keeps trash ordering stable.
- `emptyTrash` returns failure when any file could not be removed, including how many were removed; the UI shows the failure toast and only claims “Trash emptied” when all requested files were gone.
- “Trash is already empty” must be decided from an actual trash listing, not possibly-unloaded in-memory state; if the listing fails, surface the error instead of claiming empty.
- Prune failures are surfaced through the shared failure notification; files that could not be deleted stay in Trash and will be retried next load.
- Unreadable trash listings must not silently look like an empty Trash.

**Do not break:** delete → restore → permanent-delete → preview flows; the trash panel's empty/loading states; the existing trash E2E spec.

- [x] Unit: a file with an old last-modified time is moved to Trash; the trash listing reports deletion age ≈ now (not the old time).
- [x] Unit: `emptyTrash` with one failing unlink returns failure and reports the count actually removed.
- [x] Integration/E2E: a note with an old modified time is deleted, the app restarts, and the note is still restorable.
- [x] Integration/E2E: a backdated trash entry (older than retention) is pruned on load; its deletion is reported if it fails (failure path unit-tested in `trash-prune.test.js`; E2E covers the prune itself).
- [x] `cmd /c "npm run verify"` + the trash E2E spec green.
- [x] README retention wording matches the fixed behavior.
