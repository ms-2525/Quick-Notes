# 14 — Documentation refresh

**What to build:** README, TECHNICAL_REFERENCE and AI_LEDGER describe the fixed truth: Trash retention semantics, visible-failure policy, save-lifecycle identity, corrupted recovery, backup completeness, image cleanup rules, and the self-hosted font/CSP facts.

**Blocked by:** 02–13 — can start only after every behavior ticket's audit passes.

**Status:** ready-for-agent

**Read first:** audit report F-018, then the changed behavior in tickets 02–13.

**Decisions already made (do not re-litigate):**
- Documentation rule from `AGENTS.md`: if behavior changed, the matching docs change in the same campaign. This ticket is the backstop pass — if a previous ticket already updated its docs, verify and keep them.
- `TECHNICAL_REFERENCE.md` font/CSP section must match the self-hosted setup in the app shell; remove the stale Google-Fonts claim.
- README’s “failures are always visible” claim must match reality after tickets 02–08, 10, 12: list the remaining deliberately-silent fallbacks if any, or remove the claim.
- The audit report itself stays as the historical record; only add the results section (ticket 15).

**Do not break:** docs must stay operator/maintainer-oriented per the doc map in `AGENTS.md`; do not turn README into an architecture doc.

- [ ] README, TECHNICAL_REFERENCE and AI_LEDGER contain no statements contradicted by the fixed code (spot-check the areas listed above).
- [ ] Trash retention wording explains that the 35 days start at deletion.
- [ ] Font/CSP section matches the app shell.
- [ ] `cmd /c "npm run verify"` green (unchanged by docs; run anyway).
