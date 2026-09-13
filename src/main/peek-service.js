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
 * Collapse and expand are animated: the window tweens between its expanded
 * and collapsed shapes over TIMING.PEEK_ANIMATION_MS (peek-layout.js owns the
 * pure interpolation math) — easeOutCubic both ways (instant reaction, gentle
 * landing; an ease-in-out expand read as lag at this duration). The tween is
 * a visual layer on top of the state machine — `collapsed` flips the moment
 * a decision is made, and any new decision (focus returns, pointer
 * re-enters, dock engages, style flip)
 * cancels the in-flight tween and re-targets the window. The glide also
 * yields to the outside world: it verifies the live bounds against its own
 * last frame on every tick, so an external move (user drag, reset-size,
 * display rescue, AppBar) cancels it and the window stays where it was
 * moved. With the timing constant absent the tween collapses to a
 * synchronous setBounds — what the unit tests rely on; the style-flip
 * reshape applies its bounds directly. The tween never layers Electron's
 * own setBounds animate flag on top: the glide owns the motion.
 *
 * While docked, the AppBar owns the window geometry and the minimum size
 * outright: the dock service applies them (runDockAttempt / exitDockMode)
 * before peek's handleDockChanged runs, and peek never writes floating
 * bounds or minimums on top — it only drops its collapsed presentation.
 *
 * The renderer broadcast (peek-state-changed) is timed per style:
 *  - `icon`: broadcast immediately — the icon is a fixed-size square, so it
 *    holds still while the window glides onto it (CSS pops it in). On EXPAND
 *    the broadcast is also immediate, but the renderer holds the collapsed
 *    presentation for one glide (the same PEEK_ANIMATION_MS) and reveals the
 *    UI at the settle: restoring the whole app at the start of the growth
 *    would squeeze it into the tiny window and re-layout it on every frame
 *    (app.js handlePeekStateChange).
 *  - `strip`: broadcast when the glide settles — the full UI stays visible
 *    and is clipped away by the shrinking window, so the class flip (which
 *    hides the editor) lands on an already-invisible change.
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
const {
    computeCollapsedBounds,
    computeIconCollapsedBounds,
    computeExpandedBounds,
    easeOutCubic,
    interpolateBounds
} = require('./peek-layout.js');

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
    // In-flight window-bounds tween: { kind: 'collapse'|'expand', timer, to }.
    // Cancelled by every path that re-decides the window shape — a tween may
    // never fight a newer decision.
    let animation = null;
    // True while a strip-style collapse broadcast is waiting for the glide to
    // settle (see header comment). Cleared on settle, on expand, and flushed
    // by the style flip so the renderer can never miss the collapsed class.
    let notifyPending = false;

    function cancelScheduledCollapse() {
        if (collapseTimer) {
            clearTimeout(collapseTimer);
            collapseTimer = null;
        }
    }

    /** Duration of the collapse/expand glide; 0 (or absent) = synchronous. */
    function peekAnimationMs() {
        const ms = Number(getConstants()?.TIMING?.PEEK_ANIMATION_MS);
        return Number.isFinite(ms) && ms > 0 ? ms : 0;
    }

    function peekAnimationTickMs() {
        const ms = Number(getConstants()?.TIMING?.PEEK_ANIMATION_TICK_MS);
        return Number.isFinite(ms) && ms > 0 ? ms : 16;
    }

    /**
     * Stop any in-flight tween and return the settled bounds it was heading
     * for (null when idle). Bounds stay wherever the tween left them — the
     * caller decides the next shape.
     */
    function cancelAnimation() {
        if (!animation) return null;
        if (animation.timer) clearInterval(animation.timer);
        const target = animation.to;
        animation = null;
        return target;
    }

    /**
     * True when the live bounds no longer match the last frame the tween
     * itself wrote — i.e. something else moved the window (user drag,
     * reset-size, display rescue, AppBar). The 1px tolerance absorbs
     * whole-pixel rounding; the tween's own writes can never look external.
     */
    function boundsMovedExternally(live, lastWritten) {
        const tolerance = 1;
        return (
            Math.abs(live.x - lastWritten.x) > tolerance ||
            Math.abs(live.y - lastWritten.y) > tolerance ||
            Math.abs(live.width - lastWritten.width) > tolerance ||
            Math.abs(live.height - lastWritten.height) > tolerance
        );
    }

    /**
     * Glide the window from `from` to `to`. Without an animation duration the
     * target applies synchronously and `onDone` runs inline — the behavior
     * every unit test expects. `onDone` fires
     * exactly once, after the final bounds are set. An external move between
     * ticks cancels the glide instead: `onExternalMove` runs (non-geometry
     * settle side effects) and the window stays where it was moved.
     *
     * Bounds are written with plain setBounds on purpose: Electron's own
     * `animate` flag (a macOS-only OS animation) must never be layered on
     * top of this tween — it would double-animate every tick.
     */
    function animateWindowBounds(win, kind, from, to, onDone, { onExternalMove } = {}) {
        cancelAnimation();
        if (!win || win.isDestroyed()) return;
        const durationMs = peekAnimationMs();
        if (durationMs <= 0) {
            win.setBounds(to);
            onDone();
            return;
        }
        const startedAt = Date.now();
        // The last frame this tween wrote. Seeded from the live bounds the
        // caller measured a moment ago.
        let lastWritten = win.getBounds();
        const tick = () => {
            if (!win || win.isDestroyed()) {
                cancelAnimation();
                return;
            }
            const live = win.getBounds();
            if (boundsMovedExternally(live, lastWritten)) {
                // Someone else owns the window now. Never write another
                // frame — the live bounds are the new truth — but still
                // settle the tween's non-geometry side effects.
                cancelAnimation();
                onExternalMove?.();
                return;
            }
            const progress = Math.min(1, (Date.now() - startedAt) / durationMs);
            // Both directions use easeOutCubic: fast start, gentle landing.
            // The expand used to ease in-out ("soft lift-off"), but at 220ms
            // a curve that starts near zero motion reads as LAG — the window
            // sat almost still for its first ~80ms before rushing. The hover
            // open must answer as immediately as the blur collapse does.
            const eased = easeOutCubic(progress);
            win.setBounds(interpolateBounds(from, to, eased));
            lastWritten = win.getBounds();
            if (progress >= 1) {
                cancelAnimation();
                win.setBounds(to);
                onDone();
            }
        };
        animation = { kind, timer: setInterval(tick, peekAnimationTickMs()), to };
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
     * Lower the minimum size to the collapsed shape for the active style.
     * Lowered minimums are what let the window sit below the floating
     * minimums while collapsed — and while a glide passes through the same
     * sizes; expandNow restores the floating minimums at settle.
     */
    function applyCollapsedMinimums(win) {
        const constants = getConstants() || {};
        if (peekStyle() === 'icon') {
            const iconSize = peekIconSize();
            win.setMinimumSize(iconSize, iconSize);
            collapsedStyle = 'icon';
            return;
        }
        win.setMinimumSize(
            constants.MIN_FLOATING_WIDTH || 200,
            constants.PEEK_COLLAPSED_HEIGHT || 44
        );
        collapsedStyle = 'strip';
    }

    /** Collapsed target bounds for the active style, from a full-size base. */
    function collapsedTargetBounds(baseBounds) {
        const constants = getConstants() || {};
        if (peekStyle() === 'icon') {
            return computeIconCollapsedBounds(baseBounds, peekIconSize());
        }
        return computeCollapsedBounds(baseBounds, constants.PEEK_COLLAPSED_HEIGHT || 44);
    }

    /**
     * Shrink the window to the collapsed shape for the active style — the
     * instant path used by the style-flip reshape. The animated collapse
     * (collapseNow) applies the same minimums and target through a tween.
     * `baseBounds` (optional) overrides the measured bounds — the style-flip
     * reshape passes the pre-collapse size so a strip keeps its full width
     * when switching icon → strip while collapsed.
     */
    function applyCollapsedGeometry(win, baseBounds) {
        applyCollapsedMinimums(win);
        win.setBounds(collapsedTargetBounds(baseBounds || win.getBounds()));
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
        // A second trigger while collapsed or mid-collapse (e.g. the pointer-
        // leave grace firing again) must not re-capture savedSize from the
        // shrunken bounds — that would lose the true expanded size forever.
        if (collapsed) return;
        cancelScheduledCollapse();
        // A blur during an in-flight expand must save the expand TARGET, not
        // mid-flight bounds, so the next expand restores the true window size.
        const expandedBase = cancelAnimation() || win.getBounds();
        savedSize = { width: expandedBase.width, height: expandedBase.height };
        applyCollapsedMinimums(win);
        const target = collapsedTargetBounds(expandedBase);
        collapsed = true;
        // Broadcast timing per style (see header comment): icon flips the
        // renderer class at once; strip waits for the glide to settle so the
        // content is clipped away by the shrinking window first.
        if (peekStyle() === 'icon') {
            notify();
        } else {
            notifyPending = true;
        }
        const flushPendingCollapseBroadcast = () => {
            if (notifyPending) {
                notifyPending = false;
                notify();
            }
        };
        animateWindowBounds(win, 'collapse', win.getBounds(), target, flushPendingCollapseBroadcast, {
            // An external move cancels the glide but not the collapse
            // decision: the renderer still owes the collapsed class.
            onExternalMove: flushPendingCollapseBroadcast
        });
    }

    function expandNow(win) {
        cancelScheduledCollapse();
        // Duplicate expand triggers (DOM hover + OS-cursor poll land together)
        // must not restart an in-flight expand from mid-flight bounds.
        if (!collapsed && animation?.kind === 'expand') return;
        cancelAnimation();
        collapsed = false;
        // A strip collapse that never settled owes no broadcast anymore.
        notifyPending = false;
        // Broadcast immediately: the renderer swaps the icon/app content now,
        // and the growing window reveals it — the unfold IS the animation.
        notify();
        if (isDocked?.()) {
            // The AppBar owns the window geometry AND the minimum size while
            // docked — runDockAttempt (or exitDockMode) applied both before
            // this runs. Writing floating expanded bounds here, even
            // instantly, would overwrite the docked shape, so a docked
            // expand only drops the collapsed presentation.
            return;
        }
        const current = win.getBounds();
        let workArea = { x: current.x, y: current.y, width: current.width, height: current.height };
        try {
            const display = screenApi?.getDisplayMatching?.(current);
            if (display?.workArea) workArea = display.workArea;
        } catch {
            // Screen API unavailable in tests — fall back to current bounds.
        }
        // Same null-guard as the geometry helpers above — a missing constants
        // source degrades to the built-in fallbacks instead of crashing.
        const constants = getConstants() || {};
        const target = computeExpandedBounds(current, savedSize, workArea, constants);
        const restoreFloatingMinimums = () => {
            if (win.isDestroyed()) return;
            win.setMinimumSize(
                constants.MIN_FLOATING_WIDTH || 200,
                constants.MIN_FLOATING_HEIGHT || 320
            );
        };
        animateWindowBounds(win, 'expand', current, target, restoreFloatingMinimums, {
            // The user reclaimed the window mid-expand: leave it live-sized
            // but hand the floating minimums back — the collapsed floor only
            // existed for the glide.
            onExternalMove: restoreFloatingMinimums
        });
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
                // Kill any in-flight tween first — a stale target would keep
                // ticking the window toward the old shape after the reshape.
                cancelAnimation();
                applyCollapsedGeometry(win, reshapeBaseBounds(win));
                // A strip collapse still mid-glide owed the renderer its
                // broadcast — the class must land after the flip too.
                if (notifyPending) {
                    notifyPending = false;
                    notify();
                }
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
            if (isDocked?.()) {
                // The AppBar owns the window geometry and minimum size from
                // here on — the dock service applied both (runDockAttempt for
                // dock, exitDockMode for the reverse) BEFORE this runs, so
                // peek must never write floating bounds or minimums on top:
                // the docked shape is the final winner even when a glide was
                // interrupted or the strip was showing. Cancel the glide and
                // drop the collapsed presentation; nothing else.
                cancelScheduledCollapse();
                cancelAnimation();
                notifyPending = false;
                if (collapsed && win && !win.isDestroyed()) {
                    collapsed = false;
                    notify();
                }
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
            cancelAnimation();
        },
    };
}

module.exports = { createPeekService };
