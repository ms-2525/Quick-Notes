# 14 — Documentation refresh

**What to build:** README, TECHNICAL_REFERENCE and AI_LEDGER describe the fixed truth: Trash retention semantics, visible-failure policy, save-lifecycle identity, corrupted recovery, backup completeness, image cleanup rules, and the self-hosted font/CSP facts.

**Blocked by:** 02–13 — can start only after every behavior ticket's audit passes.

**Status:** done

**Read first:** audit report F-018, then the changed behavior in tickets 02–13.

**Evidence (2026-09-13):** docs-only change; no executable file was edited, so targeted E2E is deferred to ticket 15's fresh full-suite run.
- **README (operator-facing):** refresh date → 2026-09-13; Corrupted storage row now says non-note files are moved aside while unreadable (locked/permission) files stay in place and are retried; backup row states completeness requires a readable notes folder *and* every active note copied; the blanket “failing silently” bullet was replaced with the truthful policy — the actions that do show on-screen messages (loads, Trash, images, links, settings, backup) plus the three deliberately quiet fallbacks (startup settings/dock default, failed minimize/maximize, background autosave leaving the indicator on “unsaved”); new Clean Up images rule (honest count, flush first, abort with error and zero deletions if any note is unreadable). Trash wording already stated “35 days from deletion” (ticket 02) and was verified, not rewritten.
- **TECHNICAL_REFERENCE (maintainer-facing):** refresh date → 2026-09-13; CSP list now matches `src/index.html` (`font-src 'self'`, no Google hosts) and the font paragraph documents self-hosted `woff2` under `src/fonts/` + `styles/fonts.css` with the architecture test asserting the files exist; `sanitizeFilename` wording names `CONSTANTS.MAX_NOTE_TITLE_LENGTH`; new “Failure visibility” paragraph in Renderer UI Architecture records `reportActionFailure` as the one toast path and lists the deliberate console-only exceptions; stale “External Google Fonts dependency” release caveat removed.
- **AI_LEDGER:** Notifications gold-standard entry now names the deliberate console-only exceptions (so no future agent “fixes” them into toasts) with a pointer to the T.R. paragraph; backup row says “folder was readable and every file copied”.
- **Spot-checks:** `rg "Google|gstatic|googleapis"` over the three docs → no hits; `rg "failing silently|always visible"` → no hits; trash/corrupted/backup/save/image-truth paragraphs cross-checked against tickets 02–13 evidence. `cmd /c "npm run verify"` green — 101 files syntax-checked, **422/422** unit tests, bundles rebuilt. `code-review-graph update`: 0 files (docs only, no graph change).

**Decisions already made (do not re-litigate):**
- Documentation rule from `AGENTS.md`: if behavior changed, the matching docs change in the same campaign. This ticket is the backstop pass — if a previous ticket already updated its docs, verify and keep them.
- `TECHNICAL_REFERENCE.md` font/CSP section must match the self-hosted setup in the app shell; remove the stale Google-Fonts claim.
- README’s “failures are always visible” claim must match reality after tickets 02–08, 10, 12: list the remaining deliberately-silent fallbacks if any, or remove the claim.
- The audit report itself stays as the historical record; only add the results section (ticket 15).

**Do not break:** docs must stay operator/maintainer-oriented per the doc map in `AGENTS.md`; do not turn README into an architecture doc.

- [x] README, TECHNICAL_REFERENCE and AI_LEDGER contain no statements contradicted by the fixed code (spot-check the areas listed above).
- [x] Trash retention wording explains that the 35 days start at deletion.
- [x] Font/CSP section matches the app shell.
- [x] `cmd /c "npm run verify"` green (unchanged by docs; run anyway).
