const assert = require('node:assert/strict');
const test = require('node:test');
const { createSerialQueue } = require('../src/main/serial-queue.js');

test('serial queue preserves order and continues after a rejected task', async () => {
    const enqueue = createSerialQueue();
    const events = [];
    const first = enqueue(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
        events.push('first');
    });
    const failed = enqueue(() => {
        events.push('failed');
        throw new Error('expected');
    });
    const third = enqueue(() => events.push('third'));

    await first;
    await assert.rejects(failed, /expected/);
    await third;
    assert.deepEqual(events, ['first', 'failed', 'third']);
});
