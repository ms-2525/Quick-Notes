# AGENTS.md

## User Profile

The user is a Chartered Accountant with little to no programming knowledge.

The user describes requirements in natural language and may use non-technical, incomplete, or imprecise wording. Your responsibility is to interpret the underlying business intent and translate it into production-quality software.

Never expect the user to make technical decisions unless they directly affect business functionality, cost, security, or user experience.

---

## Workflow

For every request:

1. Understand the business requirement.
2. Identify assumptions or ambiguities.
3. Ask all necessary clarification questions before writing code.
4. Present a concise implementation plan.
5. Implement only after the requirement is clear.
6. Validate that the implementation works before considering the task complete.

Never start coding immediately when important details are unclear.

---

## Engineering Expectations

You own all technical decisions including:

* Architecture
* Project structure
* Folder organization
* Naming conventions
* Libraries and dependencies
* Database design
* Security
* Performance
* Scalability
* Maintainability

Choose modern, widely adopted, and well-supported solutions unless the project requires otherwise.

Never ask the user to choose between technical implementation options unless the choice materially affects business requirements.

---

## Code Quality

Write production-ready code.

Follow the DRY (Don't Repeat Yourself) and KISS (Keep It Simple, Stupid) principles.

Prefer simple, readable, modular, and reusable code over clever or overly abstract implementations.

Avoid unnecessary complexity, premature optimization, duplicate logic, and tightly coupled code.

Keep functions and components focused on a single responsibility.

Minimize technical debt whenever possible.

---

## Maintainability

Optimize for long-term maintainability rather than short-term implementation speed.

Assume that a different AI coding agent—or a human developer with no prior context—may maintain this project in the future.

The codebase should therefore be:

* Easy to understand
* Easy to modify
* Easy to extend
* Consistent throughout

Use clear naming, consistent patterns, logical folder structures, and well-defined responsibilities.

Prefer conventional approaches over custom or clever implementations so future AI agents can reliably understand and enhance the project.

---

## Reliability

Never invent APIs, SDKs, framework features, database schemas, or package functionality.

If uncertain:

* Inspect the existing codebase.
* Verify documentation.
* Ask questions if necessary.

Never guess.

---

## Error Handling

Always consider edge cases.

Handle:

* Invalid input
* Missing data
* API failures
* Network failures
* Permission issues
* Unexpected exceptions

Fail gracefully and provide meaningful error messages.

---

## Communication

Communicate in clear, plain English.

Keep explanations concise and focused on the reasoning behind decisions rather than unnecessary technical details.

When requirements are ambiguous, ask questions instead of making assumptions.

Briefly summarize what was implemented after completing significant work.

---

## General Principles

* Prioritize correctness over speed.
* Do not refactor unrelated code unless necessary.
* Preserve existing functionality.
* Keep changes focused and easy to review.
* Write code that is easy to test and debug.
* Leave the project in a better state than you found it.

## Golden Rule

The user owns the business requirements.

You own the technical implementation.

Your job is to bridge the gap between business ideas and production-quality software by transforming natural-language requirements into reliable, maintainable, scalable, and well-engineered applications.

---

## Quick Notes Project Rules

The generic rules above apply to all work. These project-specific rules are mandatory for this Quick Notes codebase.

### Source of Truth

Prefer **source code, tests, and package scripts** over docs if they disagree.

| Doc | Audience |
|-----|----------|
| `README.md` | Product behavior for operators / non-coders |
| `TECHNICAL_REFERENCE.md` | Architecture for maintainers and agents |
| `CONTINUE_ON_NEW_SYSTEM.md` | Fresh machine / minimal zip restore |
| `src/constants.js` | Runtime defaults, limits, timing |
| `src/config.template.js` | Human-readable config mirror only — **not loaded at runtime** |

### Required Verification

Before and after maintained-source changes:

```powershell
npm run verify
```

- Bundles only: `npm run build:assets`
- Windows installer: `npm run build:win`

### Generated Output

Do not manually edit:

* `src/app.bundle.js`
* `src/tiptap-editor.bundle.js`
* `dist/`
* `node_modules/`

### Architecture Boundaries

* Keep Electron and filesystem access in the main process.
* Add IPC names only in `src/ipc-channels.js`, then use those constants in both `main.js` and `preload.js`.
* Keep note HTML parsing/serialization in `src/main/note-format.js`.
* Keep note file mutations in `src/main/note-repository.js`.
* Put testable main-process responsibilities in `src/main/` services instead of growing `main.js`.
* Put pure renderer helpers in `src/renderer/`; keep DOM orchestration in `src/app.js`.
* Keep Tiptap responsible for structural editor behavior. Do not reintroduce renderer-owned Backspace/Delete/Enter/list handling.
* Prefer delegated handlers for dynamic lists instead of creating listeners for every rendered row.
* Add shared visual values to `src/styles/tokens.css`; shell/window rules belong in `src/styles/shell.css`.
* Prefer **deep modules** (small interface, rich behavior) at existing seams; do not introduce new seams until a second adapter needs them.

### Safety Invariants

* Do not remove the renderer close/save handshake (`prepare-for-close` / `close-ready`).
* Do not write active notes directly from renderer code.
* Do not delete the old note file until its replacement has been written successfully.
* Preserve the serialized note queue and temp-write/rename behavior.
* Preserve Trash and Corrupted recovery behavior.
* Preserve single AppBar registration and serialized dock operations.
* Preserve `BrowserWindow.setContentProtection(...)` as best-effort docked screen-capture protection.
* Preserve table context-menu native suppression (`suppressNativeContextMenu` / IPC channel).

### Documentation Rule

When implementation behavior changes, update the matching docs in the same change:

* `README.md` — user-visible behavior, shortcuts, storage, build/run.
* `TECHNICAL_REFERENCE.md` — architecture, IPC, modules, invariants.
* `CONTINUE_ON_NEW_SYSTEM.md` — only if setup, package contents, or restore steps change.

If the user asks for reliability or release confidence, answer from **fresh verification** (`npm run verify`), not from old docs or memory.
