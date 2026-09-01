/**
 * Peek mode state machine (main process).
 *
 * When peek mode is enabled (persisted setting `peekMode`), the window
 * collapses as soon as it loses focus, and re-expands when the pointer
 * hovers the collapsed shape. A click pins the window open; it collapses
 * again only once focus is lost.
 *
 * The collapsed shape follows the persisted setting `peekStyle`:
 *  - `strip` (default): a title-bar-height strip; in Focus Mode the
 *    renderer restyles it so the note title becomes the visible bar.
 *  - `icon`: a small app-icon square (PEEK_ICON_SIZE) — no title bar and
 *    no Focus Mode title strip, just the icon.
 * The state machine (blur/hover/pin/pointer feeds) is shared; only the
 * collapsed geometry differs.
 *
 * The window never collapses while:
 *  - docked (AppBar mode owns the window geometry),
 *  - maximized or minimized,
 *  - the pointer is inside the window (never slam shut under the cursor).
 *
 * Pointer "inside" comes from two independent feeds:
 *  - DOM events (renderer mouseenter/mouseleave/mousemove) — works for
 *    synthetic input and over no-drag areas;
 *  - OS-cursor polling (`pollPointer`, driven by a main-process interval) —
 *    catches the real pointer over Electron drag regions, where mouse events
 *    never reach the page. Either feed saying "inside" keeps the window open.
 *
 * A pointer leave starts the same grace timer as a window blur, so a bogus
 * leave (pointer crossing a drag region) is cancelled by the next mousemove.
 *
 * In Focus Mode the same behavior applies; the renderer restyles the
 * collapsed strip so the note title becomes the visible bar.
 */
const { computeCollapsedBounds, computeIconCollapsedBounds, computeExpandedBounds } = require('./peek-layout.js');

function createPeekService({
    getWindow,
    getSettings,
    isDocked,
    getConstants,
    screenApi,
    onStateChange,
}) {
    let collapsed = false;
    let savedSize = null;
    // Which collapsed shape is currently applied ('strip' | 'icon'); lets
    // setMode() re-shape immediately when the peekStyle setting flips while
    // the window is sitting collapsed.
    let collapsedStyle = 'strip';
    let collapseTimer = null;
    // Two independent pointer feeds (see header comment): DOM events and
    // OS-cursor polling. "Inside" is true when either feed reports the
    // pointer over the window.
    let pointerInsideDom = false;
    let pointerInsideOs = false;

    function cancelScheduledCollapse() {
        if (collapseTimer) {
            clearTimeout(collapseTimer);
            collapseTimer = null;
        }
    }

    function peekCollapseDelayMs() {
        return getConstants()?.TIMING?.PEEK_COLLAPSE_DELAY_MS || 200;
    }

    function peekEnabled() {
        return getSettings()?.peekMode === true;
    }

    /** Collapsed presentation: a title strip (default) or a small app icon. */
    function peekStyle() {
        return getSettings()?.peekStyle === 'icon' ? 'icon' : 'strip';
    }

    function peekIconSize() {
        const size = Number(getConstants()?.PEEK_ICON_SIZE);
        return Number.isFinite(size) && size >= 1 ? Math.round(size) : 44;
    }

    function notify() {
        try {
            onStateChange?.(collapsed);
        } catch (error) {
            console.error('Peek state notification failed:', error);
        }
    }

    function isPointerInside() {
        return pointerInsideDom || pointerInsideOs;
    }

    /** True when the window is currently allowed to sit collapsed. */
    function shouldCollapse(win) {
        if (!win || win.isDestroyed()) return false;
        if (!peekEnabled()) return false;
        if (isDocked?.()) return false;
        if (win.isMinimized() || win.isMaximized()) return false;
        if (isPointerInside()) return false;
        return !win.isFocused();
    }

    /**
     * Shrink the window to the collapsed shape for the active style.
     * Lowering the minimum size first is what lets the window sit below the
     * floating minimums while collapsed; expandNow restores them.
     * `baseBounds` (optional) overrides the measured bounds — the style-flip
     * reshape passes the pre-collapse size so a strip keeps its full width
     * when switching icon → strip while collapsed.
     */
    function applyCollapsedGeometry(win, baseBounds) {
        const from = baseBounds || win.getBounds();
        const constants = getConstants() || {};
        if (peekStyle() === 'icon') {
            const iconSize = peekIconSize();
            win.setMinimumSize(iconSize, iconSize);
            win.setBounds(computeIconCollapsedBounds(from, iconSize), true);
            collapsedStyle = 'icon';
            return;
        }
        const collapsedHeight = constants.PEEK_COLLAPSED_HEIGHT || 44;
        win.setMinimumSize(constants.MIN_FLOATING_WIDTH || 200, collapsedHeight);
        win.setBounds(computeCollapsedBounds(from, collapsedHeight), true);
        collapsedStyle = 'strip';
    }

    /**
     * Base bounds for reshaping while collapsed: the pre-collapse size at the
     * window's current position. A collapsed window is tiny, so measuring it
     * directly would clip the rebuilt strip to the icon's width.
     */
    function reshapeBaseBounds(win) {
        const current = win.getBounds();
        if (!savedSize) return current;
        return {
            x: current.x,
            y: current.y,
            width: Math.max(current.width, savedSize.width),
            height: Math.max(current.height, savedSize.height)
        };
    }

    function collapseNow(win) {
        cancelScheduledCollapse();
        const bounds = win.getBounds();
        savedSize = { width: bounds.width, height: bounds.height };
        applyCollapsedGeometry(win);
        collapsed = true;
        notify();
    }

    function expandNow(win) {
        cancelScheduledCollapse();
        const current = win.getBounds();
        let workArea = { x: current.x, y: current.y, width: current.width, height: current.height };
        try {
            const display = screenApi?.getDisplayMatching?.(current);
            if (display?.workArea) workArea = display.workArea;
        } catch {
            // Screen API unavailable in tests — fall back to current bounds.
        }
        const constants = getConstants();
        win.setBounds(computeExpandedBounds(current, savedSize, workArea, constants), true);
        win.setMinimumSize(constants.MIN_FLOATING_WIDTH || 200, constants.MIN_FLOATING_HEIGHT || 320);
        collapsed = false;
        notify();
    }

    /** Single decision point: make collapsed state match current conditions. */
    function evaluate() {
        const win = getWindow();
        if (!win || win.isDestroyed()) return;
        if (collapsed) {
            if (
                !peekEnabled() ||
                win.isFocused() ||
                isDocked?.() ||
                win.isMaximized() ||
                win.isMinimized()
            ) {
                expandNow(win);
            }
            return;
        }
        if (shouldCollapse(win)) {
            collapseNow(win);
        }
    }

    function scheduleCollapse() {
        cancelScheduledCollapse();
        collapseTimer = setTimeout(() => {
            collapseTimer = null;
            const win = getWindow();
            // Re-check at fire time — focus may have returned meanwhile.
            if (shouldCollapse(win)) {
                collapseNow(win);
            }
        }, peekCollapseDelayMs());
    }

    /** Hover-expand path shared by both pointer feeds. */
    function expandIfHoverAllowed() {
        const win = getWindow();
        if (!collapsed || !win || win.isDestroyed()) return;
        if (
            peekEnabled() &&
            !isDocked?.() &&
            !win.isMaximized() &&
            !win.isMinimized()
        ) {
            // Hover-expand deliberately does NOT focus the window.
            expandNow(win);
        }
    }

    /** Feed a new OS-cursor "inside" reading into the state machine. */
    function setOsPointerInside(inside) {
        if (inside === pointerInsideOs) return;
        pointerInsideOs = inside;
        if (inside) {
            cancelScheduledCollapse();
            expandIfHoverAllowed();
        } else if (!pointerInsideDom) {
            scheduleCollapse();
        }
    }

    return {
        /** Called when the persisted peek settings change. */
        setMode() {
            const win = getWindow();
            // A style flip while sitting collapsed re-shapes the collapsed
            // window immediately instead of waiting for the next
            // collapse/expand cycle (Settings → Collapsed Style).
            if (collapsed && win && !win.isDestroyed() && peekStyle() !== collapsedStyle) {
                applyCollapsedGeometry(win, reshapeBaseBounds(win));
            }
            evaluate();
        },

        handleWindowBlur() {
            const win = getWindow();
            if (!win || win.isDestroyed()) return;
            cancelScheduledCollapse();
            if (shouldCollapse(win)) {
                scheduleCollapse();
            }
        },

        handleWindowFocus() {
            const win = getWindow();
            cancelScheduledCollapse();
            if (collapsed && win && !win.isDestroyed()) {
                expandNow(win);
            }
        },

        handlePointerEnter() {
            pointerInsideDom = true;
            cancelScheduledCollapse();
            expandIfHoverAllowed();
        },

        handlePointerLeave() {
            pointerInsideDom = false;
            if (isPointerInside()) return;
            // Grace period instead of instant collapse: a real pointer that
            // crosses a drag region fires a bogus mouseleave, and the next
            // mousemove inside the window cancels this timer.
            scheduleCollapse();
        },

        /**
         * One tick of OS-cursor polling. The main process drives the interval
         * (`TIMING.PEEK_POINTER_POLL_MS`); tests call this directly.
         */
        pollPointer() {
            const win = getWindow();
            if (
                !win ||
                win.isDestroyed() ||
                !peekEnabled() ||
                isDocked?.() ||
                win.isMinimized()
            ) {
                setOsPointerInside(false);
                return;
            }
            let inside = false;
            try {
                const cursor = screenApi?.getCursorScreenPoint?.();
                if (cursor) {
                    const bounds = win.getContentBounds();
                    inside =
                        cursor.x >= bounds.x &&
                        cursor.x <= bounds.x + bounds.width &&
                        cursor.y >= bounds.y &&
                        cursor.y <= bounds.y + bounds.height;
                }
            } catch {
                inside = false;
            }
            setOsPointerInside(inside);
        },

        handleMaximizeChanged() {
            evaluate();
        },

        handleMinimizeChanged() {
            const win = getWindow();
            if (win && !win.isMinimized() && !win.isDestroyed()) {
                evaluate();
            }
        },

        handleDockChanged() {
            const win = getWindow();
            if (isDocked?.() && collapsed && win && !win.isDestroyed()) {
                expandNow(win);
                return;
            }
            evaluate();
        },

        getState() {
            return {
                collapsed,
                enabled: peekEnabled(),
                style: peekStyle(),
                pointer: { dom: pointerInsideDom, os: pointerInsideOs },
            };
        },

        dispose() {
            cancelScheduledCollapse();
        },
    };
}

module.exports = { createPeekService };
