# 13 — Single-source constants and dead-code cleanup

**What to build:** duplicated limits/character rules/caps have one owner, and dead exports/test-only public APIs are removed — without deleting intentional test seams.

**Blocked by:** None — can start immediately. Run it after the behavior tickets (02–12) so it cleans up the final state and does not churn files they are still editing.

**Status:** ready-for-agent

**Read first:** audit report F-020 and F-021 (each duplicated literal and dead export is listed there).

**Decisions already made (do not re-litigate):**
- Single-source: the note title maximum length, the invalid-filename character class, and the find-in-note match cap. Where a file cannot import the runtime constants (e.g. static HTML), add a test asserting the value matches the single owner instead of keeping a silent copy.
- Remove only code with **no production and no test consumer**. Keep intentional seams: injectable filesystem, clock, copyFile/unlink test hooks, and any export that a test legitimately imports.
- The find-in-note match cap must remain one value; do not leave a second literal in the editor bundle or engine.
- Do not refactor unrelated code.

**Do not break:** the test suite (each removal batch must keep `cmd /c "npm run verify"` green); editor behavior; save behavior.

- [ ] A repo-wide grep shows one owner per duplicated value, plus a consistency test where static copies are unavoidable.
- [ ] Dead exports/test-only APIs without any consumer are removed; the ones kept as test seams are listed with the reason in the ticket report.
- [ ] `cmd /c "npm run verify"` green after the cleanup; no test was deleted or weakened.
- [ ] AI_LEDGER “Do Not Duplicate” section updated if an owner changed.
