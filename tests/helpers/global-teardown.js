/**
 * Wipes the temporary per-test data folders created by the E2E suite.
 *
 * Every test gets its own folder under  %TEMP%/quick-notes-e2e/  (see
 * tests/helpers/app-session.js). This teardown removes them after the run so
 * nothing accumulates. Set QN_E2E_KEEP_DATA=1 to keep them for debugging.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

async function globalTeardown() {
    if (process.env.QN_E2E_KEEP_DATA === '1') return;

    const dataRoot = path.join(os.tmpdir(), 'quick-notes-e2e');
    try {
        await fs.promises.rm(dataRoot, { recursive: true, force: true });
    } catch {
        // Best-effort cleanup only — never fail the run because of this.
    }
}

module.exports = globalTeardown;
