# 01 — Verified baseline checkpoint

**What to build:** a verified, committed baseline of the current working tree so every later fix has a rollback point. The tree currently contains the uncommitted Find-in-Note feature (audit finding area E-16) plus audit-generated files.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** `AGENTS.md` (never hand-edit generated bundles), audit report §5 (what was verified).

**Decisions already made:** commit locally only; never push. Do not squash into or amend earlier commits.

- [ ] `cmd /c "npm run verify"` is green on the current tree (unit tests + bundles).
- [ ] The Find-in-Note E2E spec passes (run it via `cmd /c "npx playwright test tests/e2e/editor-find.spec.js --reporter=list"`).
- [ ] The working tree is committed with a clear message (e.g. `feat: find in note`), including the new source files, docs and scripts; generated/ignored files are not committed.
- [ ] `git status` is clean afterwards (except ignored files) and the campaign baseline commit hash is reported.
