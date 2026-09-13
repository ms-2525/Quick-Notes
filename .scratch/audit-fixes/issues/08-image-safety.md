# 08 — Image safety

**What to build:** image cleanup can no longer delete images that a temporarily unreadable note still uses; the Settings cleanup action can no longer race a not-yet-saved image reference; the Trash preview stays truly read-only (no paste/date/format mutations, no orphan image files).

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** audit report F-004 and F-014 (and the image share of F-022).

**Decisions already made (do not re-litigate):**
- If **any** note cannot be read during cleanup, cleanup aborts: `success:false` with a visible error, and **no** image is deleted in that run. Reading every candidate note is part of the check — never treat an unreadable note as “referencing nothing”.
- The Settings “Clean Up” action flushes pending saves before requesting cleanup, so a just-pasted image's reference is already on disk when cleanup scans.
- The deleted-image count stays honest (count only files actually removed) — keep the existing unit test.
- Trash preview: guard every programmatic mutation so a read-only preview cannot be changed — date/time insert, formatting toggles, and image paste/insert. Guarding at both the renderer action layer and the editor adapter (non-editable editors ignore programmatic inserts) is expected. A paste must not write an image file when the preview is read-only.
- Keep the 10 MB image limit behavior unchanged.

**Do not break:** pasted images in normal editing; the image double-click open path; path policy restrictions; the editor's paste pipeline for tables.

- [ ] Unit: cleanup with one unreadable note → failure, zero images deleted.
- [ ] Unit/integration: pending saves flushed before cleanup → a just-saved image reference survives cleanup.
- [ ] Unit/E2E: in Trash preview, date/time insert, formatting toggles and image paste do nothing; leaving preview shows unchanged content and no new image file exists.
- [ ] Normal image paste still saves + inserts (existing tests green).
- [ ] `cmd /c "npm run verify"` green; TECHNICAL_REFERENCE updated for the cleanup abort rule.
