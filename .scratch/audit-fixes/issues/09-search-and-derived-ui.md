# 09 — Search and derived-UI truthfulness

**What to build:** note-list search matches the text a user sees (not HTML markup); the bottom-bar tag display follows the note you switch to; clicking formatted text inside a link still opens the link.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-010, F-011 and F-013.

**Evidence (2026-09-13):**
- **F-010 (search scans plain text):** `noteMatchesSearch` now searches `stripHtmlToText(note?.content || '')` (the shared helper already in `notes-list.js`) plus title and tags. Red first: the new unit test failed with `true !== false` for `div`; green after the one-line fix. Tests: `noteMatchesSearch matches the visible text, never the HTML markup` (query `div`/`class`/`strong` all false, `visible` true) in `test/notes-list.test.js`.
- **F-011 (mini-display follows note loads):** `updateFilterIndicator` now always calls `updateSelectedTagsMini(...)` from `getCurrentNote()` and only lets the `filter-active` tooltip override when a tag filter is selected; `applyNoteToEditor` calls `tagsController.updateFilterIndicator()` after `updateMetadataDisplay`, so startup (`selectInitialNote` → `selectNote`), list switches, create/delete/restore and trash-preview returns all refresh it. Tests: `updateFilterIndicator refreshes the bottom-bar mini display from the current note` (three-state: current note → no-tags note → filtered switch still shows the new note's dots) in `test/tags.test.js`; wiring guard in `test/architecture.test.js` asserts `applyNoteToEditor` keeps the call.
- **F-013 (formatted link text):** `handleLinkClicks` resolves `event.target.closest?.('a')`, keeps `preventDefault` + the `openExternal` flow and failure toast unchanged. New E2E `tests/e2e/editor.spec.js` → `clicking formatted text inside a blocked link reports the failure instead of a dead click`: creates a note, plants `<a href="ftp://example.com"><strong>Bold blocked link</strong></a>` on disk, restarts, clicks `#editor .ProseMirror strong`, expects the "Could not open that link." toast (blocked protocol opens nothing). Proven red first (element not found), green after the fix. Allowed-protocol opening stays covered by `test/url-policy.test.js`.
- Bundles rebuilt (`npm run verify` includes `build:assets`); graph refreshed after edits (`code-review-graph update`: 10 files, 477 nodes, 3905 edges).
- Docs: `TECHNICAL_REFERENCE.md` — `notes-list.js` row (plain-text search), Tags paragraph (mini-display refresh on note load), External-open line (`closest('a')`).

**Decisions already made (do not re-litigate):**
- Search scans the plain text of a note (reuse the project's shared HTML-to-text helper — do not write a second stripper), plus title and tags as today. Searching for markup words like `div`, `span`, `class` must not match.
- The tag mini-display/tooltip in the bottom bar refreshes whenever a note is loaded/selected (not only when the tag selector opens or a tag is chosen).
- Link clicks resolve the nearest anchor ancestor (`closest('a')`), so formatting inside a link (bold/italic) no longer makes the click a silent no-op. The http/https allow-list behavior is unchanged.

**Do not break:** list filtering combined with tag filter and pinned ordering; delegated list actions; the escape/UI state around the tag selector.

- [x] Unit: query `div` (markup only) no longer matches a note; real visible text still matches.
- [x] Unit/behavior: switching notes refreshes the bottom-bar tag display immediately, including the startup first note.
- [x] Unit/E2E: clicking bold text inside a link opens the external URL; a blocked protocol is still refused with the existing behavior.
- [x] `cmd /c "npm run verify"` green; notes/panels E2E specs green.
