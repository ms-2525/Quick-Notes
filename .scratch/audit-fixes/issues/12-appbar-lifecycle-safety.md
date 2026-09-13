# 12 — AppBar lifecycle and migration safety

**What to build:** exiting the app releases the Windows AppBar through the serialized dock path; a failed AppBar unregister can no longer leave a stale registration that later “repositions” a pairing Windows no longer has; the legacy image migration never deletes a folder that still holds un-migrated files.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-019 and the dock-service invariants in `AI_LEDGER.md` / `TECHNICAL_REFERENCE.md`.

**Evidence (2026-09-13):**
- **Quit-time release is serialized:** `before-quit` now runs `forceReleaseWindowsAppBar` through `enqueueDockOperation` (fire-and-forget, as decided) so it can never race an in-flight register/unregister on the same handle. Wiring guard in `test/architecture.test.js` (`the quit-time AppBar release rides the serialized dock queue`) also forbids any bare `void dockService.forceReleaseWindowsAppBar()` call. The serial queue is rejection-safe (`tail.then(run, run)`), so a failed in-flight dock op cannot block the queued release.
- **Failed release no longer leaves a silently trusted pairing:** dock-service marks `appBarReleaseFailed` when unregister throws / returns non-Success, while keeping `appBarRegistered` true (a registration may survive). `registerAppBar` then does a best-effort release retry and a full `register` (ABM_NEW + setpos) instead of `setpos`-ing a pairing the shell may no longer track; a successful register clears the mark. `repositionDockedAppBar` respects the same gate. ABM_NEW keys on the window handle, so single registration is preserved. The command runner is injectable (`executeCommand`, same pattern as image-service `fsPromises`) so the flow is unit-tested. Unit test: `a register after a failed release performs a full unregister+register, never a setpos` (records the exact action sequence `register → unregister(fail) → unregister → register`; red before the fix, where it was `… → setpos`).
- **Safe migration delete:** `migrateLegacyImages` now removes the old folder only when a post-pass `readdir` proves it empty; a locked file, a subdirectory, or an unreadable listing keeps the folder and logs what stayed (subdirectories are logged when skipped). Nothing the migration did not move can be deleted. Unit tests: `legacy image migration keeps a locked file and the folder in place` (new) and `legacy image migration moves files but keeps subdirectories and the folder` (updated from the old recursive-delete expectation; both red before the fix). The all-moved case still removes the folder (`legacy image migration removes an empty old folder` remains green).
- **Commands:** `cmd /c "npm run verify"` green (101 files syntax-checked, **420/420** unit tests, bundles rebuilt); `dock-resize` + `close-integrity` E2E: **8 passed** (dock/undock, capture, exit cleanup path all intact).
- **Docs:** `TECHNICAL_REFERENCE.md` dock section (failed-release semantics + serialized quit-time release), migration paragraph (provably-empty rule); `AI_LEDGER.md` invariants (stale-pairing recovery, migration delete rule).

**Decisions already made (do not re-litigate):**
- The before-quit AppBar release goes through the same serialized dock queue as every other dock operation (fire-and-forget is allowed at quit).
- After a failed unregister, the next dock action performs a full unregister+register instead of a `setpos` against a possibly-stale pairing; the registered flag and display id stay consistent with reality. Single registration per appbar is preserved.
- The one-time legacy image migration removes the old folder only after confirming nothing remains in it (every file moved or explicitly skipped safely); if anything is left behind, keep the folder and log it visibly. Do not delete files it failed to move.

**Do not break:** dock/undock E2E behavior; single registration; capture protection; app exit never leaves a registered AppBar.

- [x] Unit: register after a failed unregister performs a full register, not a setpos.
- [x] Unit: migration with one locked file leaves that file and the folder in place; the all-moved case removes the folder.
- [x] Dock-resize E2E spec green; app exit leaves no registered AppBar (existing cleanup path).
- [x] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE updated if dock lifecycle wording changes.
