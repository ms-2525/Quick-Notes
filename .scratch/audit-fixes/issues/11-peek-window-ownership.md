# 11 — Peek window ownership and deterministic hover test

**What to build:** moving, resizing or rescuing the window during the peek glide wins (the glide cancels and lands consistently); docking always ends with the AppBar's docked geometry; the previously flaky OS-cursor hover E2E becomes deterministic.

**Blocked by:** None — can start immediately. This is the highest-blast-radius ticket; run it alone.

**Status:** done

**Read first:** audit report F-006 (includes the observed E2E flake 1 fail / 1 pass and the timing math). Read the peek service, peek layout, the dock toggle wiring and the peek E2E spec including its cursor helpers.

**Evidence (2026-09-13):**
- **External moves win mid-glide:** every tween tick now compares the live bounds with the last frame the tween itself wrote (`boundsMovedExternally`, 1px rounding tolerance). Drift — user drag, reset-size (`RESIZE_WINDOW`), display rescue, AppBar — cancels the glide and the window stays where it was moved; only the non-geometry settle runs (strip collapse still flushes the renderer broadcast, expand returns the floating minimums). Unit tests: `an external move mid-glide cancels the tween and the window stays where it was moved` and `an external move mid-expand cancels the tween and restores the floating minimums` (both red before the fix).
- **Docked geometry is the final winner:** `handleDockChanged` no longer calls the floating expand when docking. The dock service applies the authoritative docked bounds + minimums (runDockAttempt) before the handover, so peek only cancels the glide and drops the collapsed presentation — it never writes floating bounds or minimums while docked. `expandNow` itself early-returns state-only when docked (safety net for any race path), and the old `instant` escape hatch was removed. Unit tests `docked: blur never collapses and a peeked strip hands over to the docked shape` and `dock engaging mid-glide cancels the glide — the docked geometry wins` assert the docked shape survives and no minimum-size write lands (both updated from the old floating-shape assertions; red before the fix). The removed re-broadcast (`events [true, false, false]` → `[true, false]`) is correct: the renderer class was already expanded, so no presentation change needs reporting.
- **E2E helper:** `waitForWindowSettle` (spec-local) samples the full window rect and waits until it holds still; `dodgeOsCursor` and both window-under-cursor moves in the OS-cursor/icon tests now wait for the glide settle before moving. The OS-cursor expansion and collapse-after-leaving assertions are unchanged (nothing weakened).
- **Commands:** `cmd /c "npm run verify"` green (101 files syntax-checked, **417/417** unit tests, bundles rebuilt). Full peek spec: **10 passed**; full spec `--repeat-each=3`: **30 passed (1.4m)**; OS-cursor test alone `--repeat-each=3`: **3 passed**; dock-resize spec: **4 passed**.
- **Docs:** README peek bullet (the glide yields to a drag/resize mid-glide); TECHNICAL_REFERENCE feature bullet, `peek-service.js` module row and the peek-glide invariant (external-move cancel + docked geometry/minimums ownership); app.js reveal comment.

**Decisions already made (do not re-litigate):**
- The glide must not blindly own x/y across ticks: detect external bounds drift between ticks (small tolerance for OS rounding) and, when detected, cancel the tween and settle from the live position — a user drag, reset-size or display rescue must never be overridden.
- When the dock engages, the AppBar's docked geometry is the final winner. If the peek handover currently writes floating bounds after docking, change the handover so it does not (update peek unit tests only if the semantics genuinely change; they must keep asserting the real invariant: docked shape, not floating shape).
- Fix the E2E helper so it waits for the glide to settle (bounds stable) before parking/moving the window; then prove the spec deterministic with `--repeat-each=3`.
- Do not weaken the test to make it pass: the OS-cursor expansion and the collapse-after-leaving must still be asserted.

**Do not break:** peek blur/hover/pin state machine; peek never collapses while docked/maximized/minimized/pointer-inside; hover-expand never focuses; dock/undock and display-rescue behavior.

- [x] New unit test: an external move mid-glide cancels the tween and the window stays where it was moved.
- [x] Unit test: docking takes over geometry; no floating-bounds write is applied while docked.
- [x] The peek E2E spec passes fully; the OS-cursor test passes 3 out of 3 repeats.
- [x] Dock-resize E2E spec remains green.
- [x] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE peek/dock notes updated if behavior wording changes.
