function createSerialQueue() {
    let tail = Promise.resolve();
    return function enqueue(work) {
        const run = () => Promise.resolve().then(work);
        const task = tail.then(run, run);
        tail = task.catch(() => {});
        return task;
    };
}

module.exports = { createSerialQueue };
