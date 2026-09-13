# 07 — Save-path follow-ups

**What to build:** pin changes, settings-triggered note saves, and the docked position debounce all behave truthfully through the same save path fixed in ticket 06.

**Blocked by:** 06 — can start only after its audit passes.

**Status:** done

**Read first:** audit report F-016, F-012 and F-015.

**Evidence (2026-09-13):**
- **F-016 pin:** `app.js:togglePin` now flushes pending first (aborts with the standard warning on failure) and persists through `saveNoteById(note.id)` — never a direct `callApi('saveNote')` outside the path. Optimistic flip + revert unchanged. E2E `notes.spec.js › pinning right after typing keeps both the star and the text on disk` (restart proves disk state).
- **F-012 settings save:** `settings-helpers.js:update` wraps the font/colour note save in try/catch and reports through the new injected `onNoteSaveError`; `app.js` wires it to `reportActionFailure('Could not save the note after changing the editor style.', error)`. No rejection escapes a fire-and-forget `void update(...)` caller. Unit (test/settings-helpers.test.js): `reports a failed font-change note save without rejecting`.
- **F-015 position save:** the fire-time rule is now `canPersistFloatingPosition({hasWindow,isDocked,isDestroyed})` in `src/main/window-bounds.js`; `main.js` uses it inside the debounce callback. Unit (test/window-bounds.test.js): docked/destroyed/missing window all refuse. Honest limitation: a live E2E race is not reproducible here — Windows AppBar registration takes longer than the 500 ms debounce, so a test move always persists before docking engages; the rule is unit-tested plus code-traced instead (the failed E2E attempt was removed rather than kept as a flake).
- `npm run verify` exit 0 (406/406 unit); E2E notes 5/5, dock-resize 4/4, panels 5/5, window-controls 5/5 — 19/19.
- Docs: TECHNICAL_REFERENCE + AI_LEDGER window-bounds rows.

**Decisions already made (do not re-litigate):**
- Pin toggle: no concurrent direct write while a debounced save may be pending. Flush pending first, then persist the pin through the same single-note save path (by note id). Keep the optimistic flip and the revert-on-failure behavior.
- Settings font/colour change: if the triggered note save fails, show the standard error toast; no unhandled promise rejection anywhere on that path (every caller of settings update must stay fire-and-forget without leaking rejections).
- Docked position save: the debounced save timer re-checks that the window still exists and is not docked before persisting, so docked AppBar bounds can never be stored as the floating position.

**Do not break:** settings apply/rollback pipeline; pin star UI immediacy; position persistence for normal moves; window-control E2E.

- [x] Unit/regression: pin toggle while a pending save exists performs serialized, consistent writes (no divergence between memory and disk).
- [x] Unit/regression: settings-triggered save failure → visible toast, no unhandled rejection (test the rejection path).
- [x] Unit/regression: docking inside the position-save debounce window does not persist docked bounds as floating position (unit rule + wiring; live race not E2E-reproducible — see evidence).
- [x] Window-control and settings/panels E2E specs green; `cmd /c "npm run verify"` green.
- [x] README updated if pin/position wording changes (no user-visible wording change needed).
