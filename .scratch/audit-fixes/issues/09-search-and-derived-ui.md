# 09 — Search and derived-UI truthfulness

**What to build:** note-list search matches the text a user sees (not HTML markup); the bottom-bar tag display follows the note you switch to; clicking formatted text inside a link still opens the link.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

**Read first:** audit report F-010, F-011 and F-013.

**Decisions already made (do not re-litigate):**
- Search scans the plain text of a note (reuse the project's shared HTML-to-text helper — do not write a second stripper), plus title and tags as today. Searching for markup words like `div`, `span`, `class` must not match.
- The tag mini-display/tooltip in the bottom bar refreshes whenever a note is loaded/selected (not only when the tag selector opens or a tag is chosen).
- Link clicks resolve the nearest anchor ancestor (`closest('a')`), so formatting inside a link (bold/italic) no longer makes the click a silent no-op. The http/https allow-list behavior is unchanged.

**Do not break:** list filtering combined with tag filter and pinned ordering; delegated list actions; the escape/UI state around the tag selector.

- [ ] Unit: query `div` (markup only) no longer matches a note; real visible text still matches.
- [ ] Unit/behavior: switching notes refreshes the bottom-bar tag display immediately, including the startup first note.
- [ ] Unit/E2E: clicking bold text inside a link opens the external URL; a blocked protocol is still refused with the existing behavior.
- [ ] `cmd /c "npm run verify"` green; notes/panels E2E specs green.
