# 15 — Campaign close-out

**What to build:** a fresh, end-to-end proof that the whole fix campaign landed clean and the audit report reflects the final state.

**Blocked by:** 14 — can start only after its audit passes.

**Status:** ready-for-agent

**Read first:** audit report §14 (Checked vs Not Checked) and §5 (what was verified pre-fix) so the close-out repeats the same strength of evidence.

**Decisions already made (do not re-litigate):**
- Fresh evidence only: no copying old test output.
- The previously flaky peek OS-cursor E2E must pass 3 out of 3 repeats; if it ever fails, ticket 11 re-opens and this ticket stays blocked.
- The audit report gains a “Fix campaign results” section: per finding (F-001…F-022): status, files touched, tests/evidence, and any residual uncertainty. Do not rewrite the original findings — they are the historical record.
- The final message to the user is plain English (non-technical owner): what was fixed, what to try, what remains uncertain, and the commit range.

- [ ] `cmd /c "npm run verify"` green (fresh run).
- [ ] Full E2E suite green; peek OS-cursor spec green across 3 repeats.
- [ ] `FULL_APPLICATION_AUDIT_REPORT.md` has the “Fix campaign results” section covering every finding F-001…F-022, with evidence.
- [ ] README / TECHNICAL_REFERENCE / AI_LEDGER verified current against the final code.
- [ ] Plain-English summary delivered, including any deliberately deferred item and why.
