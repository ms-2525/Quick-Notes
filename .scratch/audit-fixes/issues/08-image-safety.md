# 08 — Image safety

**What to build:** image cleanup can no longer delete images that a temporarily unreadable note still uses; the Settings cleanup action can no longer race a not-yet-saved image reference; the Trash preview stays truly read-only (no paste/date/format mutations, no orphan image files).

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-004 and F-014 (and the image share of F-022).

**Evidence (2026-09-13):**
- **Cleanup abort (F-004/F-022):** `image-service.js` cleanup lists via `listDirectory` (ENOENT = nothing to clean, any other error propagates); an unreadable note file throws `Could not read note "<name>"`, aborting the whole run with `success:false` and zero deletions. `fsPromises` is injectable for tests.
- **Flush before cleanup (F-004 race):** `app.js` settings wiring `cleanupImages` flushes the pending save first (standard warning + `{success:false}` on failure), so a just-pasted image's reference is on disk before the scan.
- **Read-only preview (F-014):** `insertDateTimeStamp`, `wrapSelection` and `handleEditorImagePaste` (preventDefault) guard on `state.isTrashPreviewing`; the Tiptap adapter refuses `insertText`/`insertImage`/`toggleBold`/`toggleItalic`/`toggleUnderline`/`setColor` when `!editor.isEditable` (same guard `insertTable`/`runTableCommand` already had). `setContent`/`clear` stay unguarded for the legitimate preview fill.
- Unit (test/services.test.js): `image cleanup aborts and deletes nothing when a note cannot be read`, `image cleanup treats a missing images folder as nothing to clean`; the deleted-count honesty test is unchanged. 408/408 unit; `npm run verify` exit 0.
- E2E (new `tests/e2e/images.spec.js`): `a just-pasted image survives an immediate Clean Up` (paste → instant Clean Up via the real button handler → "No orphaned images", file + `<img>` intact) and `trash preview ignores date stamps, formatting and image pastes` (trash file bytes and image folder unchanged; preview exits cleanly). Normal image paste proven by test 1.
- Docs: TECHNICAL_REFERENCE image-service row + images section; README failure list.

**Decisions already made (do not re-litigate):**
- If **any** note cannot be read during cleanup, cleanup aborts: `success:false` with a visible error, and **no** image is deleted in that run. Reading every candidate note is part of the check — never treat an unreadable note as “referencing nothing”.
- The Settings “Clean Up” action flushes pending saves before requesting cleanup, so a just-pasted image's reference is already on disk when cleanup scans.
- The deleted-image count stays honest (count only files actually removed) — keep the existing unit test.
- Trash preview: guard every programmatic mutation so a read-only preview cannot be changed — date/time insert, formatting toggles, and image paste/insert. Guarding at both the renderer action layer and the editor adapter (non-editable editors ignore programmatic inserts) is expected. A paste must not write an image file when the preview is read-only.
- Keep the 10 MB image limit behavior unchanged.

**Do not break:** pasted images in normal editing; the image double-click open path; path policy restrictions; the editor's paste pipeline for tables.

- [x] Unit: cleanup with one unreadable note → failure, zero images deleted.
- [x] Unit/integration: pending saves flushed before cleanup → a just-saved image reference survives cleanup (E2E paste → immediate Clean Up).
- [x] Unit/E2E: in Trash preview, date/time insert, formatting toggles and image paste do nothing; leaving preview shows unchanged content and no new image file exists.
- [x] Normal image paste still saves + inserts (existing tests green).
- [x] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE updated for the cleanup abort rule.
