const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { IPC_CHANNELS } = require('../src/ipc-channels.js');

test('IPC channel values are unique', () => {
    const channels = Object.values(IPC_CHANNELS);
    assert.equal(new Set(channels).size, channels.length);
});

test('preload and main process use the shared IPC contract', () => {
    const preload = fs.readFileSync(require.resolve('../preload.js'), 'utf8');
    const main = fs.readFileSync(require.resolve('../main.js'), 'utf8');

    assert.match(preload, /IPC_CHANNELS/);
    assert.match(main, /IPC_CHANNELS/);
});

// ---------------------------------------------------------------------------
// IPC matrix
//
// The uniqueness test above only proves channel VALUES differ. This matrix
// proves the contract is WIRED: every channel declared in ipc-channels.js is
// (a) registered in the main process and (b) exposed on the preload bridge —
// with one documented exception: main → renderer events are pushed with
// webContents.send and subscribed in preload via ipcRenderer.on, so they have
// no ipcMain registration at all.
//
// Registration styles accepted on the main side (see main.js):
//   1. ipcMain.handle(IPC_CHANNELS.X, ...)   — direct invoke handler
//   2. ipcMain.on(IPC_CHANNELS.X, ...)       — renderer → main event
//      (includes the sendSync SUPPRESS_NATIVE_CONTEXT_MENU registration)
//   3. [IPC_CHANNELS.X]: handler inside the registerIpcHandlers table,
//      which loops ipcMain.handle(channel, handler) — fenced below.
// ---------------------------------------------------------------------------
const MAIN_TO_RENDERER_EVENTS = new Set([
    'WINDOW_STATE_CHANGED',   // main.js: resize/maximize state push
    'PEEK_STATE_CHANGED',     // main.js: peek collapse/expand push
    'PREPARE_FOR_CLOSE'       // main.js: safe-close handshake start
]);

// Channels that are declared but intentionally not wired. This must stay
// EMPTY: ticket 08 wired the last unused channel (EMPTY_TRASH). If you add a
// channel here, explain in a comment why it exists without a user.
const UNUSED_CHANNELS = new Set([]);

test('the registrar really registers: registerIpcHandlers loops ipcMain.handle', () => {
    const registrar = fs.readFileSync(
        require.resolve('../src/main/register-ipc.js'),
        'utf8'
    );

    assert.match(
        registrar,
        /ipcMain\.handle\(\s*channel\b/,
        'registerIpcHandlers must call ipcMain.handle for every table entry'
    );
});

test('every IPC channel is registered in main and exposed on the bridge', () => {
    const main = fs.readFileSync(require.resolve('../main.js'), 'utf8');
    const preload = fs.readFileSync(require.resolve('../preload.js'), 'utf8');

    const problems = [];
    for (const [key, channel] of Object.entries(IPC_CHANNELS)) {
        if (UNUSED_CHANNELS.has(key)) continue;

        if (MAIN_TO_RENDERER_EVENTS.has(key)) {
            // Main → renderer event: main must reference it (the send site),
            // preload must subscribe with ipcRenderer.on — invoke-style
            // exposure would never fire.
            if (!new RegExp(`IPC_CHANNELS\\.${key}\\b`).test(main)) {
                problems.push(`${key} ('${channel}') is never sent from main.js`);
            }
            if (!new RegExp(`ipcRenderer\\.on\\(\\s*IPC_CHANNELS\\.${key}\\b`).test(preload)) {
                problems.push(`${key} ('${channel}') is a main → renderer event but preload.js never subscribes via ipcRenderer.on`);
            }
            continue;
        }

        // Main side: direct handle/on registration, or a registerIpcHandlers
        // table entry ([IPC_CHANNELS.X]: handler → ipcMain.handle).
        const registeredInMain = new RegExp(`ipcMain\\.(?:handle|on)\\(\\s*IPC_CHANNELS\\.${key}\\b`).test(main)
            || new RegExp(`\\[\\s*IPC_CHANNELS\\.${key}\\s*\\]\\s*:`).test(main);
        if (!registeredInMain) {
            problems.push(`${key} ('${channel}') has no ipcMain.handle/on registration in main.js`);
        }

        // Preload side: any exposure (invoke, send, sendSync or an on* event
        // wrapper) counts — the bridge must offer the channel to the UI.
        if (!new RegExp(`IPC_CHANNELS\\.${key}\\b`).test(preload)) {
            problems.push(`${key} ('${channel}') is never exposed on electronAPI in preload.js`);
        }
    }

    assert.deepEqual(problems, [], `IPC contract is not fully wired:\n  - ${problems.join('\n  - ')}`);
});

test('the unused-channel allow-list stays empty', () => {
    assert.deepEqual(
        [...UNUSED_CHANNELS],
        [],
        'every declared channel must be wired (the last unused one, EMPTY_TRASH, was wired in ticket 08)'
    );
});

test('preload only references channels that exist in the contract', () => {
    const preload = fs.readFileSync(require.resolve('../preload.js'), 'utf8');

    const referencedKeys = [...preload.matchAll(/IPC_CHANNELS\.([A-Z_]+)\b/g)].map(m => m[1]);
    const knownKeys = new Set(Object.keys(IPC_CHANNELS));
    const orphans = [...new Set(referencedKeys)].filter(key => !knownKeys.has(key));

    assert.deepEqual(
        orphans,
        [],
        `preload.js references channels missing from ipc-channels.js: ${orphans.join(', ')} — declare them in the contract first`
    );
    assert.ok(referencedKeys.length >= 1, 'preload.js should reference the shared contract');
});
