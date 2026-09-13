# 04 — Corrupted-note detection and visible read failures

**What to build:** a genuinely malformed or unreadable note file is moved to Settings → Note recovery and warned about at boot, instead of appearing as an empty note or silently disappearing; valid empty notes keep working normally.

**Blocked by:** None — can start immediately.

**Status:** done

**Read first:** audit report F-003 (and the note-repository share of F-022).

**Evidence (2026-09-13):**
- `src/main/note-format.js` — `parseNoteHtml` now fails on empty content and on non-empty content with no HTML tag at all (`Not an HTML note file`); a valid document with an empty body still parses (pinned test green).
- `src/main/note-repository.js` — `loadNotes` returns `{ notes, corrupted, failed }`: garbage files move to Corrupted; unreadable files are collected in `failed` (not moved — the move would fail too) and retried next load; a readdir failure rejects instead of looking like an empty notebook. `loadCorrupted` lists an unreadable file as `recovered:false` / "Could not read file" and rejects on an unreadable folder.
- `src/app.js` — boot warning for `failed` ("could not be read … retried on the next launch") alongside the existing moved-to-recovery warning.
- Unit: 5 new tests in `test/note-repository.test.js` + 1 in `test/note-format.test.js`; 399/399 unit tests; `npm run verify` exit 0.
- E2E: new `tests/e2e/corrupted.spec.js` — garbage file → restart → boot toast visible → file moved on disk → Settings → Note recovery lists it with Restore disabled and reason "Not an HTML note file". The restore flow itself is covered by `test/corrupted-list.test.js` (a moved garbage file is correctly not restorable).
- Docs: README storage-table row; TECHNICAL_REFERENCE parser/repository/corrupted sections.

**Decisions already made (do not re-litigate):**
- Corruption is defined narrowly: a file that cannot be read at all, **or** non-empty content that contains no HTML structure whatsoever. A valid HTML document with an empty body is a normal empty note — the pinned test “note parser keeps an intentionally empty note empty” must stay green.
- A file that cannot be read (locked/AV/permissions) is **not** moved to Corrupted (the move would fail too): it is collected as a load failure and surfaced visibly, then retried next launch.
- Boot shows a visible warning when files were moved to recovery, pointing to Settings → Note recovery (the existing toast wording path).
- All existing valid-note round-trip parsing behavior is unchanged; this is detection, not a parser rewrite.

**Do not break:** note HTML round-trip metadata/body parsing; the Settings → Note recovery list/restore UI; backup copying (it copies files as-is).

- [x] Unit: a garbage non-HTML `.html` file in the notes folder → `loadNotes` reports it as corrupted and the file is moved into the Corrupted folder.
- [x] Unit: a valid note with intentionally empty content stays a normal note (existing test green).
- [x] Unit: an unreadable file produces a visible failure result (not a silently empty notebook) and is not moved.
- [x] Settings → Note recovery lists the moved file and its restore path works (existing corrupted-list behavior; E2E lists the moved garbage file with Restore disabled).
- [x] Boot warning appears when files were moved (E2E: `tests/e2e/corrupted.spec.js`).
- [x] `cmd /c "npm run verify"` green; README/TECHNICAL_REFERENCE wording matches reality.
