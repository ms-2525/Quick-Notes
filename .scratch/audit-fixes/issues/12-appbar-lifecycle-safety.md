# 12 — AppBar lifecycle and migration safety

**What to build:** exiting the app releases the Windows AppBar through the serialized dock path; a failed AppBar unregister can no longer leave a stale registration that later “repositions” a pairing Windows no longer has; the legacy image migration never deletes a folder that still holds un-migrated files.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** audit report F-019 and the dock-service invariants in `AI_LEDGER.md` / `TECHNICAL_REFERENCE.md`.

**Decisions already made (do not re-litigate):**
- The before-quit AppBar release goes through the same serialized dock queue as every other dock operation (fire-and-forget is allowed at quit).
- After a failed unregister, the next dock action performs a full unregister+register instead of a `setpos` against a possibly-stale pairing; the registered flag and display id stay consistent with reality. Single registration per appbar is preserved.
- The one-time legacy image migration removes the old folder only after confirming nothing remains in it (every file moved or explicitly skipped safely); if anything is left behind, keep the folder and log it visibly. Do not delete files it failed to move.

**Do not break:** dock/undock E2E behavior; single registration; capture protection; app exit never leaves a registered AppBar.

- [ ] Unit: register after a failed unregister performs a full register, not a setpos.
- [ ] Unit: migration with one locked file leaves that file and the folder in place; the all-moved case removes the folder.
- [ ] Dock-resize E2E spec green; app exit leaves no registered AppBar (existing cleanup path).
- [ ] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE updated if dock lifecycle wording changes.
