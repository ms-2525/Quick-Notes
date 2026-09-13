# 13 — Single-source constants and dead-code cleanup

**What to build:** duplicated limits/character rules/caps have one owner, and dead exports/test-only public APIs are removed — without deleting intentional test seams.

**Blocked by:** None — can start immediately. Run it after the behavior tickets (02–12) so it cleans up the final state and does not churn files they are still editing.

**Status:** done

**Read first:** audit report F-020 and F-021 (each duplicated literal and dead export is listed there).

**Evidence (2026-09-13):**
- **Title max — one owner:** `note-format.js` now defaults `sanitizeFilename(title, maxLength = CONSTANTS.MAX_NOTE_TITLE_LENGTH)`; no `120` literal remains in note-format. `index.html` cannot import the runtime constant, so a consistency test pins both static copies (`maxlength` and the counter boot text `0/120`) to `CONSTANTS.MAX_NOTE_TITLE_LENGTH`.
- **Invalid-filename char class — one owner:** `CONSTANTS.INVALID_FILENAME_CHAR_CLASS` (regex source, `[\\/:*?"<>|]`) is the single source; `note-format.js` and `renderer/note-text.js` each build their own `/g` matcher from it (no shared stateful RegExp, no second literal). `rg -F '[\\/:*?"<>|]'` over `src/`, `main.js`, `preload.js` finds no raw duplicate.
- **Find-in-note cap — one value:** the Tiptap adapter imports `DEFAULT_MAX_MATCHES` from `src/editor/note-search.js` and no longer declares `MAX_NOTE_SEARCH_MATCHES = 2000`; `rg "2000" src/tiptap-editor.js` is empty and the cap literal exists only in note-search.js.
- **Tests (red → green):** two new architecture tests — `duplicated limits stay single-source (title max, filename chars, find cap)` and `exports removed by the audit cleanup stay removed` — failed on the first run (`node --test test/architecture.test.js`: 12 pass / 2 fail) and pass after the change. No test was deleted or weakened; the suite grew 420 → 422.
- **Dead exports removed** (verified with an import-aware scan of `src/`, `main.js`, `preload.js`, `test/`, `tests/`, `scripts/`, then double-checked with targeted greps — no production AND no test consumer):
  `note-format.js` `buildNoteRecord` / `recoverLegacyBodyContent` / `escapeHtml` / `unescapeHtml` (functions stay internal); `url-policy.js` `ALLOWED_EXTERNAL_PROTOCOLS`; `image-path-policy.js` `normalizePathForComparison`; `notes-list.js` `buildNoteListItem` / `normalizeSearchQuery` / `noteMatchesTag`; `trash-list.js` `buildTrashListItem`; `utils.js` `safeString`; `tooltip.js` `DEFAULT_DELAY_MS`; `settings-helpers.js` `SETTINGS_COMPARE_KEYS`; `titlebar-overflow.js` `OVERFLOW_SLACK_PX`; `keyboard-shortcuts.js` `CTRL_SHORTCUT_ACTIONS`; `excel-table-html.js` `EXCEL_NOISE_MEDIA_SELECTOR` / `countLeadingEmptyRows` / `countTrailingEmptyRows` / `getDirectRowCells` / `removeExcelMedia` / `scoreTable`; `tests/helpers/app-session.js` `AppSession` / `DATA_ROOT`. Service bags: `backup-service` no longer returns `COMPLETE_MARKER` (module export kept for tests), `dock-service` no longer returns the `dockState` alias (`getDockState()` kept).
- **Kept exports (real production or test consumer):** `COMPLETE_MARKER` (backup-service test), `isCloseReady` / `isWaitingForRenderer` (safe-close tests), `hasPendingTimer` (save-controller test), `getMarkdownInputRulePatterns` (markdown-shortcuts test), `buildAppBarArgs` / `getPhysicalDisplayBounds` / `scaleDockWidthToPhysical` (appbar-args test), tooltip controller `destroy()` (tooltip test), `SETTINGS_LIMITS` (production via `window.AppConstants` in `app.js` — window destructuring, invisible to a require scan).
- **Kept intentional seams (injected, not dead exports):** `note-repository.js` `fsPromises`, `saveRetryDelaysMs` (failure/retry tests); `backup-service.js` `copyFile`, `nowMs`, `fsPromises` (copy-failure and day-boundary tests); `image-service.js` `unlinkFile`, `fsPromises` (delete-failure tests); `dock-service.js` `executeCommand` / `screenApi` / `dialogApi` (AppBar bridge tested without real PowerShell); `safe-close.js` `setTimer` / `clearTimer` (force-close timing tests); tooltip controller `doc` / `delayMs` params (DOM/timer injection).
- **Commands:** `cmd /c "npm run verify"` green — 101 files syntax-checked, **422/422** unit tests, bundles rebuilt (editor 484.4 kb, renderer 89.0 kb). Targeted E2E `boot` + `notes` + `editor-find` + `close-integrity`: **21 passed**. One parallel-load full-unit run showed 2 pre-existing peek-service timing flakes (mid-flight tween asserts); `test/peek-service.test.js` alone was 30/30 and the next full run was 422/422 — no peek file was touched by this ticket.
- **§8 sweep:** find-in-note ↔ saving (editor-find disk-untouched proof passed), autosave ↔ switch/create/close (notes + close-integrity passed), list search ↔ tag filter (notes spec search filtering passed; only dead exports were removed from notes-list). Bypass greps above confirm no second owner survives.
- **Graph:** `cmd /c "code-review-graph update"` — incremental, 21 files updated (415 nodes, 3255 edges).
- **Docs:** `AI_LEDGER.md` "Do Not Duplicate" now lists the three single-source values (and the note-text/note-search module rows name their owners); `TECHNICAL_REFERENCE.md` constants section documents `INVALID_FILENAME_CHAR_CLASS` and the pinning tests, and the test-helper mention no longer references the removed `AppSession` export.

**Decisions already made (do not re-litigate):**
- Single-source: the note title maximum length, the invalid-filename character class, and the find-in-note match cap. Where a file cannot import the runtime constants (e.g. static HTML), add a test asserting the value matches the single owner instead of keeping a silent copy.
- Remove only code with **no production and no test consumer**. Keep intentional seams: injectable filesystem, clock, copyFile/unlink test hooks, and any export that a test legitimately imports.
- The find-in-note match cap must remain one value; do not leave a second literal in the editor bundle or engine.
- Do not refactor unrelated code.

**Do not break:** the test suite (each removal batch must keep `cmd /c "npm run verify"` green); editor behavior; save behavior.

- [x] A repo-wide grep shows one owner per duplicated value, plus a consistency test where static copies are unavoidable.
- [x] Dead exports/test-only APIs without any consumer are removed; the ones kept as test seams are listed with the reason in the ticket report.
- [x] `cmd /c "npm run verify"` green after the cleanup; no test was deleted or weakened.
- [x] AI_LEDGER “Do Not Duplicate” section updated if an owner changed.
