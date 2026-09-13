# 07 — Save-path follow-ups

**What to build:** pin changes, settings-triggered note saves, and the docked position debounce all behave truthfully through the same save path fixed in ticket 06.

**Blocked by:** 06 — can start only after its audit passes.

**Status:** ready-for-agent

**Read first:** audit report F-016, F-012 and F-015.

**Decisions already made (do not re-litigate):**
- Pin toggle: no concurrent direct write while a debounced save may be pending. Flush pending first, then persist the pin through the same single-note save path (by note id). Keep the optimistic flip and the revert-on-failure behavior.
- Settings font/colour change: if the triggered note save fails, show the standard error toast; no unhandled promise rejection anywhere on that path (every caller of settings update must stay fire-and-forget without leaking rejections).
- Docked position save: the debounced save timer re-checks that the window still exists and is not docked before persisting, so docked AppBar bounds can never be stored as the floating position.

**Do not break:** settings apply/rollback pipeline; pin star UI immediacy; position persistence for normal moves; window-control E2E.

- [ ] Unit/regression: pin toggle while a pending save exists performs serialized, consistent writes (no divergence between memory and disk).
- [ ] Unit/regression: settings-triggered save failure → visible toast, no unhandled rejection (test the rejection path).
- [ ] Unit/regression: docking inside the position-save debounce window does not persist docked bounds as floating position.
- [ ] Window-control and settings/panels E2E specs green; `cmd /c "npm run verify"` green.
- [ ] README updated if pin/position wording changes.
