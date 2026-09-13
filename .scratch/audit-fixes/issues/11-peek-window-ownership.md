# 11 — Peek window ownership and deterministic hover test

**What to build:** moving, resizing or rescuing the window during the peek glide wins (the glide cancels and lands consistently); docking always ends with the AppBar's docked geometry; the previously flaky OS-cursor hover E2E becomes deterministic.

**Blocked by:** None — can start immediately. This is the highest-blast-radius ticket; run it alone.

**Status:** ready-for-agent

**Read first:** audit report F-006 (includes the observed E2E flake 1 fail / 1 pass and the timing math). Read the peek service, peek layout, the dock toggle wiring and the peek E2E spec including its cursor helpers.

**Decisions already made (do not re-litigate):**
- The glide must not blindly own x/y across ticks: detect external bounds drift between ticks (small tolerance for OS rounding) and, when detected, cancel the tween and settle from the live position — a user drag, reset-size or display rescue must never be overridden.
- When the dock engages, the AppBar's docked geometry is the final winner. If the peek handover currently writes floating bounds after docking, change the handover so it does not (update peek unit tests only if the semantics genuinely change; they must keep asserting the real invariant: docked shape, not floating shape).
- Fix the E2E helper so it waits for the glide to settle (bounds stable) before parking/moving the window; then prove the spec deterministic with `--repeat-each=3`.
- Do not weaken the test to make it pass: the OS-cursor expansion and the collapse-after-leaving must still be asserted.

**Do not break:** peek blur/hover/pin state machine; peek never collapses while docked/maximized/minimized/pointer-inside; hover-expand never focuses; dock/undock and display-rescue behavior.

- [ ] New unit test: an external move mid-glide cancels the tween and the window stays where it was moved.
- [ ] Unit test: docking takes over geometry; no floating-bounds write is applied while docked.
- [ ] The peek E2E spec passes fully; the OS-cursor test passes 3 out of 3 repeats.
- [ ] Dock-resize E2E spec remains green.
- [ ] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE peek/dock notes updated if behavior wording changes.
