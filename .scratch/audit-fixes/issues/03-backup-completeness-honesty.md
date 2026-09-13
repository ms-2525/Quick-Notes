# 03 — Backup completeness honesty

**What to build:** a backup day is marked complete only when the app could read the notes folder and copy every active note; an unreadable folder or a failed cleanup of a previous “complete” marker leaves the day incomplete so the next launch retries and the Settings status tells the truth.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-005 (and the backup share of F-022).

**Evidence (2026-09-13):**
- `src/main/backup-service.js` — `fsPromises` injectable; `listActiveNoteHtmlFiles` no longer swallows a `readdir` failure (it propagates and `create` returns `success:false`, no marker); `removeCompleteMarker` propagates non-ENOENT failures *before any copy*; `readBackupRoot` (shared by `cleanup`/`getLatestStatus`) treats ENOENT as empty but surfaces any other error — Settings then shows "Could not read backup status".
- Unit (test/backup-service.test.js): `an unreadable notes folder fails the backup and writes no completion marker`, `a failed completion-marker removal fails the run before any copy`, `an unreadable backup root fails cleanup and status instead of reading as empty`, `a missing backup root is empty, not an error`; existing `empty notes folder still produces a complete zero-count backup day` and partial-failure tests stay green. 394/394 unit tests; `npm run verify` exit 0.
- Docs: TECHNICAL_REFERENCE "Completeness" bullets extended; the Settings hint ("Incomplete runs are retried on the next launch") was already accurate and is unchanged; no backup E2E spec exists (unit coverage is the strongest available).

**Decisions already made (do not re-litigate):**
- Failure to list the notes folder is a failed backup: no completion marker, `success:false` with an error message, day stays retryable.
- Failure to remove a previous completion marker fails the run (a “complete” claim must never survive from an earlier attempt when this attempt did not finish cleanly).
- Cleanup and status reads must not convert an unreadable backup root into “nothing to do” / “no backup”; Settings shows an error state rather than a false “no backup yet”.
- A readable but empty notes folder is still a valid complete day (count 0) — keep that behavior and its test.
- Backup still copies active note HTML only (never Trash, Corrupted, images or settings).

**Do not break:** the auto-backup-at-launch flow (background, after the first note is usable), retention cleanup, and the Settings backup-status display.

- [x] Unit: unreadable notes folder → `create` returns `success:false` and writes no marker.
- [x] Unit: failed marker removal → the run fails and `exists` does not report complete.
- [x] Unit: readable empty folder still completes with count 0.
- [x] Unit: unreadable backup root → cleanup reports failure and status reports an error, not “no backup”.
- [x] `cmd /c "npm run verify"` green; Settings copy still explains retry-on-next-launch.
- [x] If Settings text changed, README/TECHNICAL_REFERENCE updated in the same change.
