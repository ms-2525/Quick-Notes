/**
 * Tags feature: pure domain rules + UI controller.
 *
 * Callers inject persistence so tag changes use the same pending-save path
 * as body/title edits (no parallel write path).
 */

const { computeAnchoredPopupPosition } = require('./popup-position.js');

const TAG_NAME_PATTERN = /[^a-z0-9_-]/g;
const HASHTAG_PATTERN = /#[a-zA-Z0-9_-]+/g;

function sanitizeTagName(raw) {
    if (typeof raw !== 'string') {
        return '';
    }
    return raw.trim().toLowerCase().replace(TAG_NAME_PATTERN, '');
}

function limitTags(tags, maxTags) {
    const list = Array.isArray(tags) ? tags : [];
    const seen = new Set();
    const result = [];
    for (const tag of list) {
        const clean = sanitizeTagName(tag);
        if (!clean || seen.has(clean)) {
            continue;
        }
        seen.add(clean);
        result.push(clean);
        if (result.length >= maxTags) {
            break;
        }
    }
    return result;
}

/**
 * Hashtags from note HTML/plain content (legacy / content fallback).
 */
function extractTagsFromContent(content, maxTags) {
    if (!content) {
        return [];
    }
    const text = String(content).replace(/<[^>]*>/g, ' ');
    const matches = text.match(HASHTAG_PATTERN);
    if (!matches) {
        return [];
    }
    return limitTags(
        matches.map(match => match.substring(1)),
        maxTags
    );
}

/**
 * Prefer the tags stored on the note; fall back to content hashtags.
 * `note.tags` is the single source of truth — there is no parallel map.
 */
function resolveNoteTags(note, maxTags) {
    if (Array.isArray(note?.tags) && note.tags.length > 0) {
        return limitTags(note.tags, maxTags);
    }
    return extractTagsFromContent(note?.content, maxTags);
}

function collectAllTags(notes, isNoteDeleted, maxTags) {
    const tagSet = new Set();
    (notes || [])
        .filter(note => !isNoteDeleted(note))
        .forEach(note => {
            limitTags(note?.tags, maxTags).forEach(tag => tagSet.add(tag));
            extractTagsFromContent(note?.content, maxTags).forEach(tag => tagSet.add(tag));
        });

    return Array.from(tagSet).sort();
}

/**
 * Toggle membership. Returns { tags, changed }.
 * Adding when already at maxTags is a no-op (changed: false).
 */
function toggleTagMembership(currentTags, tag, maxTags) {
    const clean = sanitizeTagName(tag);
    if (!clean) {
        return { tags: limitTags(currentTags, maxTags), changed: false };
    }

    const tags = limitTags(currentTags, maxTags);
    if (tags.includes(clean)) {
        return { tags: tags.filter(t => t !== clean), changed: true };
    }
    if (tags.length >= maxTags) {
        return { tags, changed: false };
    }
    return { tags: [...tags, clean], changed: true };
}

/**
 * Add a tag. Returns { tags, changed, reason? }.
 * reason: 'empty' | 'at-limit' | 'duplicate' when unchanged.
 */
function addTagToList(currentTags, tag, maxTags) {
    const clean = sanitizeTagName(tag);
    if (!clean) {
        return { tags: limitTags(currentTags, maxTags), changed: false, reason: 'empty' };
    }

    const tags = limitTags(currentTags, maxTags);
    if (tags.length >= maxTags) {
        return { tags, changed: false, reason: 'at-limit' };
    }
    if (tags.includes(clean)) {
        return { tags, changed: false, reason: 'duplicate' };
    }
    return { tags: [...tags, clean], changed: true };
}

/**
 * UI + mutation controller. Keeps tag DOM and rules out of the main orchestrator.
 */
function createTagsController({
    maxTags,
    escapeHtml,
    getDom,
    getSelectedTag,
    setSelectedTag,
    getCurrentNote,
    getNotes,
    isNoteDeleted,
    onNotesListChanged,
    markDirtyAndFlush,
    onPersistError,
    closeColorPopup,
}) {
    function dom() {
        return getDom() || {};
    }

    function resolveTags(note) {
        return note ? resolveNoteTags(note, maxTags) : [];
    }

    function updateSelectedTagsMini(tags) {
        const d = dom();
        if (!d.selectedTagsDisplay) {
            return;
        }

        const list = limitTags(tags, maxTags);
        const dotsHtml = list
            .map(() => '<span class="mini-tag"></span>')
            .join('');
        const countHtml = list.length > 0
            ? `<span class="tag-count-display">${list.length}</span>`
            : '';

        d.selectedTagsDisplay.innerHTML = dotsHtml + countHtml;

        if (d.tagSelectorBtn && !getSelectedTag()) {
            // Shared tooltip (data-tooltip), like every bottom-bar button.
            d.tagSelectorBtn.dataset.tooltip = list.length > 0
                ? `Tags: ${list.map(t => `#${t}`).join(', ')}`
                : `Add tags (max ${maxTags})`;
        }
    }

    function updateFilterIndicator() {
        const d = dom();
        if (!d.tagSelectorBtn) {
            return;
        }
        const selected = getSelectedTag();
        d.tagSelectorBtn.classList.toggle('filter-active', !!selected);

        // The mini display always follows the current note — a filter only
        // changes the tooltip, never stale dots next to the note.
        const current = getCurrentNote();
        updateSelectedTagsMini(current ? resolveTags(current) : []);

        if (selected) {
            // Shared tooltip (data-tooltip), like every bottom-bar button.
            d.tagSelectorBtn.dataset.tooltip = `Filter: #${selected} (click to manage tags)`;
        }
    }

    function setFilterVisible(visible) {
        const d = dom();
        if (!d.tagFilterDropdown) {
            return;
        }
        d.tagFilterDropdown.classList.toggle('visible', visible);
        if (d.tagFilterBtn) {
            d.tagFilterBtn.classList.toggle('active', visible);
        }
    }

    function isFilterOpen() {
        const d = dom();
        return Boolean(d.tagFilterDropdown?.classList.contains('visible'));
    }

    function isSelectorOpen() {
        const d = dom();
        return Boolean(d.tagSelectorDropdown && !d.tagSelectorDropdown.hidden);
    }

    function setSelectorVisible(visible) {
        const d = dom();
        if (!d.tagSelectorDropdown || !d.tagSelectorBtn) {
            return;
        }

        if (visible) {
            const rect = d.tagSelectorBtn.getBoundingClientRect();
            const popupWidth = 150;
            const popupHeight = 140;

            // Anchor the dropdown above the button, clamped inside the window
            // and flipped below when there is no headroom — the shared popup
            // rule (see renderer/popup-position.js).
            const { left, top } = computeAnchoredPopupPosition({
                anchorTop: rect.top,
                anchorBottom: rect.bottom,
                anchorLeft: rect.left,
                popupWidth,
                popupHeight,
                viewportWidth: window.innerWidth,
            });

            d.tagSelectorDropdown.style.cssText =
                `position:absolute;left:${left}px;top:${top}px;width:${popupWidth}px;max-height:${popupHeight}px;`;
            d.tagSelectorDropdown.hidden = false;
        } else {
            d.tagSelectorDropdown.hidden = true;
        }

        d.tagSelectorBtn.classList.toggle('active', visible);

        if (visible && d.newTagInput) {
            setTimeout(() => d.newTagInput.focus(), 10);
        }
    }

    function renderFilterDropdown() {
        const d = dom();
        if (!d.tagFilterDropdown) {
            return;
        }

        const tags = collectAllTags(getNotes(), isNoteDeleted, maxTags);
        const selected = getSelectedTag();
        const fragment = document.createDocumentFragment();

        if (tags.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'tag-filter-item';
            empty.textContent = 'No tags yet';
            empty.style.color = 'var(--text-muted)';
            empty.style.cursor = 'default';
            fragment.appendChild(empty);
        } else {
            tags.forEach(tag => {
                const item = document.createElement('div');
                item.className = 'tag-filter-item';
                if (selected === tag) {
                    item.classList.add('active');
                }
                item.innerHTML = `<span>#${escapeHtml(tag)}</span>${selected === tag ? '✓' : ''}`;
                item.dataset.tagAction = 'select';
                item.dataset.tag = tag;
                fragment.appendChild(item);
            });

            if (selected) {
                const clear = document.createElement('div');
                clear.className = 'tag-filter-item tag-filter-clear';
                clear.textContent = 'Clear filter';
                clear.dataset.tagAction = 'clear';
                fragment.appendChild(clear);
            }
        }

        d.tagFilterDropdown.innerHTML = '';
        d.tagFilterDropdown.appendChild(fragment);
    }

    function renderSelector() {
        const d = dom();
        if (!d.tagSelectorList || !d.tagCount) {
            return;
        }

        const current = getCurrentNote();
        if (!current) {
            if (d.tagSelectorDropdown) {
                d.tagSelectorDropdown.hidden = true;
            }
            return;
        }

        const selectedTags = resolveTags(current);
        const allTags = collectAllTags(getNotes(), isNoteDeleted, maxTags);

        d.tagCount.textContent = `${selectedTags.length}/${maxTags}`;
        d.tagCount.classList.toggle('at-limit', selectedTags.length >= maxTags);

        const fragment = document.createDocumentFragment();

        if (allTags.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'tag-selector-item';
            empty.textContent = 'No tags yet';
            empty.style.color = 'var(--text-muted)';
            empty.style.cursor = 'default';
            fragment.appendChild(empty);
        } else {
            allTags.forEach(tag => {
                const isSelected = selectedTags.includes(tag);
                const item = document.createElement('div');
                item.className = 'tag-selector-item';
                if (isSelected) {
                    item.classList.add('selected');
                }

                item.innerHTML = `
                <span>#${escapeHtml(tag)}</span>
                ${isSelected ? '<span class="checkmark">✓</span>' : ''}
            `;

                item.dataset.tagAction = 'toggle';
                item.dataset.tag = tag;
                fragment.appendChild(item);
            });
        }

        d.tagSelectorList.innerHTML = '';
        d.tagSelectorList.appendChild(fragment);
        updateSelectedTagsMini(selectedTags);
    }

    function selectTag(tag) {
        setSelectedTag(tag);
        setFilterVisible(false);
        onNotesListChanged?.();
        updateFilterIndicator();
    }

    function toggleFilter() {
        const d = dom();
        if (!d.tagFilterDropdown) {
            return;
        }
        const willShow = !isFilterOpen();
        setFilterVisible(willShow);
        if (willShow) {
            renderFilterDropdown();
        }
    }

    async function applyTagsToCurrentNote(nextTags) {
        const current = getCurrentNote();
        if (!current) {
            return false;
        }

        current.tags = nextTags;
        current.updatedAt = new Date().toISOString();

        renderSelector();
        onNotesListChanged?.();

        try {
            const saved = await markDirtyAndFlush(current.id);
            if (!saved) {
                onPersistError?.();
                return false;
            }
            return true;
        } catch {
            onPersistError?.();
            return false;
        }
    }

    async function toggleTagForCurrentNote(tag) {
        const current = getCurrentNote();
        if (!current) {
            return;
        }

        const { tags, changed } = toggleTagMembership(resolveTags(current), tag, maxTags);
        if (!changed) {
            return;
        }

        await applyTagsToCurrentNote(tags);
    }

    async function createNewTagFromInput() {
        const d = dom();
        if (!d.newTagInput) {
            return;
        }

        const raw = d.newTagInput.value;
        const current = getCurrentNote();
        if (!current) {
            return;
        }

        const { tags, changed, reason } = addTagToList(resolveTags(current), raw, maxTags);

        if (!changed) {
            if (reason === 'at-limit' || reason === 'duplicate') {
                d.newTagInput.value = '';
            }
            return;
        }

        d.newTagInput.value = '';
        await applyTagsToCurrentNote(tags);
    }

    function handleOutsideClick(target) {
        const d = dom();

        if (d.tagFilterDropdown && isFilterOpen()) {
            const insideFilter =
                d.tagFilterDropdown.contains(target) ||
                (d.tagFilterBtn && d.tagFilterBtn.contains(target));
            if (!insideFilter) {
                setFilterVisible(false);
            }
        }

        if (d.tagSelectorDropdown && isSelectorOpen() && d.tagSelectorBtn) {
            const insideSelector =
                d.tagSelectorDropdown.contains(target) ||
                d.tagSelectorBtn.contains(target);
            if (!insideSelector) {
                setSelectorVisible(false);
            }
        }
    }

    function bindEvents(on) {
        const d = dom();

        if (d.tagFilterBtn) {
            on(d.tagFilterBtn, 'click', e => {
                e.stopPropagation();
                toggleFilter();
            });
        }

        // Close filter when clicking outside (document-level; selector uses handleOutsideClick).
        on(document, 'click', e => {
            const els = dom();
            if (
                els.tagFilterDropdown &&
                isFilterOpen() &&
                !els.tagFilterDropdown.contains(e.target) &&
                els.tagFilterBtn &&
                !els.tagFilterBtn.contains(e.target)
            ) {
                setFilterVisible(false);
            }
        });

        if (d.tagSelectorBtn) {
            on(d.tagSelectorBtn, 'click', e => {
                e.stopPropagation();
                e.preventDefault();
                const isOpen = isSelectorOpen();
                closeColorPopup?.();
                if (isOpen) {
                    setSelectorVisible(false);
                } else {
                    renderSelector();
                    setSelectorVisible(true);
                }
            });
        }

        if (d.addNewTagBtn) {
            on(d.addNewTagBtn, 'click', e => {
                e.stopPropagation();
                void createNewTagFromInput();
            });
        }

        if (d.newTagInput) {
            on(d.newTagInput, 'keydown', e => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    void createNewTagFromInput();
                }
            });
        }

        // The "max N" copy is written from the runtime constant so the UI can
        // never disagree with CONSTANTS.MAX_TAGS_PER_NOTE.
        if (d.tagSelectorDropdown) {
            const label = d.tagSelectorDropdown.querySelector('.tag-selector-header span');
            if (label) label.textContent = `Tags (max ${maxTags})`;
        }
        if (d.tagCount) d.tagCount.textContent = `0/${maxTags}`;

        // One delegated listener per dynamic list (same pattern as the
        // notes-list data-note-action rows). Chips carry data-tag-action /
        // data-tag, set at render time; the containers never re-bind.
        on(d.tagFilterDropdown, 'click', e => {
            const item = e.target?.closest?.('[data-tag-action]');
            if (!item) return;
            selectTag(item.dataset.tagAction === 'clear' ? null : item.dataset.tag);
        });
        on(d.tagSelectorList, 'click', e => {
            const item = e.target?.closest?.('[data-tag-action="toggle"]');
            if (item?.dataset.tag) {
                void toggleTagForCurrentNote(item.dataset.tag);
            }
        });
    }

    return {
        bindEvents,
        createNewTagFromInput,
        getSelectedTag,
        handleOutsideClick,
        isSelectorOpen,
        renderSelector,
        resolveTags,
        selectTag,
        setFilterVisible,
        setSelectorVisible,
        toggleFilter,
        toggleTagForCurrentNote,
        updateFilterIndicator,
    };
}

module.exports = {
    addTagToList,
    collectAllTags,
    createTagsController,
    extractTagsFromContent,
    limitTags,
    resolveNoteTags,
    sanitizeTagName,
    toggleTagMembership,
};
