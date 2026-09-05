# Continue Quick Notes on a new laptop

Use this guide when you have a **minimal source tree** (this repo after cleanup, or the `QuickNotes-minimal-dev-*.zip` archive).

**Does not include:** `node_modules`, `dist/`, generated `*.bundle.js`, or your notes data.  
**Notes data** lives under Electron `userData` on each machine—copy that folder separately if you need existing notes.

**Docs refreshed:** 2026-09-04 · **App version:** 4.0.0

---

## Prerequisites

- Windows 10/11 (docking uses PowerShell + AppBar)
- [Node.js](https://nodejs.org/) LTS (v20+ recommended)
- npm (ships with Node)

---

## Setup

```powershell
# 1. Unzip (if needed) and open the project folder
cd path\to\QuickNotes

# 2. Install dependencies
npm install

# 3. Syntax-check, run tests, build renderer/editor bundles
npm run verify

# 4. Launch
npm start
```

| Command | Purpose |
|---------|---------|
| `npm start` / `npm run dev` | Build assets, launch Electron |
| `npm test` | Unit + architecture tests |
| `npm run verify` | check + tests + asset build |
| `npm run build:assets` | Rebuild `app.bundle.js` and `tiptap-editor.bundle.js` only |
| `npm run build:win` | Windows installer under `dist/` |

---

## What belongs in a minimal package

**Include**

- Entry: `main.js`, `preload.js`
- Source: `src/` (all modules, HTML, CSS, images (`src/assets/`), `appbar.ps1`) — **without** `*.bundle.js`
- Tests: `test/`
- Tooling: `package.json`, `package-lock.json`, `scripts/check-source.js`
- Docs: `README.md`, `TECHNICAL_REFERENCE.md`, `AGENTS.md`, this file
- Icons: `assets/`
- Config: `.gitignore`, `.eslintrc.json`, `.prettierrc`, `.prettierignore`

**Exclude (reinstall/rebuild)**

| Path | Restore with |
|------|----------------|
| `node_modules/` | `npm install` |
| `dist/` | `npm run build:win` |
| `src/*.bundle.js` | `npm run build:assets` (also runs before start) |

---

## Architecture (one screen)

| Seam | Location | Job |
|------|----------|-----|
| Main | `main.js` + `src/main/*` | Window, notes files, backups, dock, images, settings, URL policy |
| Preload | `preload.js` | Only bridge → `window.electronAPI` |
| Renderer | `src/app.js` + `src/renderer/*` | UI; pure helpers stay unit-testable |
| Editor | `src/tiptap-editor.js` + `src/editor/*` | Tiptap/ProseMirror, bundled for the page |
| IPC | `src/ipc-channels.js` | Shared channel names (no raw strings in main/preload) |

Notes are local HTML under `userData`. No cloud sync.  
Runtime defaults/limits: `src/constants.js`. `src/config.template.js` is documentation-only.

Full product and architecture docs: **README.md** and **TECHNICAL_REFERENCE.md**.

---

## First run on the new laptop

1. Create a note and confirm the save indicator settles to “saved”.
2. Settings → open data folder if you need the notes path.
3. Optional: migrate notes by copying the old machine’s `notes/` (and `settings.json` if desired) into the new `userData` path **while the app is closed**.
4. Optional: `git init` — this tree may ship without git history.

## Sanity checks after restore

```powershell
npm run verify
npm start
```

Then: type a list/heading, paste a small image, dock once (Windows), quit and reopen to confirm persistence.

---

## Where notes actually live

On Windows, Electron `userData` is typically under:

```text
%APPDATA%\quick-notes-app\
```

(Exact folder name follows the app’s `name` / product id—open **Settings → data folder** after one successful launch to be sure.)

Inside:

- `notes/` — active notes, Trash, Corrupted, images, `.backup/`
- `settings.json` — preferences

Copying only the project folder does **not** move your notes.
