/**
 * Dock-split math (pure — DOM measuring, pointer capture and the
 * `--dock-editor-ratio` style write live in app.js).
 *
 * While docked, the main layout splits into an editor pane (top) and the
 * notes pane (bottom), separated by a draggable splitter. Dragging the
 * splitter moves that boundary: this module turns a pointer position into
 * the editor's percentage of the layout height under the DOCK_SPLIT rules
 * from src/constants.js (passed in as `limits`).
 *
 * Two different clamps protect two different things:
 *  - `ratioFromPointer` clamps the EDITOR HEIGHT in pixels (the editor's
 *    own minimum, and a maximum derived from the notes pane's minimum plus
 *    the splitter) so neither pane can be dragged out of view;
 *  - `clampDockRatio` clamps the resulting RATIO percentage into
 *    [MIN_RATIO, MAX_RATIO] so a ratio can never collapse a pane on unusual
 *    window heights. It is the single owner of that rule — app.js routes
 *    every dock-split ratio write through it.
 *
 * Both fall back instead of throwing: a nonsensical pointer value (NaN from
 * a synthetic event) keeps the ratio the layout already had.
 */

/**
 * Editor pane percentage for a dock-split drag position.
 *
 * @param {object} params
 * @param {number} params.clientY - pointer Y position (viewport space).
 * @param {number} params.layoutTop - main layout top edge (viewport space).
 * @param {number} params.layoutHeight - main layout height in px (must be
 *   > 0; the orchestrator guards this before calling).
 * @param {number} params.splitterHeight - measured splitter height, or the
 *   DRAG_HANDLE_PX fallback when it cannot be measured.
 * @param {number} params.currentRatio - ratio before this drag step; kept
 *   when the pointer position is unusable.
 * @param {object} params.limits - CONSTANTS.DOCK_SPLIT from src/constants.js.
 * @param {Function} params.clampNumber - the shared clamp
 *   (src/constants.js), injected like the other renderer controllers do.
 * @returns {number} editor pane percentage of the layout height — NOT yet
 *   clamped against MIN/MAX_RATIO (that is clampDockRatio's job).
 */
function ratioFromPointer({
    clientY,
    layoutTop,
    layoutHeight,
    splitterHeight,
    currentRatio,
    limits,
    clampNumber,
}) {
    const minEditorHeight = limits.MIN_EDITOR_PX;
    const maxEditorHeight = Math.max(
        minEditorHeight,
        layoutHeight - limits.MIN_NOTES_PX - splitterHeight
    );
    const fallbackEditorHeight = layoutHeight * (currentRatio / 100);
    // Aim at the splitter's center line, not its top edge: the editor's
    // bottom boundary follows the middle of the strip under the pointer.
    const pointerEditorHeight = clientY - layoutTop - splitterHeight / 2;
    const clampedEditorHeight = clampNumber(
        pointerEditorHeight,
        minEditorHeight,
        maxEditorHeight,
        fallbackEditorHeight
    );
    return (clampedEditorHeight / layoutHeight) * 100;
}

/**
 * Clamp a dock-split ratio into [MIN_RATIO, MAX_RATIO], falling back to
 * DEFAULT_RATIO for non-numeric values. Single owner of the ratio rule —
 * every dock-split ratio write (drag steps, dock-state restore) clamps
 * through here.
 *
 * @param {number} value - candidate ratio percentage.
 * @param {object} limits - CONSTANTS.DOCK_SPLIT from src/constants.js.
 * @param {Function} clampNumber - the shared clamp (src/constants.js).
 * @returns {number} ratio percentage within the allowed band.
 */
function clampDockRatio(value, limits, clampNumber) {
    return clampNumber(value, limits.MIN_RATIO, limits.MAX_RATIO, limits.DEFAULT_RATIO);
}

module.exports = { ratioFromPointer, clampDockRatio };
