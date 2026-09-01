/**
 * Shared Playwright fixture: every test receives a `session` that has already
 * launched the real app in an isolated environment.
 *
 * After the test body finishes (and only if the body itself passed), the
 * fixture asserts the app produced no console/exception errors — so a broken
 * UI fails its test even when every visible interaction "worked".
 * The app is always closed, even when the test fails.
 */
const { test: base, expect } = require('@playwright/test');
const { launchQuickNotes } = require('./app-session');

const test = base.test.extend({
    session: [
        async ({}, use) => {
            const session = await launchQuickNotes();
            let bodyError = null;
            try {
                await use(session);
            } catch (error) {
                bodyError = error;
                throw error;
            } finally {
                await session.close();
                if (!bodyError) {
                    session.assertNoErrors();
                }
            }
        },
        { auto: true },
    ],
});

module.exports = { test, expect };
