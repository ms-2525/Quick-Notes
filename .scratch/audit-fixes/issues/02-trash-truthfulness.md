# 02 — Trash truthfulness

**What to build:** deleting a note today keeps it restorable for its full 35 days even if the note was last edited months ago; Empty Trash only claims success for files it actually removed; old-item pruning reports what it could not delete.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** audit report F-001 and F-007 (and the trash share of F-022). The exact code locations are in the report.

**Decisions already made (do not re-litigate):**
- Deletion age is measured from the moment the file moves into Trash. Chosen approach: after the move to Trash succeeds, stamp the trash file's last-modified time to “now” (the trash listing keeps reading that timestamp). Rationale: no note-format change, works for existing files, keeps trash ordering stable.
- `emptyTrash` returns failure when any file could not be removed, including how many were removed; the UI shows the failure toast and only claims “Trash emptied” when all requested files were gone.
- “Trash is already empty” must be decided from an actual trash listing, not possibly-unloaded in-memory state; if the listing fails, surface the error instead of claiming empty.
- Prune failures are surfaced through the shared failure notification; files that could not be deleted stay in Trash and will be retried next load.
- Unreadable trash listings must not silently look like an empty Trash.

**Do not break:** delete → restore → permanent-delete → preview flows; the trash panel's empty/loading states; the existing trash E2E spec.

- [ ] Unit: a file with an old last-modified time is moved to Trash; the trash listing reports deletion age ≈ now (not the old time).
- [ ] Unit: `emptyTrash` with one failing unlink returns failure and reports the count actually removed.
- [ ] Integration/E2E: a note with an old modified time is deleted, the app restarts, and the note is still restorable.
- [ ] Integration/E2E: a backdated trash entry (older than retention) is pruned on load; its deletion is reported if it fails.
- [ ] `cmd /c "npm run verify"` + the trash E2E spec green.
- [ ] README retention wording matches the fixed behavior.
