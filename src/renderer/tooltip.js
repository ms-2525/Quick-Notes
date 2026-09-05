/**
 * Shared hover tooltips (pure helpers + DOM controller).
 *
 * One tooltip element serves every control that opts in via data attributes:
 *   - `data-tooltip`  — the label shown in the tooltip (titlebar buttons).
 *   - `data-shortcut` — the keyboard shortcut, e.g. "Ctrl+Shift+T", rendered
 *     as key chips (titlebar buttons).
 *   - `data-forward-target` — ⋮ menu items forward their click to a real
 *     titlebar button; their tooltip inherits BOTH the label and the
 *     shortcut from that button, so every tooltip is written exactly once
 *     (on the real button) and menu items always match what their button
 *     shows — including live labels like "Always on top: on".
 *
 * The tooltip appears after `delayMs` of uninterrupted hover (or keyboard
 * focus) and hides on leave, click, scroll, Escape and window blur. Pure
 * helpers are exported separately so the rules stay unit-testable; the
 * controller is the only piece that touches the DOM.
 */

const { computeAnchoredPopupPosition } = require('./popup-position.js');

/** Elements matching this selector can host a tooltip. ⋮ menu items qualify
 * through their data-forward-target: they inherit everything from the real
 * button they point at. */
const TOOLTIP_SOURCE_SELECTOR = '[data-tooltip], [data-shortcut], [data-forward-target]';

/** Default hover delay before the tooltip appears. */
const DEFAULT_DELAY_MS = 800;

/**
 * The real button a ⋮ menu item forwards its click to (or null).
 *
 * @param {Element} el - tooltip source element.
 * @param {Document} doc - document used to resolve `data-forward-target`.
 * @returns {Element|null}
 */
function resolveForwardTarget(el, doc) {
    const forwardSelector = el?.dataset?.forwardTarget;
    if (!forwardSelector || !doc || typeof doc.querySelector !== 'function') {
        return null;
    }
    return doc.querySelector(forwardSelector);
}

/**
 * Label for a tooltip: the control's own `data-tooltip`, or — for ⋮ menu
 * items — the label of the real button they forward their click to. Keeping
 * the label on the real button means the button and its ⋮ menu item always
 * show the same tooltip, including live labels like "Always on top: on".
 *
 * @param {Element} el - tooltip source element.
 * @param {Document} doc - document used to resolve `data-forward-target`.
 * @returns {string|null}
 */
function resolveTooltipLabel(el, doc) {
    return el?.dataset?.tooltip
        || resolveForwardTarget(el, doc)?.dataset?.tooltip
        || null;
}

/**
 * Shortcut keys for a control: its own `data-shortcut`, or — for ⋮ menu
 * items — the shortcut of the real button they forward their click to.
 *
 * @param {Element} el - tooltip source element.
 * @param {Document} doc - document used to resolve `data-forward-target`.
 * @returns {string|null} the shortcut string, or null when there is none.
 */
function resolveShortcutKeys(el, doc) {
    return el?.dataset?.shortcut
        || resolveForwardTarget(el, doc)?.dataset?.shortcut
        || null;
}

/**
 * Split a shortcut string into individual key chips: "Ctrl+Shift+T" →
 * ["Ctrl", "Shift", "T"]. A plain key ("F11") stays a single chip.
 *
 * @param {string|undefined} shortcut
 * @returns {string[]}
 */
function splitShortcutKeys(shortcut) {
    if (typeof shortcut !== 'string' || !shortcut.trim()) return [];
    return shortcut
        .split('+')
        .map(part => part.trim())
        .filter(Boolean);
}

/**
 * Decide what a tooltip shows: the control's name plus, when the action has
 * one, its keyboard shortcut. A label is required — an unlabeled control
 * gets no tooltip (every tooltip source in index.html declares one).
 *
 * @param {object} params
 * @param {string} [params.label] - control name (`data-tooltip`).
 * @param {string} [params.shortcut] - resolved shortcut keys.
 * @returns {{text: string, shortcut: string|null}|null} null = no tooltip.
 */
function pickTooltipContent({ label, shortcut } = {}) {
    const text = typeof label === 'string' ? label.trim() : '';
    if (!text) return null;
    return { text, shortcut: shortcut || null };
}

/**
 * Build the tooltip controller: one element, delegated listeners, zero
 * per-button wiring. The whole app shares this single instance.
 *
 * @param {object} [params]
 * @param {Document} [params.doc] - injectable document (tests).
 * @param {number} [params.delayMs] - hover delay before showing.
 * @returns {{hide: () => void, destroy: () => void}}
 */
function createTooltipController({ doc = document, delayMs = DEFAULT_DELAY_MS } = {}) {
    if (!doc || typeof doc.createElement !== 'function') {
        // Nowhere to render (e.g. a non-DOM test environment) — stay inert.
        return { hide() {}, destroy() {} };
    }

    let timer = null;
    let target = null;

    const tooltip = doc.createElement('div');
    tooltip.id = 'app-tooltip';
    tooltip.className = 'app-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    (doc.body || doc.documentElement).appendChild(tooltip);

    const view = doc.defaultView;

    function clearTimer() {
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
    }

    /** Hide now and forget the tracked control. */
    function hide() {
        clearTimer();
        target = null;
        tooltip.hidden = true;
    }

    /** Restart the hover clock for a (new) control. */
    function schedule(el) {
        if (el === target) return; // moving between children of the same control
        clearTimer();
        target = el;
        tooltip.hidden = true;
        timer = setTimeout(() => show(el), delayMs);
    }

    function show(el) {
        timer = null;
        // The control may have vanished while we waited (a ⋮ menu closed, a
        // mode switched). Only show while the element is actually on screen.
        if (!el || !el.isConnected || el.getClientRects().length === 0) {
            hide();
            return;
        }

        const content = pickTooltipContent({
            label: resolveTooltipLabel(el, doc),
            shortcut: resolveShortcutKeys(el, doc),
        });
        if (!content) {
            hide();
            return;
        }

        // textContent only — tooltip labels are content, never markup.
        tooltip.textContent = '';
        if (content.text) {
            const textEl = doc.createElement('span');
            textEl.className = 'app-tooltip-text';
            textEl.textContent = content.text;
            tooltip.appendChild(textEl);
        }
        const keys = splitShortcutKeys(content.shortcut);
        if (keys.length > 0) {
            const keysEl = doc.createElement('span');
            keysEl.className = 'app-tooltip-keys';
            for (const key of keys) {
                const kbd = doc.createElement('kbd');
                kbd.textContent = key;
                keysEl.appendChild(kbd);
            }
            tooltip.appendChild(keysEl);
        }

        tooltip.hidden = false;
        const rect = el.getBoundingClientRect();
        const width = tooltip.offsetWidth || 0;
        const height = tooltip.offsetHeight || 0;
        // Center on the control, then let the shared popup math clamp the
        // viewport edges and flip below the control when there is no
        // headroom (the titlebar sits at the top of the window, so it always
        // flips there; menu items near the top flip contextually).
        const position = computeAnchoredPopupPosition({
            anchorTop: rect.top,
            anchorBottom: rect.bottom,
            anchorLeft: rect.left + rect.width / 2 - width / 2,
            popupWidth: width,
            popupHeight: height,
            viewportWidth: doc.documentElement ? doc.documentElement.clientWidth : 0,
        });
        tooltip.style.left = `${Math.round(position.left)}px`;
        tooltip.style.top = `${Math.round(position.top)}px`;
    }

    function onHoverSourceChange(event) {
        const el = event.target?.closest?.(TOOLTIP_SOURCE_SELECTOR);
        if (el) schedule(el);
    }

    function onLeave(event) {
        if (!target) return;
        const related = event.relatedTarget;
        // A bubbled pointerout from a child, or focus moving within the same
        // control, does not count as leaving.
        if (related && target.contains(related)) return;
        hide();
    }

    function onKeyDown(event) {
        if (event.key === 'Escape') hide();
    }

    doc.addEventListener('pointerover', onHoverSourceChange);
    doc.addEventListener('pointerout', onLeave);
    // A press means intent to act (and may close a menu) — never linger.
    doc.addEventListener('pointerdown', hide, true);
    // Keyboard parity: focused controls get the same tooltip after the delay.
    doc.addEventListener('focusin', onHoverSourceChange);
    doc.addEventListener('focusout', onLeave);
    // Any scroll (captured, so inner scrollable strips count) invalidates
    // the tooltip's anchored position.
    doc.addEventListener('scroll', hide, true);
    doc.addEventListener('keydown', onKeyDown);
    view?.addEventListener('blur', hide);

    function destroy() {
        clearTimer();
        doc.removeEventListener('pointerover', onHoverSourceChange);
        doc.removeEventListener('pointerout', onLeave);
        doc.removeEventListener('pointerdown', hide, true);
        doc.removeEventListener('focusin', onHoverSourceChange);
        doc.removeEventListener('focusout', onLeave);
        doc.removeEventListener('scroll', hide, true);
        doc.removeEventListener('keydown', onKeyDown);
        view?.removeEventListener('blur', hide);
        tooltip.remove();
    }

    return { hide, destroy };
}

module.exports = {
    DEFAULT_DELAY_MS,
    TOOLTIP_SOURCE_SELECTOR,
    createTooltipController,
    pickTooltipContent,
    resolveShortcutKeys,
    resolveTooltipLabel,
    splitShortcutKeys,
};

