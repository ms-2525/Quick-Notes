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
