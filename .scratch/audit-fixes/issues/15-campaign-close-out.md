# 15 — Campaign close-out

**What to build:** a fresh, end-to-end proof that the whole fix campaign landed clean and the audit report reflects the final state.

**Blocked by:** 14 — can start only after its audit passes.

**Status:** done

**Read first:** audit report §14 (Checked vs Not Checked) and §5 (what was verified pre-fix) so the close-out repeats the same strength of evidence.

**Evidence (2026-09-13, fresh runs only):**
- `cmd /c "npm run verify"`: 101 maintained JS files syntax-checked, **422/422** unit tests, bundles rebuilt (editor 484.4 kb, renderer 89.0 kb).
- Full E2E suite, first run: **171 passed / 2 failed** — both failures were `editor-table.spec.js` clipboard-paste tests that saw no clipboard content (`deleting the only column is refused…`, `HTML-special characters survive…`). Both passed **6/6** in an isolated `--repeat-each=3` run and the full fresh re-run was **173/173 passed (8.0m)**. Mechanism is OS-clipboard propagation under rapid app launches, recorded as residual uncertainty in the report (not a product regression; no test was weakened).
- Peek OS-cursor spec `the polled OS cursor expands the strip even over drag regions` with `--repeat-each=3`: **3/3 passed** (12.1s) — ticket 11 stays closed.
- `FULL_APPLICATION_AUDIT_REPORT.md` gained **§16 “Fix campaign results”** (appended; original findings untouched, TOC entry added): campaigns commit list, fresh verification, a per-finding F-001…F-022 table with status/ticket/files/evidence, and an honest residual-uncertainty list (backup per-entry stat skip, save-queue single claim, F-015 live race, the one-off paste flake, §6 unverifiable items, the unimplemented “E2E in verify” recommendation). F-022 is recorded as fixed via the RC-3 policy across tickets 02/03/04/08.
- README / TECHNICAL_REFERENCE / AI_LEDGER were verified current against the final code in ticket 14 (commit `ecd4609`); no executable file changed after that except the report itself.
- Plain-English summary delivered to the owner with commit range baseline `a4f7527` → final campaign commit.

**Decisions already made (do not re-litigate):**
- Fresh evidence only: no copying old test output.
- The previously flaky peek OS-cursor E2E must pass 3 out of 3 repeats; if it ever fails, ticket 11 re-opens and this ticket stays blocked.
- The audit report gains a “Fix campaign results” section: per finding (F-001…F-022): status, files touched, tests/evidence, and any residual uncertainty. Do not rewrite the original findings — they are the historical record.
- The final message to the user is plain English (non-technical owner): what was fixed, what to try, what remains uncertain, and the commit range.

- [x] `cmd /c "npm run verify"` green (fresh run).
- [x] Full E2E suite green; peek OS-cursor spec green across 3 repeats.
- [x] `FULL_APPLICATION_AUDIT_REPORT.md` has the “Fix campaign results” section covering every finding F-001…F-022, with evidence.
- [x] README / TECHNICAL_REFERENCE / AI_LEDGER verified current against the final code.
- [x] Plain-English summary delivered, including any deliberately deferred item and why.
