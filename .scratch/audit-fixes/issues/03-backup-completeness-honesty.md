# 03 — Backup completeness honesty

**What to build:** a backup day is marked complete only when the app could read the notes folder and copy every active note; an unreadable folder or a failed cleanup of a previous “complete” marker leaves the day incomplete so the next launch retries and the Settings status tells the truth.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** audit report F-005 (and the backup share of F-022).

**Decisions already made (do not re-litigate):**
- Failure to list the notes folder is a failed backup: no completion marker, `success:false` with an error message, day stays retryable.
- Failure to remove a previous completion marker fails the run (a “complete” claim must never survive from an earlier attempt when this attempt did not finish cleanly).
- Cleanup and status reads must not convert an unreadable backup root into “nothing to do” / “no backup”; Settings shows an error state rather than a false “no backup yet”.
- A readable but empty notes folder is still a valid complete day (count 0) — keep that behavior and its test.
- Backup still copies active note HTML only (never Trash, Corrupted, images or settings).

**Do not break:** the auto-backup-at-launch flow (background, after the first note is usable), retention cleanup, and the Settings backup-status display.

- [ ] Unit: unreadable notes folder → `create` returns `success:false` and writes no marker.
- [ ] Unit: failed marker removal → the run fails and `exists` does not report complete.
- [ ] Unit: readable empty folder still completes with count 0.
- [ ] Unit: unreadable backup root → cleanup reports failure and status reports an error, not “no backup”.
- [ ] `cmd /c "npm run verify"` green; Settings copy still explains retry-on-next-launch.
- [ ] If Settings text changed, README/TECHNICAL_REFERENCE updated in the same change.
