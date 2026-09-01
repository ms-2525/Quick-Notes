/**
 * Main-process safe-close handshake with force-close escape hatch.
 *
 * Healthy path: first close → PREPARE_FOR_CLOSE → renderer flushes → CLOSE_READY → cleanup + close.
 * Hang path: if CLOSE_READY never arrives, a second close attempt or a bounded timeout
 * force-closes after best-effort dock/AppBar cleanup.
 * Cancel path: renderer reports flush failure → CLEAR wait so the user can keep editing.
 */

function createSafeCloseController({
    forceCloseTimeoutMs,
    requestPrepareForClose,
    performCleanup,
    allowClose,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
    onForceClose = null,
}) {
    let closeReady = false;
    let waitingForRenderer = false;
    let finalizing = false;
    let forceTimer = null;

    function clearForceTimer() {
        if (forceTimer !== null) {
            clearTimer(forceTimer);
            forceTimer = null;
        }
    }

    async function finalizeClose({ forced }) {
        if (closeReady || finalizing) {
            return;
        }
        finalizing = true;
        clearForceTimer();
        waitingForRenderer = false;

        if (forced) {
            onForceClose?.();
        }

        try {
            await performCleanup();
        } catch (error) {
            console.error('[close] Cleanup before exit failed:', error);
        }

        closeReady = true;
        finalizing = false;
        allowClose();
    }

    /**
     * @param {() => void} preventDefault - call to block the OS close
     */
    function handleWindowClose(preventDefault) {
        if (closeReady) {
            return;
        }

        preventDefault();

        // Second close while still waiting → force exit (user is stuck).
        if (waitingForRenderer || finalizing) {
            void finalizeClose({ forced: true });
            return;
        }

        waitingForRenderer = true;
        requestPrepareForClose();

        const timeoutMs = Number(forceCloseTimeoutMs);
        if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
            forceTimer = setTimer(() => {
                forceTimer = null;
                void finalizeClose({ forced: true });
            }, timeoutMs);
        }
    }

    function handleCloseReady() {
        if (closeReady) {
            return;
        }
        void finalizeClose({ forced: false });
    }

    function handleCloseCancelled() {
        if (closeReady || finalizing) {
            return;
        }
        clearForceTimer();
        waitingForRenderer = false;
    }

    return {
        handleWindowClose,
        handleCloseReady,
        handleCloseCancelled,
        isCloseReady: () => closeReady,
        isWaitingForRenderer: () => waitingForRenderer,
    };
}

module.exports = { createSafeCloseController };
