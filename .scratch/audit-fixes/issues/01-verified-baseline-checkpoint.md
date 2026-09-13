# 01 — Verified baseline checkpoint

**What to build:** a verified, committed baseline of the current working tree so every later fix has a rollback point. The tree currently contains the uncommitted Find-in-Note feature (audit finding area E-16) plus audit-generated files.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** `AGENTS.md` (never hand-edit generated bundles), audit report §5 (what was verified).

**Decisions already made:** commit locally only; never push. Do not squash into or amend earlier commits.

**Evidence (2026-09-13):** `npm run verify` exit 0 (382/382 unit tests, 99 files syntax-checked, bundles rebuilt); `npx playwright test tests/e2e/editor-find.spec.js` 8/8 passed (25.4s); baseline commit `a4f7527` (`feat: find in note, background wake-up policy, audit report and fix tickets`, 36 files, +3938/−9) contains the Find-in-Note sources, docs, scripts, audit report and campaign tickets; generated bundles / `test-results/` / `dist/` not committed; `git status` clean. Note: the commit was pushed to `origin/main` on the user's explicit instruction (one-off; the rest of the campaign stays local).

- [x] `cmd /c "npm run verify"` is green on the current tree (unit tests + bundles).
- [x] The Find-in-Note E2E spec passes (run it via `cmd /c "npx playwright test tests/e2e/editor-find.spec.js --reporter=list"`).
- [x] The working tree is committed with a clear message (e.g. `feat: find in note`), including the new source files, docs and scripts; generated/ignored files are not committed.
- [x] `git status` is clean afterwards (except ignored files) and the campaign baseline commit hash is reported.
