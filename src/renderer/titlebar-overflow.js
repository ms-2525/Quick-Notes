/**
 * Titlebar overflow decision (pure math — DOM measuring lives in app.js).
 *
 * The titlebar keeps every button at its default size; when the bar is too
 * narrow, the right-most buttons collapse into a ⋮ overflow menu instead of
 * shrinking or being clipped. This module picks WHICH buttons collapse.
 *
 * Inputs are measured outer widths (border-box + horizontal margins) of the
 * collapsible buttons and of the fixed items that must always stay (drag
 * strip, save dot, the ⋮ button itself, min/max/close group). The drag strip
 * contributes zero width: it is `flex: 1` with `min-width: 0` and no
 * horizontal padding — a zero-basis flex item never shrinks below its own
 * padding, so padding there would pin the strip and let the window controls
 * clip (see `.titlebar-drag` in layout.css).
 *
 * Item visibility semantics: `hidden: true` means NOT in the flex row at all
 * (no width, no flex-gap slot) — that is how the ⋮ affordance is budgeted
 * while it is still hidden. A visible zero-width item, by contrast, still
 * costs its two surrounding gap slots, which is exactly how the drag strip
 * is budgeted.
 *
 * The DOM side lives here too: `createTitlebarOverflowController` owns the
 * measure/probe policy, the two-pass ⋮ budgeting, the collapse order and
 * BOTH quick menus (Focus Mode ⋮ + the titlebar ⋮ overflow) — including
 * which items they offer (`isQuickMenuActionAvailable`) and the shared
 * click forwarding. app.js only attaches the ResizeObserver and binds
 * events.
 */

/** Tolerance so sub-pixel rounding never reports a false overflow. */
const OVERFLOW_SLACK_PX = 1;

/**
 * Pick the buttons that must collapse into the overflow menu.
 *
 * @param {object} params
 * @param {number} params.availableWidth - titlebar content-box width in px.
 * @param {number} [params.gap=0] - flex gap between titlebar children in px.
 * @param {Array<{id: string, outerWidth: number, hidden: boolean}>} [params.collapsible]
 *   Buttons allowed to collapse (any order). `hidden` marks buttons already
 *   hidden by unrelated rules (e.g. docked mode) — they are never chosen.
 * @param {Array<{id: string, outerWidth: number, hidden: boolean}>} [params.fixed]
 *   Items that must always stay visible (drag strip, save dot, ⋮, win controls).
 * @param {string[]} [params.collapseOrder] - collapsible ids, first to collapse first.
 * @returns {string[]} ids to collapse, in collapse order.
 */
function computeTitlebarOverflow({
    availableWidth,
    gap = 0,
    collapsible = [],
    fixed = [],
    collapseOrder = [],
}) {
    const visibleCollapsible = collapsible.filter(item => !item.hidden);
    const visibleFixed = fixed.filter(item => !item.hidden);

    /** Width the flex row needs when the given button ids are collapsed. */
    const neededWidth = collapsedIds => {
        const collapsed = new Set(collapsedIds);
        const widths = [
            ...visibleCollapsible
                .filter(item => !collapsed.has(item.id))
                .map(item => item.outerWidth),
            ...visibleFixed.map(item => item.outerWidth),
        ];
        if (widths.length === 0) return 0;
        const total = widths.reduce((sum, width) => sum + width, 0);
        // Every pair of adjacent flex children adds one gap.
        return total + gap * (widths.length - 1);
    };

    const limit = (Number(availableWidth) || 0) + OVERFLOW_SLACK_PX;
    if (neededWidth([]) <= limit) {
        return [];
    }

    const collapsedIds = [];
    for (const id of collapseOrder) {
        if (neededWidth(collapsedIds) <= limit) break;
        const item = visibleCollapsible.find(candidate => candidate.id === id);
        if (!item) continue; // hidden by another rule (e.g. docked mode)
        collapsedIds.push(id);
    }
    return collapsedIds;
}

// ============================================
// QUICK-MENU ITEM AVAILABILITY (pure rules)
//
// Both quick menus (Focus Mode ⋮ + titlebar ⋮) forward clicks to the real
// titlebar buttons. An item must only be offered when its action can still
// show something in the CURRENT mode — otherwise the click "works"
// invisibly: Settings opened a panel Focus Mode hides, Show All Notes hid
// the editor along with the notes panel (a blank window), and while docked
// Resize Window / Pin on Top / Show All Notes are silent no-ops.
// ============================================

/**
 * Actions that are silent no-ops while docked: the AppBar owns the window
 * geometry and z-order there, and the notes list is always visible.
 * (Their real handlers early-return on `state.isDocked`.)
 */
const DOCKED_NOOP_ACTION_IDS = new Set([
    'reset-size-btn-titlebar',
    'floating-top-toggle-btn',
    'notes-view-btn',
]);

/**
 * Actions whose destination panels Focus Mode hides by design
 * (`.app.focus-mode .settings-panel` / `.notes-panel` are display:none
 * in layout.css). Reached via the titlebar ⋮ menu's mirrored items.
 */
const FOCUS_MODE_UNREACHABLE_ACTION_IDS = new Set([
    'settings-btn',
    'notes-view-btn',
]);

/**
 * Can the mirrored action actually show something right now?
 *
 * @param {{id: string}|null} button - the real titlebar button, or null
 *   when the mirrored target does not exist (the item is never offered).
 * @param {{isDocked: boolean, isFocusMode: boolean}} mode - window mode.
 * @returns {boolean} whether the menu may offer the action.
 */
function isQuickMenuActionAvailable(button, mode) {
    if (!button) return false;
    if (mode.isDocked && DOCKED_NOOP_ACTION_IDS.has(button.id)) return false;
    if (mode.isFocusMode && FOCUS_MODE_UNREACHABLE_ACTION_IDS.has(button.id)) return false;
    return true;
}

/**
 * Which dividers stay visible, given the visibility of the items around
 * them. A divider survives only while the item groups on BOTH of its sides
 * kept a visible item, so whole groups disappearing never leaves a
 * dangling separator.
 *
 * @param {Array<Array<{isForwardItem: boolean, hidden: boolean}>>} sections
 *   the menu's item groups in order, split at the dividers.
 * @returns {boolean[]} one entry per divider (sections.length - 1):
 *   true = keep that divider visible.
 */
function computeDividerVisibility(sections) {
    const sectionHasVisibleItem = sections.map((section) =>
        section.some((el) => el.isForwardItem && !el.hidden));
    return sections.slice(0, -1).map((_, index) =>
        Boolean(sectionHasVisibleItem[index] && sectionHasVisibleItem[index + 1]));
}

/**
 * Should a mirrored toggle show its "on" dot? The state class is declared
 * per menu item via `data-toggle-class` and defaults to `active` — the class
 * most titlebar buttons toggle. The Dock item declares `pinned`, the class
 * the app really toggles on the sidebar button.
 *
 * @param {{classList: {contains: Function}}|null} target - the real button.
 * @param {{dataset: object}|null} item - the quick-menu item.
 * @returns {boolean} whether the dot should light.
 */
function isToggleTargetOn(target, item) {
    if (!item) return false;
    const stateClass = item.dataset?.toggleClass || 'active';
    return Boolean(target?.classList?.contains(stateClass));
}

// ============================================
// TITLEBAR OVERFLOW + QUICK MENUS CONTROLLER
//
// The DOM side of the ⋮ feature: the measure/probe policy, the two-pass ⋮
// budgeting, the collapse order and BOTH quick menus (Focus Mode ⋮ + the
// titlebar ⋮ overflow) live here, so the two menus can never drift apart.
// app.js keeps only wiring: the ResizeObserver attachment, event binding
// and out-of-band re-derives on mode changes.
// ============================================

/** Right-most buttons collapse first (order mirrors the titlebar layout). */
const TITLEBAR_COLLAPSE_ORDER = [
    'reset-size-btn-titlebar',
    'settings-btn',
    'peek-toggle-btn',
    'focus-toggle-btn',
    'typewriter-toggle-btn',
    'floating-top-toggle-btn',
    'notes-view-btn',
    'sidebar-toggle-btn',
];

/**
 * @param {object} deps
 * @param {Function} deps.getDom - accessor returning the live elements:
 *   { app, titlebar, overflowBtn, overflowPopup, focusMenuPopup }.
 * @param {Function} deps.isDocked - () => boolean — current dock state.
 * @param {Function} deps.isFocusMode - () => boolean — current focus state.
 * @param {Function} deps.hideTooltip - parks the shared tooltip; called when
 *   a menu closes so a tooltip on a now-hidden item never outlives its menu.
 * @returns {object} controller (update, scheduleUpdate, renderMenus,
 *   setFocusMenuVisible, isFocusMenuVisible, setOverflowMenuVisible,
 *   isOverflowMenuVisible, forwardItemClick, closeMenusOnOutsidePointerDown).
 */
function createTitlebarOverflowController({ getDom, isDocked, isFocusMode, hideTooltip }) {
    /** Last collapse decision — reused when re-deriving the ⋮ menu items. */
    let currentCollapsedIds = [];
    let updateFrame = null;

    /** Current window mode for the pure availability rules. */
    const currentMode = () => ({ isDocked: isDocked(), isFocusMode: isFocusMode() });

    /**
     * Reflect each toggle's current on/off state as a dot in a quick menu.
     * Both quick menus mirror the real buttons via `data-toggle-target`, and
     * each item names the state class its button toggles (`data-toggle-class`,
     * default `active`) so their dots stay in sync with one implementation.
     */
    function syncToggleState(root) {
        if (!root) return;
        root.querySelectorAll('[data-toggle-target]').forEach((item) => {
            const target = document.querySelector(item.dataset.toggleTarget);
            item.classList.toggle('is-on', isToggleTargetOn(target, item));
        });
    }

    /**
     * Sync one quick menu's items with reality. A forwarded item stays
     * visible only when the action is available in the current mode AND —
     * for the titlebar ⋮ overflow menu only (`collapsedIds` given) — its
     * button was actually collapsed into the menu.
     */
    function renderQuickMenuItems(root, collapsedIds = null) {
        if (!root) return;
        const collapsed = collapsedIds ? new Set(collapsedIds) : null;
        root.querySelectorAll('[data-forward-target]').forEach((item) => {
            const targetId = (item.dataset.forwardTarget || '').slice(1);
            const collapsedAway = collapsed !== null && !collapsed.has(targetId);
            item.hidden = collapsedAway
                || !isQuickMenuActionAvailable(document.getElementById(targetId), currentMode());
        });

        // Split the popup into sections at the dividers, then keep a divider
        // only when both of its neighboring sections still show an item.
        const sections = [[]];
        for (const child of root.children) {
            if (child.classList.contains('focus-menu-divider')) {
                sections.push([]);
            } else {
                sections[sections.length - 1].push(child);
            }
        }
        const dividerVisibility = computeDividerVisibility(sections.map((section) =>
            section.map((el) => ({
                isForwardItem: el.matches('[data-forward-target]'),
                hidden: el.hidden,
            }))));
        let dividerIndex = 0;
        for (const child of root.children) {
            if (!child.classList.contains('focus-menu-divider')) continue;
            child.hidden = !dividerVisibility[dividerIndex];
            dividerIndex += 1;
        }
    }

    function setFocusMenuVisible(visible) {
        const { focusMenuPopup } = getDom();
        if (!focusMenuPopup) return;
        // Re-derive item visibility from the current mode before showing, so
        // a dock/focus change since the last open can never leave stale
        // entries.
        if (visible) renderQuickMenuItems(focusMenuPopup);
        focusMenuPopup.hidden = !visible;
        // A tooltip parked on a now-hidden item must never outlive its menu.
        if (!visible) hideTooltip();
        if (visible) syncToggleState(focusMenuPopup);
    }

    function isFocusMenuVisible() {
        const { focusMenuPopup } = getDom();
        return Boolean(focusMenuPopup && !focusMenuPopup.hidden);
    }

    /**
     * Open/close the ⋮ overflow POPUP. Owns the popup's visibility and the
     * button's aria-expanded state only — the ⋮ button itself is shown by
     * apply() (it stays visible while buttons are collapsed, even when this
     * popup is closed).
     */
    function setOverflowMenuVisible(visible) {
        const { overflowBtn, overflowPopup } = getDom();
        overflowBtn?.setAttribute('aria-expanded', visible ? 'true' : 'false');
        if (overflowPopup) {
            overflowPopup.hidden = !visible;
            if (visible) {
                syncToggleState(overflowPopup);
            } else {
                // A tooltip parked on a now-hidden item must never outlive its menu.
                hideTooltip();
            }
        }
    }

    function isOverflowMenuVisible() {
        const { overflowPopup } = getDom();
        return Boolean(overflowPopup && !overflowPopup.hidden);
    }

    /**
     * ONE shared click forwarder for both quick menus (this used to be
     * copy-pasted twice in app.js): a menu item click closes its own menu
     * and clicks the real titlebar button — one implementation of every
     * action.
     *
     * @param {MouseEvent} event - the popup click event.
     * @param {'focus'|'overflow'} menu - which menu the click came from.
     * @returns {boolean} true when a menu item consumed the click.
     */
    function forwardItemClick(event, menu) {
        const item = event.target.closest('[data-forward-target]');
        if (!item) return false;
        event.stopPropagation();
        if (menu === 'focus') setFocusMenuVisible(false);
        else setOverflowMenuVisible(false);
        document.querySelector(item.dataset.forwardTarget)?.click();
        return true;
    }

    /**
     * Click anywhere else → close either quick menu (mousedown so it lands
     * before focus jumps).
     */
    function closeMenusOnOutsidePointerDown(event) {
        if (isFocusMenuVisible() &&
            !event.target.closest('#focus-menu-popup') &&
            !event.target.closest('#focus-menu-btn')) {
            setFocusMenuVisible(false);
        }
        if (isOverflowMenuVisible() &&
            !event.target.closest('#titlebar-overflow-popup') &&
            !event.target.closest('#titlebar-overflow-btn')) {
            setOverflowMenuVisible(false);
        }
    }

    /**
     * Apply a collapse decision: add `.is-collapsed` to the real buttons,
     * show their menu items in the ⋮ popup, and reveal the ⋮ button only
     * when at least one button actually collapsed.
     */
    function apply(collapsedIds) {
        const { overflowBtn, overflowPopup } = getDom();
        currentCollapsedIds = collapsedIds;
        const collapsed = new Set(collapsedIds);
        TITLEBAR_COLLAPSE_ORDER.forEach((id) => {
            document.getElementById(id)?.classList.toggle('is-collapsed', collapsed.has(id));
        });

        // Items mirror the collapsed buttons AND the current mode's
        // availability (see isQuickMenuActionAvailable) — a docked window
        // must not offer Resize.
        renderQuickMenuItems(overflowPopup, collapsedIds);

        // The ⋮ button is the affordance for collapsed buttons: it shows
        // whenever at least one button is collapsed, even while its popup is
        // closed.
        overflowBtn?.classList.toggle('is-visible', collapsed.size > 0);
        // The popup itself only opens by click; a re-measure keeps it open
        // only while something is still collapsed (widening past the fit
        // budget closes it, because its items would all be hidden).
        setOverflowMenuVisible(collapsed.size > 0 && isOverflowMenuVisible());
    }

    /**
     * Re-derive BOTH quick menus from the current mode — used on dock/focus
     * changes so a menu that is closed right now never reopens with stale
     * entries. The ⋮ menu is re-derived against the last collapse decision.
     */
    function renderMenus() {
        const { focusMenuPopup, overflowPopup } = getDom();
        renderQuickMenuItems(focusMenuPopup);
        renderQuickMenuItems(overflowPopup, currentCollapsedIds);
    }

    /**
     * Measure the titlebar and collapse the buttons that no longer fit into
     * the ⋮ overflow menu. Runs on every window/dock resize (via
     * ResizeObserver — applied synchronously, in the same frame as the
     * resize), focus-mode enter/exit and dock enter/exit.
     */
    function update() {
        const els = getDom();
        const bar = els.titlebar;
        if (!bar || !els.overflowBtn || !els.overflowPopup) return;

        // Never run inside Focus Mode: the real titlebar is display:none
        // there, so measurements would be meaningless and classes would leak.
        if (els.app?.classList.contains('focus-mode')) {
            apply([]);
            return;
        }

        const buttons = TITLEBAR_COLLAPSE_ORDER
            .map(id => document.getElementById(id))
            .filter(Boolean);
        // The drag strip's id and class are both `titlebar-drag` (index.html).
        // (A previous `.drag-area` selector here matched nothing, which
        // silently dropped the strip — and its two flex-gap slots — from the
        // fit budget.)
        const dragStrip = document.getElementById('titlebar-drag');
        const winControls = bar.querySelector('.win-controls');
        const saveIndicator = document.getElementById('save-indicator');

        // Buttons collapsed by THIS feature (`.is-collapsed`) and the
        // not-yet-revealed ⋮ affordance are display:none at measure time,
        // but the budget needs their NATURAL width. Probe them in one batch:
        // reveal → measure → restore all happen inside this single
        // synchronous turn, so nothing is painted mid-probe (no flicker) and
        // the widths are never stale — the ≤240px compact breakpoint resizes
        // every button, and a width remembered from the other regime would
        // under-reserve the row on the way back up and let the window
        // controls clip before the next measure reacts.
        const revealedButtons = [];
        buttons.forEach((el) => {
            if (el.classList.contains('is-collapsed')) {
                el.classList.remove('is-collapsed');
                revealedButtons.push(el);
            }
        });
        const overflowBtnWasHidden = !els.overflowBtn.classList.contains('is-visible');
        if (overflowBtnWasHidden) {
            // Inline `flex` beats the base `display: none` (no !important
            // there; the probe is undone right after measuring).
            els.overflowBtn.style.display = 'flex';
        }

        /**
         * Outer width = border-box width + horizontal margins, measured
         * fractionally — offsetWidth rounds to whole pixels, which
         * under-reserves the row on fractional display scales (Windows
         * 125% / 150%).
         */
        const measureItems = (elements) => elements.map((el) => {
            const style = getComputedStyle(el);
            // `.is-hidden` marks items hidden by OTHER features (docked
            // mode); any other display:none element is genuinely out of the
            // row. Own-collapsed buttons were revealed above, so they
            // measure here.
            if (el.classList.contains('is-hidden') || style.display === 'none') {
                return { id: el.id, hidden: true, outerWidth: 0 };
            }
            const rect = el.getBoundingClientRect();
            return {
                id: el.id,
                hidden: false,
                outerWidth: rect.width
                    + (parseFloat(style.marginLeft) || 0)
                    + (parseFloat(style.marginRight) || 0),
            };
        });

        const collapsible = measureItems(buttons);
        const winControlsItem = winControls ? measureItems([winControls])[0] : null;
        const overflowItem = measureItems([els.overflowBtn])[0];
        const fixedItems = [
            // The drag strip is a pure spacer whose guaranteed floor is 0
            // width (flex: 1, min-width: 0, no horizontal padding — see
            // .titlebar-drag in layout.css). It never leaves the row, so it
            // still costs its flex-gap slots; listing it at width 0 keeps
            // those slots in the budget without reserving any strip space.
            dragStrip ? { id: dragStrip.id, hidden: false, outerWidth: 0 } : null,
            saveIndicator ? measureItems([saveIndicator])[0] : null,
            overflowItem,
            winControlsItem,
        ].filter(Boolean);

        // Undo the probe — still inside the same turn, before any paint, but
        // strictly AFTER the measurements above: the budget needs the
        // collapsed buttons' NATURAL widths, so they must still be revealed
        // while `measureItems` runs. Undoing earlier would measure them as
        // `display: none` → hidden/zero-width → they silently drop out of
        // the fit budget and the next re-measure under-collapses by exactly
        // the buttons already collapsed (regression behind the peek-mode
        // e2e failures; see ticket 09 follow-up note).
        // apply() below re-establishes the final collapsed set.
        revealedButtons.forEach(el => el.classList.add('is-collapsed'));
        if (overflowBtnWasHidden) els.overflowBtn.style.display = '';

        // Decide from the FULL order on every measure: every button is
        // budgeted at its freshly probed natural width, so the desired
        // collapse set is re-derivable from scratch and the outcome is
        // stable — re-running the measure never flips buttons in and out of
        // the menu.
        const collapseOrder = TITLEBAR_COLLAPSE_ORDER;

        // Two passes over the same measured widths:
        //  - pass 1 models the row with every button visible and the ⋮ NOT in
        //    flow (hidden → no width, no flex-gap slot). If that row fits,
        //    nothing needs to collapse and the ⋮ stays hidden.
        //  - pass 2 models the row with the ⋮ revealed at its natural width,
        //    so the decision already reserves room (width + one extra
        //    flex-gap slot) for the affordance it is about to show. (The old
        //    pass 1 kept the hidden ⋮ in flow at 0px, which over-reserved
        //    its gap slots.)
        const barStyle = getComputedStyle(bar);
        const gap = parseFloat(barStyle.columnGap || barStyle.gap || '0');
        const available = bar.clientWidth
            - parseFloat(barStyle.paddingLeft || '0')
            - parseFloat(barStyle.paddingRight || '0');

        const measure = overflowBtnInFlow => computeTitlebarOverflow({
            availableWidth: available,
            gap,
            collapsible,
            fixed: fixedItems.map(item => item.id === overflowItem.id
                ? { ...item, hidden: !overflowBtnInFlow }
                : item),
            collapseOrder,
        });

        const collapsedIds = measure(false).length > 0 ? measure(true) : [];
        apply(collapsedIds);
    }

    /** Coalesce out-of-band re-measures (focus/dock toggles) into one per frame. */
    function scheduleUpdate() {
        if (updateFrame) {
            cancelAnimationFrame(updateFrame);
        }
        updateFrame = requestAnimationFrame(() => {
            updateFrame = null;
            update();
        });
    }

    return {
        update,
        scheduleUpdate,
        renderMenus,
        setFocusMenuVisible,
        isFocusMenuVisible,
        setOverflowMenuVisible,
        isOverflowMenuVisible,
        forwardItemClick,
        closeMenusOnOutsidePointerDown,
    };
}

module.exports = {
    computeTitlebarOverflow,
    OVERFLOW_SLACK_PX,
    isQuickMenuActionAvailable,
    computeDividerVisibility,
    isToggleTargetOn,
    createTitlebarOverflowController,
};
