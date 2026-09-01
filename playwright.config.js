/**
 * Playwright configuration for Quick Notes Electron end-to-end tests.
 *
 * The tests launch the REAL desktop app (main.js) via Playwright's Electron
 * driver — no browser download is needed and none is used.
 *
 * Run with:  npx playwright test      (or: npm run test:e2e)
 */
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
    // Where the spec files live.
    testDir: './tests/e2e',

    // One test = one fresh app launch with its own temp data folder.
    // Serial execution keeps window focus / single-instance behaviour stable
    // on Windows. Override with QN_E2E_WORKERS if you want to experiment.
    workers: process.env.QN_E2E_WORKERS ? Number(process.env.QN_E2E_WORKERS) : 1,
    fullyParallel: false,

    // Generous per-test budget: several Electron launches + save debounces.
    timeout: 60_000,
    expect: { timeout: 10_000 },

    // No retries: for a quality gate we want failures visible, not masked.
    retries: 0,
    forbidOnly: true,

    reporter: [['list']],

    // Failure artifacts (traces, error context) land here.
    outputDir: './test-results',
    use: {
        trace: 'retain-on-failure',
    },

    // Wipes the per-test temp data folders after the run.
    globalTeardown: require.resolve('./tests/helpers/global-teardown.js'),
});
