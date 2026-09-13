# Audit fixes

Local markdown tracker. **Spec source:** `FULL_APPLICATION_AUDIT_REPORT.md` (findings F-001…F-022, plan §11, interaction matrix §8). If the report and the code disagree, the code wins — then update the report.

**Strict sequence, one ticket at a time.** Implement with the `clean-maintainable-code` skill. Every ticket ends with its own audit; fix that audit before opening the next ticket. No ticket is done until its acceptance criteria are ticked with fresh evidence.

## Work order

| Order | Ticket | Hard gate (blocked by) |
|-------|--------|------------------------|
| 1 | `01-verified-baseline-checkpoint` | None |
| 2 | `02-trash-truthfulness` | None |
| 3 | `03-backup-completeness-honesty` | None |
| 4 | `04-corrupted-detection` | None |
| 5 | `05-note-file-mutation-integrity` | 04 |
| 6 | `06-save-pipeline-identity` | None |
| 7 | `07-save-path-follow-ups` | 06 |
| 8 | `08-image-safety` | None |
| 9 | `09-search-and-derived-ui` | None |
| 10 | `10-small-ux-fixes` | None |
| 11 | `11-peek-window-ownership` | None |
| 12 | `12-appbar-lifecycle-safety` | None |
| 13 | `13-single-source-cleanup` | None |
| 14 | `14-documentation-refresh` | 02–13 |
| 15 | `15-campaign-close-out` | 14 |

Audit finding F-022 (silent read-error → empty results) is deliberately dissolved across tickets 02, 03, 04 and 08 — do not create a separate ticket for it.

## Required process for every ticket

1. Read `FULL_APPLICATION_AUDIT_REPORT.md` (§7 for the finding details, including exact code locations) for the findings named in the ticket. Read `AGENTS.md`, `AI_LEDGER.md`, `TECHNICAL_REFERENCE.md`. Load the `clean-maintainable-code` skill.
2. Implement the smallest clean change that satisfies the ticket's acceptance criteria and the decisions recorded in it. Decisions already made in the ticket are not up for re-litigation — only the report can override them.
3. Add regression test(s) first where practical (prove red → green). Never weaken, skip or delete existing tests to make something pass.
4. **Per-ticket audit (mandatory):**
   a. Wiring trace: entry point → handler → service/state → UI output; confirm the fixed path is the path a user actually hits.
   b. Bypass check: grep the repo for the old behavior; confirm no second path still does the wrong thing.
   c. Run the targeted unit tests and the targeted E2E specs for the area.
   d. Run `cmd /c "npm run verify"` — all unit tests and the bundle build must stay green.
   e. Sweep the cross-feature interactions in report §8 that touch this area.
   f. Update `README.md` / `TECHNICAL_REFERENCE.md` / `AI_LEDGER.md` when behavior or architecture changed.
5. Run `cmd /c "code-review-graph update"` after editing files (skill Phase 5I). Declare honestly if it fails.
6. Commit the ticket (local only — never push) with a clear message: `fix(<area>): <what>`.
7. Report per ticket: what changed, evidence (test names, commands), acceptance boxes ticked, any partial item with its reason and next action.

## Environment

- Windows; PowerShell blocks `npm.ps1` → always run npm/npx through `cmd /c "npm …"`, `cmd /c "npx playwright test …"`.
- Unit tests: `cmd /c "npm test"`. Full verify: `cmd /c "npm run verify"`.
- Full E2E: `cmd /c "npx playwright test --reporter=list"` (~6 minutes, launches the real Electron app with an isolated data folder per test).
- `code-review-graph` is installed globally and the project graph exists at `.code-review-graph/`.

## Autonomy rules

- Do not stop to ask questions. Everything needed is in this ticket and the audit report.
- The only exception: a genuine user-facing business decision the ticket and report do not cover — then use the question tool, present a recommended option, and continue after the answer.
- Do not guess business behavior; do guess implementation details.
- Never push. Never `reset --hard`, `clean -fd` or force-push. Local commits are the rollback points.

## Invariants (never break)

- Renderer close/save handshake (`prepare-for-close` → flush → `close-ready`; cancel on failure).
- Renderer never writes active notes directly; saves flow through the main-process serialized queue; temp-write → rename; the old file is deleted only after its replacement exists.
- Trash and Corrupted recovery behavior stay functional (as fixed by tickets 02/04/05).
- Single AppBar registration; dock operations serialized; AppBar released on exit.
- Docked = non-resizable + capture-protected; undock restores floating bounds, pin, resizability.
- Peek: never collapses while docked/maximized/minimized/pointer-inside; hover-expand never focuses; docked AppBar geometry always wins.
- Tiptap owns structural editing (Backspace/Delete/Enter/lists) — no renderer-owned structural keys.
- Find-in-note highlights are decoration-only; searching never dirties or saves a note.
- Shared chrome/visual values live in `src/styles/tokens.css`; one accent, one danger, one stacking scale.

## Definition of done (campaign)

Tickets 01–15 complete; `npm run verify` green; full E2E green with the previously flaky peek OS-cursor spec deterministic across 3 runs; README / TECHNICAL_REFERENCE / AI_LEDGER current; `FULL_APPLICATION_AUDIT_REPORT.md` carries a “Fix campaign results” section with per-finding status and evidence; final plain-English summary delivered to the user.
