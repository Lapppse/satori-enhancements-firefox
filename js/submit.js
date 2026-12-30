(function () {
    'use strict';

    const DEFAULT_QUICK_EXTENSIONS = [
        'c',
        'cpp',
        'py',
        'asm',
        'sql',
        'java',
        'rs',
        'go',
    ];

    /**
     * Parse a comma-separated extension list into sanitized lowercase extensions.
     * @param {string|string[]|undefined} raw
     * @returns {string[]}
     */
    function parseQuickExtensions(raw) {
        const items = Array.isArray(raw)
            ? raw
            : typeof raw === 'string'
              ? raw.split(',')
              : [];
        const result = [];
        const seen = new Set();
        for (const item of items) {
            const cleaned = String(item)
                .trim()
                .replace(/^\.+/, '')
                .toLowerCase();
            if (cleaned && /^[a-z0-9]+$/.test(cleaned) && !seen.has(cleaned)) {
                seen.add(cleaned);
                result.push(cleaned);
            }
        }
        return result.length > 0 ? result : [...DEFAULT_QUICK_EXTENSIONS];
    }

    const MAX_DETECT_CHARS = 8192;
    const SYNC_HIGHLIGHT_MAX_CHARS = 32768;
    const DEFAULT_TAB_SIZE = 4;
    const DEFAULT_PROBLEM_CHOOSER = 'custom';
    const STATUS_PRIORITY_TO_KIND = Object.assign(Object.create(null), {
        1: 'que',
        2: 'ok',
        3: 'int',
        4: 'err',
    });

    /**
     * Normalize problem chooser mode to 'custom' or 'native'.
     * @param {unknown} value
     * @returns {'custom'|'native'}
     */
    function normalizeProblemChooserMode(value) {
        return value === 'native' ? 'native' : DEFAULT_PROBLEM_CHOOSER;
    }

    /**
     * Return button label and tooltip metadata for the Submit problem chooser view switcher.
     * @param {unknown} mode
     * @returns {{ mode: 'custom'|'native', isCustom: boolean, buttonLabel: string, title: string }}
     */
    function getProblemChooserToggleMeta(mode) {
        const normalized = normalizeProblemChooserMode(mode);
        const isCustom = normalized === 'custom';
        return {
            mode: normalized,
            isCustom,
            buttonLabel: isCustom ? 'Native view' : 'Custom view',
            title: isCustom
                ? 'Switch to browser-native problem view'
                : 'Switch to searchable custom problem view',
        };
    }

    /**
     * Extract problem code from a Satori `<option>` label (e.g. "A - Title", "Z1: Foo", "A").
     * @param {string} label
     * @returns {string}
     */
    function extractProblemCodeFromOption(label) {
        const trimmed = String(label ?? '').trim();
        if (!trimmed) {
            return '';
        }
        const sepMatch = /^([^\s:–—-]+(?:\*)?)(?:\s*[-–—:]\s*|\s+|$)/.exec(
            trimmed,
        );
        return sepMatch ? sepMatch[1].trim() : trimmed;
    }

    /**
     * Filter problem chooser options by diacritic-insensitive search query and
     * cached solve status (`all` | `unsolved` | `solved`).
     * @param {Array<{ value: string, label: string, code?: string }>} options
     * @param {string} query
     * @param {'all'|'unsolved'|'solved'} statusFilter
     * @param {Record<string, number>|null|undefined} statuses
     * @param {(text: string) => string} normalizeFn
     * @returns {Array<{ value: string, label: string, code: string, statusKind: 'ok'|'err'|'que'|'int'|null }>}
     */
    function filterProblemOptions(
        options,
        query,
        statusFilter,
        statuses,
        normalizeFn,
    ) {
        const list = Array.isArray(options) ? options : [];
        const norm =
            typeof normalizeFn === 'function'
                ? normalizeFn
                : (s) => String(s ?? '').toLowerCase();
        const normalizedQuery = norm(query || '').trim();
        const tokens = normalizedQuery ? normalizedQuery.split(/\s+/) : [];
        const statusMap =
            statuses && typeof statuses === 'object' ? statuses : null;

        const results = [];
        for (const opt of list) {
            if (!opt || !opt.value) {
                continue;
            }
            const label = String(opt.label ?? '').trim();
            const code =
                typeof opt.code === 'string' && opt.code.trim() !== ''
                    ? opt.code.trim()
                    : extractProblemCodeFromOption(label);
            const rawStatus =
                statusMap && Object.hasOwn(statusMap, code)
                    ? statusMap[code]
                    : null;
            const statusKind =
                rawStatus !== null &&
                Object.hasOwn(STATUS_PRIORITY_TO_KIND, rawStatus)
                    ? STATUS_PRIORITY_TO_KIND[rawStatus]
                    : null;

            if (statusFilter === 'solved' && statusKind !== 'ok') {
                continue;
            }
            if (statusFilter === 'unsolved' && statusKind === 'ok') {
                continue;
            }

            if (tokens.length > 0) {
                const haystack = norm(label);
                let allMatch = true;
                for (const token of tokens) {
                    if (!haystack.includes(token)) {
                        allMatch = false;
                        break;
                    }
                }
                if (!allMatch) {
                    continue;
                }
            }

            results.push({
                value: String(opt.value),
                label,
                code,
                statusKind,
            });
        }
        return results;
    }

    /**
     * Normalize tab width to 2 or 4 spaces (default 4).
     * @param {unknown} value
     * @returns {2|4}
     */
    function normalizeTabSize(value) {
        return Number(value) === 2 ? 2 : DEFAULT_TAB_SIZE;
    }

    /**
     * Extract a sanitized lowercase file extension from a filename for syntax highlighting.
     * @param {string|null|undefined} filename
     * @returns {string|null}
     */
    function extractLanguageFromFilename(filename) {
        const trimmed = String(filename ?? '').trim();
        const dotIdx = trimmed.lastIndexOf('.');
        if (dotIdx <= 0 || dotIdx === trimmed.length - 1) {
            return null;
        }
        const ext = trimmed.slice(dotIdx + 1).toLowerCase();
        return /^[a-z0-9+_-]+$/.test(ext) ? ext : null;
    }

    /**
     * Compute a Tab / Shift+Tab edit descriptor for single-caret or multi-line selection.
     * @param {string} value
     * @param {number} start
     * @param {number} end
     * @param {boolean} shiftKey
     * @param {number} [tabSize=4]
     * @returns {{ replaceStart: number, replaceEnd: number, replacement: string, nextStart: number, nextEnd: number }}
     */
    function computeTabEdit(value, start, end, shiftKey, tabSize = 4) {
        const size = normalizeTabSize(tabSize);
        const unit = ' '.repeat(size);
        const val = String(value ?? '');

        if (!shiftKey && start === end) {
            return {
                replaceStart: start,
                replaceEnd: end,
                replacement: unit,
                nextStart: start + size,
                nextEnd: start + size,
            };
        }

        const lineStart =
            start > 0 ? val.lastIndexOf('\n', start - 1) + 1 : 0;
        const lineEndIdx = val.indexOf('\n', end);
        const blockEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
        const block = val.slice(lineStart, blockEnd);
        const lines = block.split('\n');
        const outdentRe = new RegExp(`^( {1,${size}}|\\t)`);

        let firstLineDelta = 0;
        let totalDelta = 0;
        const updatedLines = lines.map((line, idx) => {
            if (shiftKey) {
                const match = outdentRe.exec(line);
                if (match) {
                    const removed = match[1].length;
                    if (idx === 0) {
                        firstLineDelta = -removed;
                    }
                    totalDelta -= removed;
                    return line.slice(removed);
                }
                return line;
            }
            if (idx === 0) {
                firstLineDelta = size;
            }
            totalDelta += size;
            return unit + line;
        });

        const nextStart = Math.max(lineStart, start + firstLineDelta);
        const nextEnd = Math.max(nextStart, end + totalDelta);
        return {
            replaceStart: lineStart,
            replaceEnd: blockEnd,
            replacement: updatedLines.join('\n'),
            nextStart,
            nextEnd,
        };
    }

    const OPEN_INDENT_TRIGGERS = new Set(['{', '(', '[', ':']);
    const MATCHING_CLOSE = Object.assign(Object.create(null), {
        '{': '}',
        '(': ')',
        '[': ']',
    });

    /**
     * Compute auto-indentation on Enter, preserving leading whitespace, adding
     * one indent unit after `{`, `(`, `[`, `:`, and expanding `{|}` / `(|)` / `[|]`
     * onto an indented middle line.
     * @param {string} value
     * @param {number} start
     * @param {number} end
     * @param {number} [tabSize=4]
     * @returns {{ replaceStart: number, replaceEnd: number, replacement: string, nextStart: number, nextEnd: number }}
     */
    function computeEnterAutoIndent(value, start, end, tabSize = 4) {
        const size = normalizeTabSize(tabSize);
        const unit = ' '.repeat(size);
        const val = String(value ?? '');
        const lineStart =
            start > 0 ? val.lastIndexOf('\n', start - 1) + 1 : 0;
        const lineBefore = val.slice(lineStart, start);
        const indentMatch = /^[ \t]*/.exec(lineBefore);
        const baseIndent = indentMatch ? indentMatch[0] : '';
        const trimmedBefore = lineBefore.trimEnd();
        const lastChar = trimmedBefore.slice(-1);

        if (OPEN_INDENT_TRIGGERS.has(lastChar)) {
            const expectedClose = Object.hasOwn(MATCHING_CLOSE, lastChar)
                ? MATCHING_CLOSE[lastChar]
                : null;
            const nextChar = val[end] || '';
            if (expectedClose && nextChar === expectedClose) {
                const innerIndent = baseIndent + unit;
                const replacement = `\n${innerIndent}\n${baseIndent}`;
                const caretPos = start + 1 + innerIndent.length;
                return {
                    replaceStart: start,
                    replaceEnd: end,
                    replacement,
                    nextStart: caretPos,
                    nextEnd: caretPos,
                };
            }
            const nextIndent = baseIndent + unit;
            const replacement = `\n${nextIndent}`;
            const caretPos = start + replacement.length;
            return {
                replaceStart: start,
                replaceEnd: end,
                replacement,
                nextStart: caretPos,
                nextEnd: caretPos,
            };
        }

        const replacement = `\n${baseIndent}`;
        const caretPos = start + replacement.length;
        return {
            replaceStart: start,
            replaceEnd: end,
            replacement,
            nextStart: caretPos,
            nextEnd: caretPos,
        };
    }

    /**
     * Compute smart dedent when typing `}` on a whitespace-only line prefix.
     * Returns null when no dedent should occur.
     * @param {string} value
     * @param {number} start
     * @param {number} end
     * @param {number} [tabSize=4]
     * @returns {{ replaceStart: number, replaceEnd: number, replacement: string, nextStart: number, nextEnd: number } | null}
     */
    function computeClosingBraceDedent(value, start, end, tabSize = 4) {
        if (start !== end) {
            return null;
        }
        const size = normalizeTabSize(tabSize);
        const val = String(value ?? '');
        const lineStart =
            start > 0 ? val.lastIndexOf('\n', start - 1) + 1 : 0;
        const lineBefore = val.slice(lineStart, start);
        if (!/^[ \t]+$/.test(lineBefore)) {
            return null;
        }

        let removeCount = 0;
        if (lineBefore.endsWith('\t')) {
            removeCount = 1;
        } else {
            let trailingSpaces = 0;
            for (let k = lineBefore.length - 1; k >= 0; k--) {
                if (lineBefore[k] === ' ') {
                    trailingSpaces++;
                } else {
                    break;
                }
            }
            removeCount = Math.min(size, trailingSpaces);
        }

        if (removeCount <= 0) {
            return null;
        }
        const replaceStart = start - removeCount;
        return {
            replaceStart,
            replaceEnd: end,
            replacement: '}',
            nextStart: replaceStart + 1,
            nextEnd: replaceStart + 1,
        };
    }

    /**
     * Detect a probable source file extension from pasted code content.
     * Caps inspection to the first 8,192 characters and uses non-overlapping
     * line-anchored regexes to avoid quadratic backtracking.
     * @param {string} code
     * @returns {string|null}
     */
    function detectLanguageExtension(code) {
        if (typeof code !== 'string') {
            return null;
        }
        const sample = code.slice(0, MAX_DETECT_CHARS);
        if (sample.trim() === '') {
            return null;
        }
        if (/#[ \t]*include\b/.test(sample)) {
            return 'cpp';
        }
        if (/\bpublic[ \t]+class\b/.test(sample)) {
            return 'java';
        }
        if (/\bfn[ \t]+main\b/.test(sample)) {
            return 'rs';
        }
        if (/^[ \t]*package[ \t]+main\b/m.test(sample)) {
            return 'go';
        }
        if (
            /^[ \t]*(?:def[ \t]+\w+|import[ \t]+\w+|from[ \t]+\w+[ \t]+import\b)/m.test(
                sample,
            )
        ) {
            return 'py';
        }
        if (/^[ \t]*(?:SELECT[ \t]+|CREATE[ \t]+TABLE\b)/im.test(sample)) {
            return 'sql';
        }
        if (/^[ \t]*(?:section[ \t]+\.text\b|global[ \t]+\w+)/im.test(sample)) {
            return 'asm';
        }
        return null;
    }

    /**
     * Resolve highlighter language key from the submit filename.
     * @param {string|null|undefined} filename
     * @returns {string}
     */
    function resolveSubmitHighlightLanguage(filename) {
        const ext = extractLanguageFromFilename(filename);
        return ext === 'asm' ? 'x86asm' : ext || 'cpp';
    }

    /**
     * Return true when code length is small enough to highlight synchronously on input.
     * @param {number} textLength
     * @returns {boolean}
     */
    function shouldRenderHighlightSync(textLength) {
        return Number(textLength) <= SYNC_HIGHLIGHT_MAX_CHARS;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            DEFAULT_QUICK_EXTENSIONS,
            DEFAULT_TAB_SIZE,
            DEFAULT_PROBLEM_CHOOSER,
            SYNC_HIGHLIGHT_MAX_CHARS,
            parseQuickExtensions,
            detectLanguageExtension,
            normalizeTabSize,
            extractLanguageFromFilename,
            resolveSubmitHighlightLanguage,
            shouldRenderHighlightSync,
            computeTabEdit,
            computeEnterAutoIndent,
            computeClosingBraceDedent,
            normalizeProblemChooserMode,
            getProblemChooserToggleMeta,
            extractProblemCodeFromOption,
            filterProblemOptions,
        };
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return;
    }

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    const highlighter = globalThis.SatoriHighlighter || null;
    if (!config || !common) {
        return;
    }

    const {
        SUBMIT_QUICK_EXTENSIONS_KEY,
        SUBMIT_TAB_SIZE_KEY,
        SUBMIT_PROBLEM_CHOOSER_KEY,
        THEME_MODE_KEY,
        CODE_FONT_SIZE_KEY,
        CODE_FONT_SIZE_MIN,
        CODE_FONT_SIZE_MAX,
        CODE_FONT_SIZE_DEFAULT,
        HIGHLIGHT_JS_STYLE_KEY,
        HIGHLIGHT_JS_STYLE_DARK_KEY,
    } = config;
    const {
        isIncognitoContext,
        getSettings,
        normalizeSearchText,
        resolveIsDarkMode,
        normalizeCodeFontSize,
        applyCodeFontSize,
        createFontSizeControls,
        getSatoriBaseUrl,
        getContestID,
        parseHtmlDocument,
        isSafeSatoriHref,
    } = common;

    const contestID = getContestID(document.location.href);
    const table = document.querySelector('#content table');
    const problemSelect = document.getElementById('id_problem');
    const filePicker = document.getElementById('id_codefile');
    const form = document.querySelector('#content form');
    const submitButton = document.querySelector(
        '#content form input[type="submit"]',
    );

    if (
        !contestID ||
        !table ||
        !problemSelect ||
        !filePicker ||
        !form ||
        !submitButton
    ) {
        return;
    }

    const satoriBaseUrl = getSatoriBaseUrl();

    const lastFilenameStorageKey = `lastFilename-${contestID}`;
    const urlFilenameParam = new URLSearchParams(window.location.search).get(
        'filename',
    );
    const hasUrlFilename = Boolean(
        urlFilenameParam && urlFilenameParam.trim() !== '',
    );

    const firstTh = table.querySelector('tr:nth-child(1) th');
    if (firstTh) {
        firstTh.textContent = 'Problem:';
    }
    const secondTh = table.querySelector('tr:nth-child(2) th');
    if (secondTh) {
        secondTh.textContent = 'File:';
    }

    // Switchable Problem chooser: Custom searchable dropdown vs Browser native <select>
    let problemChooserMode = DEFAULT_PROBLEM_CHOOSER;
    let problemChooserFilter = 'all';
    let problemChooserOpen = false;
    let problemActiveIndex = -1;
    /** @type {Record<string, number>} */
    let cachedProblemStatuses = Object.create(null);
    /** @type {Array<{ value: string, label: string, code: string, statusKind: 'ok'|'err'|'que'|'int'|null }>} */
    let visibleProblemItems = [];

    const problemRowWrap = document.createElement('div');
    problemRowWrap.className = 'se-problem-chooser-row';
    problemSelect.before(problemRowWrap);

    const problemControlWrap = document.createElement('div');
    problemControlWrap.className = 'se-problem-chooser-control';
    problemControlWrap.appendChild(problemSelect);

    const problemTrigger = document.createElement('button');
    problemTrigger.type = 'button';
    problemTrigger.className = 'se-problem-trigger';
    problemTrigger.setAttribute('role', 'combobox');
    problemTrigger.setAttribute('aria-haspopup', 'listbox');
    problemTrigger.setAttribute('aria-expanded', 'false');
    problemTrigger.setAttribute('aria-controls', 'se-problem-listbox');

    const problemTriggerDot = document.createElement('span');
    problemTriggerDot.className = 'se-status-dot';
    problemTriggerDot.hidden = true;

    const problemTriggerText = document.createElement('span');
    problemTriggerText.className = 'se-problem-trigger-text';

    const problemTriggerCaret = document.createElement('span');
    problemTriggerCaret.className = 'se-problem-trigger-caret';
    problemTriggerCaret.textContent = '\u25BE';
    problemTriggerCaret.setAttribute('aria-hidden', 'true');

    problemTrigger.append(
        problemTriggerDot,
        problemTriggerText,
        problemTriggerCaret,
    );

    const problemPopover = document.createElement('div');
    problemPopover.className = 'se-problem-popover';
    problemPopover.hidden = true;

    const problemSearchInput = document.createElement('input');
    problemSearchInput.type = 'search';
    problemSearchInput.className = 'se-problem-search';
    problemSearchInput.placeholder = 'Search problem code or title...';
    problemSearchInput.setAttribute('aria-label', 'Search problems');

    const problemFilterPills = document.createElement('div');
    problemFilterPills.className = 'se-problem-filter-pills';
    problemFilterPills.setAttribute('role', 'group');
    problemFilterPills.setAttribute('aria-label', 'Filter problems by status');

    /** @type {HTMLButtonElement[]} */
    const chooserFilterBtns = [
        { id: 'all', label: 'All' },
        { id: 'unsolved', label: 'Unsolved' },
        { id: 'solved', label: 'Solved' },
    ].map((def) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'se-problem-pill-btn';
        btn.dataset.chooserFilter = def.id;
        btn.textContent = def.label;
        const active = def.id === problemChooserFilter;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            problemChooserFilter = def.id;
            for (const other of chooserFilterBtns) {
                const isAct =
                    other.dataset.chooserFilter === problemChooserFilter;
                other.classList.toggle('is-active', isAct);
                other.setAttribute('aria-pressed', String(isAct));
            }
            renderProblemList();
        });
        problemFilterPills.appendChild(btn);
        return btn;
    });

    const problemListEl = document.createElement('ul');
    problemListEl.id = 'se-problem-listbox';
    problemListEl.className = 'se-problem-list';
    problemListEl.setAttribute('role', 'listbox');

    problemPopover.append(
        problemSearchInput,
        problemFilterPills,
        problemListEl,
    );
    problemControlWrap.append(problemTrigger, problemPopover);

    const chooserModeBtn = document.createElement('button');
    chooserModeBtn.type = 'button';
    chooserModeBtn.className = 'se-problem-chooser-mode-btn';
    chooserModeBtn.title = 'Switch between searchable custom chooser and native select';

    problemRowWrap.append(problemControlWrap, chooserModeBtn);

    function getRawSelectOptions() {
        return Array.from(problemSelect.options).map((opt) => ({
            value: opt.value,
            label: opt.textContent.trim(),
        }));
    }

    function syncProblemTrigger() {
        const selectedOpt =
            problemSelect.selectedOptions && problemSelect.selectedOptions[0]
                ? problemSelect.selectedOptions[0]
                : Array.from(problemSelect.options).find(
                      (o) => o.value === problemSelect.value,
                  );
        const label =
            selectedOpt && selectedOpt.value
                ? selectedOpt.textContent.trim()
                : 'Select problem...';
        problemTriggerText.textContent = label;

        problemTriggerDot.className = 'se-status-dot';
        if (selectedOpt && selectedOpt.value) {
            const code = extractProblemCodeFromOption(label);
            const rawStatus = Object.hasOwn(cachedProblemStatuses, code)
                ? cachedProblemStatuses[code]
                : null;
            const kind =
                rawStatus !== null &&
                Object.hasOwn(STATUS_PRIORITY_TO_KIND, rawStatus)
                    ? STATUS_PRIORITY_TO_KIND[rawStatus]
                    : null;
            if (kind) {
                problemTriggerDot.classList.add(`se-dot-${kind}`);
                problemTriggerDot.hidden = false;
            } else {
                problemTriggerDot.hidden = true;
            }
        } else {
            problemTriggerDot.hidden = true;
        }
    }

    function selectProblemValue(val) {
        if (problemSelect.value !== val) {
            problemSelect.value = val;
            problemSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncProblemTrigger();
        closeProblemPopover(true);
    }

    function highlightActiveOption() {
        const items = problemListEl.querySelectorAll('.se-problem-option');
        items.forEach((li, idx) => {
            const active = idx === problemActiveIndex;
            li.classList.toggle('is-highlighted', active);
            if (active && typeof li.scrollIntoView === 'function') {
                li.scrollIntoView({ block: 'nearest' });
            }
        });
    }

    function renderProblemList() {
        visibleProblemItems = filterProblemOptions(
            getRawSelectOptions(),
            problemSearchInput.value,
            problemChooserFilter,
            cachedProblemStatuses,
            normalizeSearchText,
        );
        problemListEl.replaceChildren();

        if (visibleProblemItems.length === 0) {
            problemActiveIndex = -1;
            const emptyLi = document.createElement('li');
            emptyLi.className = 'se-problem-empty';
            emptyLi.textContent = 'No matching problems';
            problemListEl.appendChild(emptyLi);
            return;
        }

        const selectedIdx = visibleProblemItems.findIndex(
            (item) => item.value === problemSelect.value,
        );
        problemActiveIndex = selectedIdx >= 0 ? selectedIdx : 0;

        const frag = document.createDocumentFragment();
        visibleProblemItems.forEach((item, idx) => {
            const li = document.createElement('li');
            li.className = 'se-problem-option';
            li.setAttribute('role', 'option');
            const isSelected = item.value === problemSelect.value;
            li.setAttribute('aria-selected', isSelected ? 'true' : 'false');
            li.classList.toggle('is-selected', isSelected);
            li.classList.toggle('is-highlighted', idx === problemActiveIndex);

            const dot = document.createElement('span');
            dot.className = item.statusKind
                ? `se-status-dot se-dot-${item.statusKind}`
                : 'se-status-dot se-dot-none';
            dot.setAttribute('aria-hidden', 'true');

            const textSpan = document.createElement('span');
            textSpan.className = 'se-problem-option-label';
            textSpan.textContent = item.label;

            li.append(dot, textSpan);
            li.addEventListener('mousedown', (event) => {
                event.preventDefault();
            });
            li.addEventListener('click', () => {
                selectProblemValue(item.value);
            });
            li.addEventListener('mouseenter', () => {
                problemActiveIndex = idx;
                highlightActiveOption();
            });
            frag.appendChild(li);
        });
        problemListEl.appendChild(frag);
    }

    function openProblemPopover() {
        if (problemChooserMode !== 'custom' || problemChooserOpen) {
            return;
        }
        problemChooserOpen = true;
        problemPopover.hidden = false;
        problemTrigger.setAttribute('aria-expanded', 'true');
        problemSearchInput.value = '';
        renderProblemList();
        problemSearchInput.focus();
    }

    function closeProblemPopover(restoreFocus = false) {
        if (!problemChooserOpen) {
            return;
        }
        problemChooserOpen = false;
        problemPopover.hidden = true;
        problemTrigger.setAttribute('aria-expanded', 'false');
        if (restoreFocus) {
            problemTrigger.focus();
        }
    }

    function applyProblemChooserMode(mode) {
        const meta = getProblemChooserToggleMeta(mode);
        problemChooserMode = meta.mode;
        const isCustom = meta.isCustom;
        problemSelect.hidden = isCustom;
        problemSelect.classList.toggle('se-native-select-hidden', isCustom);
        problemTrigger.hidden = !isCustom;
        problemTrigger.classList.toggle('hidden', !isCustom);
        if (!isCustom) {
            closeProblemPopover(false);
        }
        chooserModeBtn.textContent = meta.buttonLabel;
        chooserModeBtn.title = meta.title;
        chooserModeBtn.setAttribute('aria-label', meta.title);
        syncProblemTrigger();
    }

    problemTrigger.addEventListener('click', () => {
        if (problemChooserOpen) {
            closeProblemPopover(false);
        } else {
            openProblemPopover();
        }
    });

    problemTrigger.addEventListener('keydown', (event) => {
        if (
            event.key === 'ArrowDown' ||
            event.key === 'ArrowUp' ||
            event.key === 'Enter' ||
            event.key === ' '
        ) {
            event.preventDefault();
            openProblemPopover();
        }
    });

    problemSearchInput.addEventListener('input', () => {
        renderProblemList();
    });

    problemSearchInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            closeProblemPopover(true);
            return;
        }
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (visibleProblemItems.length > 0) {
                problemActiveIndex =
                    (problemActiveIndex + 1) % visibleProblemItems.length;
                highlightActiveOption();
            }
            return;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (visibleProblemItems.length > 0) {
                problemActiveIndex =
                    (problemActiveIndex - 1 + visibleProblemItems.length) %
                    visibleProblemItems.length;
                highlightActiveOption();
            }
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            const chosen = visibleProblemItems[problemActiveIndex];
            if (chosen) {
                selectProblemValue(chosen.value);
            }
        }
    });

    document.addEventListener('pointerdown', (event) => {
        if (
            problemChooserOpen &&
            !problemControlWrap.contains(event.target)
        ) {
            closeProblemPopover(false);
        }
    });

    chooserModeBtn.addEventListener('click', (event) => {
        event.preventDefault();
        const nextMode = problemChooserMode === 'custom' ? 'native' : 'custom';
        applyProblemChooserMode(nextMode);
        if (!isIncognitoContext()) {
            const storage = browser.storage.sync || browser.storage.local;
            if (storage && typeof storage.set === 'function') {
                storage
                    .set({ [SUBMIT_PROBLEM_CHOOSER_KEY]: nextMode })
                    .catch(console.error);
            }
        }
    });

    applyProblemChooserMode(DEFAULT_PROBLEM_CHOOSER);

    if (!isIncognitoContext() && browser.storage && browser.storage.local) {
        const statusesKey = `statuses-${contestID}`;
        browser.storage.local
            .get(statusesKey)
            .then((res) => {
                const raw = res?.[statusesKey];
                if (raw && typeof raw === 'object') {
                    cachedProblemStatuses = Object.assign(
                        Object.create(null),
                        raw,
                    );
                    syncProblemTrigger();
                    if (problemChooserOpen) {
                        renderProblemList();
                    }
                }
            })
            .catch(() => {});
    }

    const tableBody = table.tBodies[0] || table;

    // Code editor row (synchronized syntax-highlighted <pre> backdrop + <textarea>)
    const codeRow = document.createElement('tr');
    const codeTh = document.createElement('th');
    codeTh.textContent = 'Code:';
    const codeTd = document.createElement('td');
    codeTd.colSpan = 2;

    const codeEditorHeader = document.createElement('div');
    codeEditorHeader.className = 'se-code-block-header se-submit-code-header';
    const codeEditorTitle = document.createElement('span');
    codeEditorTitle.className = 'se-code-block-title';
    codeEditorTitle.textContent = 'Code editor';

    const codeEditorActions = document.createElement('div');
    codeEditorActions.className = 'se-code-block-actions';

    const tabSizeGroup = document.createElement('div');
    tabSizeGroup.className = 'se-tab-size-group';
    tabSizeGroup.setAttribute('role', 'group');
    tabSizeGroup.setAttribute('aria-label', 'Tab width');

    const tabSizeLabel = document.createElement('span');
    tabSizeLabel.className = 'se-tab-size-label';
    tabSizeLabel.textContent = 'Tab:';
    tabSizeGroup.appendChild(tabSizeLabel);

    /** @type {HTMLButtonElement[]} */
    const tabSizeButtons = [2, 4].map((size) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'se-tab-size-btn';
        btn.dataset.tabSize = String(size);
        btn.textContent = String(size);
        btn.title = `Use ${size}-space indentation`;
        btn.setAttribute('aria-pressed', size === DEFAULT_TAB_SIZE ? 'true' : 'false');
        tabSizeGroup.appendChild(btn);
        return btn;
    });

    codeEditorActions.appendChild(tabSizeGroup);

    const fontSizeGroup = document.createElement('div');
    fontSizeGroup.className = 'se-font-size-group';
    fontSizeGroup.setAttribute('role', 'group');
    fontSizeGroup.setAttribute('aria-label', 'Code font size');

    const [decFontBtn, incFontBtn] = createFontSizeControls(document);

    const fontSizeInput = document.createElement('input');
    fontSizeInput.type = 'number';
    fontSizeInput.className = 'se-font-size-input';
    fontSizeInput.min = String(CODE_FONT_SIZE_MIN);
    fontSizeInput.max = String(CODE_FONT_SIZE_MAX);
    fontSizeInput.step = '1';
    fontSizeInput.value = String(CODE_FONT_SIZE_DEFAULT);
    fontSizeInput.title = `Code font size (${CODE_FONT_SIZE_MIN}–${CODE_FONT_SIZE_MAX}px)`;
    fontSizeInput.setAttribute('aria-label', 'Code font size in pixels');

    const fontSizeUnit = document.createElement('span');
    fontSizeUnit.className = 'se-font-size-unit';
    fontSizeUnit.textContent = 'px';
    fontSizeUnit.setAttribute('aria-hidden', 'true');

    if (decFontBtn) {
        fontSizeGroup.appendChild(decFontBtn);
    }
    fontSizeGroup.append(fontSizeInput, fontSizeUnit);
    if (incFontBtn) {
        fontSizeGroup.appendChild(incFontBtn);
    }
    codeEditorActions.appendChild(fontSizeGroup);
    codeEditorHeader.append(codeEditorTitle, codeEditorActions);

    const codeEditorContainer = document.createElement('div');
    codeEditorContainer.className = 'se-code-editor mainsphinx';

    // Use a <div> backdrop (styled with white-space: pre) so Satori's `#content pre`
    // rules never override injected `.mainsphinx .hljs` syntax theme colors.
    const codeBackdrop = document.createElement('div');
    codeBackdrop.id = 'se-code-backdrop';
    codeBackdrop.className = 'se-code-backdrop hljs';
    codeBackdrop.setAttribute('aria-hidden', 'true');

    const codeTextarea = document.createElement('textarea');
    codeTextarea.id = 'code-textarea';
    codeTextarea.tabIndex = 4;
    codeTextarea.spellcheck = false;
    codeTextarea.setAttribute('wrap', 'off');

    codeEditorContainer.append(codeBackdrop, codeTextarea);
    codeTd.append(codeEditorHeader, codeEditorContainer);
    codeRow.append(codeTh, codeTd);
    tableBody.appendChild(codeRow);

    // Filename input row
    const filenameRow = document.createElement('tr');
    const filenameTh = document.createElement('th');
    filenameTh.textContent = 'Filename:';
    const filenameTd = document.createElement('td');
    filenameTd.colSpan = 2;

    const codeFilenameRow = document.createElement('div');
    codeFilenameRow.className = 'input-row';
    codeFilenameRow.id = 'code-filename-row';

    const codeFilename = document.createElement('input');
    codeFilename.type = 'text';
    codeFilename.id = 'code-filename';
    codeFilename.tabIndex = 5;

    const codeFilenameAuto = document.createElement('input');
    codeFilenameAuto.type = 'text';
    codeFilenameAuto.id = 'code-filename-auto';
    codeFilenameAuto.value = '';
    codeFilenameAuto.disabled = true;

    codeFilenameRow.append(codeFilename, codeFilenameAuto);
    filenameTd.appendChild(codeFilenameRow);
    filenameRow.append(filenameTh, filenameTd);
    tableBody.appendChild(filenameRow);

    codeFilename.value = hasUrlFilename
        ? urlFilenameParam.trim()
        : 'program.cpp';

    let loading = false;
    let filenameManuallyEdited = false;
    let filenameAutoDetected = false;
    let resubmitPayloadConsumed = false;
    let currentTabSize = DEFAULT_TAB_SIZE;
    let highlightEnabled = Boolean(
        highlighter && typeof highlighter.renderTokensToElement === 'function',
    );
    let highlightTimerId = null;
    /** @type {File | null} */
    let droppedFile = null;
    /** @type {HTMLButtonElement[]} */
    let setExtButtons = [];

    function syncFontSizeInputFromRoot() {
        const raw = document.documentElement.style.getPropertyValue(
            '--se-code-font-size',
        );
        if (raw) {
            const parsed = parseInt(raw, 10);
            if (Number.isFinite(parsed)) {
                fontSizeInput.value = String(normalizeCodeFontSize(parsed));
            }
        }
    }

    function persistFontSize(size) {
        const clamped = applyCodeFontSize(size, document.documentElement);
        if (!isIncognitoContext()) {
            const storage = browser.storage.sync || browser.storage.local;
            if (storage && typeof storage.set === 'function') {
                storage
                    .set({ [CODE_FONT_SIZE_KEY]: clamped })
                    .catch(console.error);
            }
        }
        return clamped;
    }

    fontSizeInput.addEventListener('input', () => {
        const raw = fontSizeInput.value.trim();
        if (raw === '') {
            return;
        }
        const parsed = Number(raw);
        if (
            Number.isFinite(parsed) &&
            parsed >= CODE_FONT_SIZE_MIN &&
            parsed <= CODE_FONT_SIZE_MAX
        ) {
            persistFontSize(parsed);
        }
    });

    const commitFontSizeInput = () => {
        const raw = fontSizeInput.value.trim();
        if (raw === '') {
            syncFontSizeInputFromRoot();
            return;
        }
        const clamped = persistFontSize(raw);
        fontSizeInput.value = String(clamped);
    };

    fontSizeInput.addEventListener('change', commitFontSizeInput);
    fontSizeInput.addEventListener('blur', commitFontSizeInput);

    for (const btn of [decFontBtn, incFontBtn]) {
        if (btn) {
            btn.addEventListener('click', () => {
                setTimeout(syncFontSizeInputFromRoot, 0);
            });
        }
    }

    function applyTabSize(size) {
        currentTabSize = normalizeTabSize(size);
        codeEditorContainer.style.setProperty(
            '--se-submit-tab-size',
            String(currentTabSize),
        );
        for (const btn of tabSizeButtons) {
            const active = Number(btn.dataset.tabSize) === currentTabSize;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
    }

    function syncBackdropScroll() {
        codeBackdrop.scrollTop = codeTextarea.scrollTop;
        codeBackdrop.scrollLeft = codeTextarea.scrollLeft;
    }

    function syncCaretColor() {
        if (typeof window.getComputedStyle !== 'function') {
            return;
        }
        const computedColor = window.getComputedStyle(codeBackdrop).color;
        if (computedColor && computedColor !== 'rgba(0, 0, 0, 0)') {
            codeTextarea.style.caretColor = computedColor;
        }
    }

    function renderHighlightOverlayNow() {
        if (highlightTimerId !== null) {
            clearTimeout(highlightTimerId);
            highlightTimerId = null;
        }
        if (
            !highlightEnabled ||
            !highlighter ||
            typeof highlighter.renderTokensToElement !== 'function' ||
            codeTextarea.disabled
        ) {
            codeEditorContainer.classList.remove('se-highlight-active');
            codeTextarea.style.caretColor = '';
            return;
        }
        const lang = resolveSubmitHighlightLanguage(codeFilename.value);
        const res = highlighter.renderTokensToElement(
            codeBackdrop,
            codeTextarea.value,
            lang,
            { padTrailingNewline: true },
        );
        if (res.truncated || !res.highlighted) {
            codeEditorContainer.classList.remove('se-highlight-active');
            codeTextarea.style.caretColor = '';
            return;
        }
        codeEditorContainer.classList.add('se-highlight-active');
        syncBackdropScroll();
        syncCaretColor();
    }

    function scheduleHighlightRender() {
        if (shouldRenderHighlightSync(codeTextarea.value.length)) {
            renderHighlightOverlayNow();
            return;
        }
        if (highlightTimerId !== null) {
            return;
        }
        highlightTimerId = setTimeout(renderHighlightOverlayNow, 16);
    }

    async function refreshHighlightThemeCss(explicitThemeMode) {
        if (
            !highlighter ||
            typeof highlighter.renderTokensToElement !== 'function'
        ) {
            highlightEnabled = false;
            renderHighlightOverlayNow();
            return;
        }
        let isDark;
        if (explicitThemeMode !== undefined) {
            isDark = resolveIsDarkMode(explicitThemeMode);
        } else {
            const settings = await getSettings({ [THEME_MODE_KEY]: 'system' });
            isDark = resolveIsDarkMode(settings[THEME_MODE_KEY]);
        }
        try {
            const result = await browser.runtime.sendMessage({
                action: 'injectHighlightJsCss',
                isDark,
            });
            highlightEnabled = !(result && result.enabled === false);
        } catch (error) {
            console.error('Failed to inject submit highlighter CSS:', error);
            // Fall back to built-in syntax colors in submit.css instead of disabling highlighting
            highlightEnabled = true;
        }
        renderHighlightOverlayNow();
        setTimeout(syncCaretColor, 50);
    }

    for (const btn of tabSizeButtons) {
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            const nextSize = normalizeTabSize(btn.dataset.tabSize);
            applyTabSize(nextSize);
            if (!isIncognitoContext()) {
                const storage = browser.storage.sync || browser.storage.local;
                if (storage && typeof storage.set === 'function') {
                    storage
                        .set({ [SUBMIT_TAB_SIZE_KEY]: nextSize })
                        .catch(console.error);
                }
            }
        });
    }

    applyTabSize(DEFAULT_TAB_SIZE);

    function getBaseFilename(filename) {
        const trimmed = String(filename ?? '').trim();
        const dotIdx = trimmed.lastIndexOf('.');
        if (dotIdx > 0) {
            return trimmed.substring(0, dotIdx);
        }
        return trimmed || 'program';
    }

    function renderQuickExtensionButtons(extensions) {
        for (const oldBtn of setExtButtons) {
            oldBtn.remove();
        }
        setExtButtons = extensions.map((ext) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'set-ext-button';
            btn.textContent = `.${ext}`;
            btn.addEventListener('click', (event) => {
                event.preventDefault();
                filenameManuallyEdited = true;
                codeFilename.value = `${getBaseFilename(codeFilename.value)}.${ext}`;
                updatePickers();
            });
            codeFilenameRow.appendChild(btn);
            return btn;
        });
    }

    renderQuickExtensionButtons(DEFAULT_QUICK_EXTENSIONS);

    async function loadConfigurableEditorSettings() {
        try {
            const settings = await getSettings({
                [SUBMIT_QUICK_EXTENSIONS_KEY]:
                    DEFAULT_QUICK_EXTENSIONS.join(', '),
                [SUBMIT_TAB_SIZE_KEY]: DEFAULT_TAB_SIZE,
                [SUBMIT_PROBLEM_CHOOSER_KEY]: DEFAULT_PROBLEM_CHOOSER,
                [CODE_FONT_SIZE_KEY]: CODE_FONT_SIZE_DEFAULT,
            });
            const parsed = parseQuickExtensions(
                settings?.[SUBMIT_QUICK_EXTENSIONS_KEY],
            );
            renderQuickExtensionButtons(parsed);
            applyTabSize(settings?.[SUBMIT_TAB_SIZE_KEY]);
            applyProblemChooserMode(settings?.[SUBMIT_PROBLEM_CHOOSER_KEY]);
            const fontSize = applyCodeFontSize(
                settings?.[CODE_FONT_SIZE_KEY],
                document.documentElement,
            );
            fontSizeInput.value = String(fontSize);
            updatePickers();
        } catch (error) {
            console.error('Failed to load submit editor settings:', error);
        }
    }

    // Wrap file picker in .input-row and add Clear button (Firefox lacks a
    // convenient built-in control to clear file inputs)
    const fileRow = document.createElement('div');
    fileRow.className = 'input-row';
    filePicker.before(fileRow);
    fileRow.appendChild(filePicker);

    const clearButton = document.createElement('button');
    clearButton.type = 'button';
    clearButton.tabIndex = 3;
    clearButton.textContent = 'Clear';
    fileRow.appendChild(clearButton);

    submitButton.tabIndex = 6;

    function getSelectedFile() {
        if (filePicker.files && filePicker.files.length > 0) {
            return filePicker.files[0];
        }
        return droppedFile;
    }

    function updatePickers() {
        const selectedFile = getSelectedFile();
        const fileSelected = selectedFile !== null || filePicker.value !== '';
        const textEntered = codeTextarea.value !== '';
        const filenameEntered = codeFilename.value.trim() !== '';

        // Disable one type if the other one is filled,
        // but don't disable in case somehow both are filled
        codeTextarea.disabled = fileSelected && !textEntered;
        filePicker.disabled = textEntered && !fileSelected;

        const showAutoFilename = fileSelected && !textEntered;
        codeFilename.classList.toggle('hidden', showAutoFilename);
        for (const btn of setExtButtons) {
            btn.disabled = showAutoFilename;
        }
        codeFilenameAuto.classList.toggle('hidden', !showAutoFilename);
        codeFilenameAuto.value = selectedFile?.name ?? '';

        clearButton.classList.toggle('hidden', !fileSelected);

        submitButton.disabled =
            loading ||
            !problemSelect.value ||
            // NXOR - disable submit if somehow both file and text are set:
            textEntered === fileSelected ||
            (textEntered && !filenameEntered);

        scheduleHighlightRender();
    }

    // Draft auto-save / restore in extension-isolated browser.storage.session
    let lastRestoredDraft = '';
    let currentProblemID = problemSelect.value || '';
    let draftSaveTimer = null;

    function flushSaveDraft(problemID) {
        if (draftSaveTimer !== null) {
            clearTimeout(draftSaveTimer);
            draftSaveTimer = null;
        }
        browser.runtime
            .sendMessage({
                action: 'saveSubmitDraft',
                contestID,
                problemID: problemID || '',
                code: codeTextarea.value,
            })
            .catch(() => {});
    }

    function saveDraft(problemID, immediate = false) {
        if (immediate) {
            flushSaveDraft(problemID);
            return;
        }
        if (draftSaveTimer !== null) {
            clearTimeout(draftSaveTimer);
        }
        const targetProblemID = problemID || '';
        draftSaveTimer = setTimeout(() => {
            draftSaveTimer = null;
            flushSaveDraft(targetProblemID);
        }, 150);
    }

    function clearDraft(problemID) {
        if (draftSaveTimer !== null) {
            clearTimeout(draftSaveTimer);
            draftSaveTimer = null;
        }
        browser.runtime
            .sendMessage({
                action: 'clearSubmitDraft',
                contestID,
                problemID: problemID || '',
            })
            .catch(() => {});
    }

    async function restoreDraftIfAppropriate(problemID) {
        try {
            const saved = await browser.runtime.sendMessage({
                action: 'getSubmitDraft',
                contestID,
                problemID: problemID || '',
            });
            if (
                typeof saved === 'string' &&
                saved !== '' &&
                (codeTextarea.value === '' ||
                    codeTextarea.value === lastRestoredDraft)
            ) {
                codeTextarea.value = saved;
                lastRestoredDraft = saved;
                updatePickers();
                return true;
            }
        } catch {
            // ignore
        }
        return false;
    }

    // Edit & resubmit intake from results page via isolated extension session storage
    async function consumeResubmitPayload() {
        try {
            const payload = await browser.runtime.sendMessage({
                action: 'consumeResubmitPayload',
                contestID,
            });
            if (!payload || String(payload.contestID) !== String(contestID)) {
                return false;
            }

            if (payload.problemID) {
                const targetVal = String(payload.problemID);
                const hasOption = Array.from(problemSelect.options).some(
                    (opt) => opt.value === targetVal,
                );
                if (hasOption) {
                    problemSelect.value = targetVal;
                    currentProblemID = targetVal;
                    syncProblemTrigger();
                }
            }
            if (typeof payload.code === 'string') {
                codeTextarea.value = payload.code;
            }
            if (
                typeof payload.filename === 'string' &&
                payload.filename.trim() !== ''
            ) {
                codeFilename.value = payload.filename.trim();
                filenameManuallyEdited = true;
            }
            updatePickers();
            return true;
        } catch (error) {
            console.error('Failed to consume resubmit payload:', error);
            return false;
        }
    }

    async function initializeDraftAndFilename() {
        resubmitPayloadConsumed = await consumeResubmitPayload();
        if (!resubmitPayloadConsumed) {
            await restoreDraftIfAppropriate(currentProblemID);
            if (!hasUrlFilename && !isIncognitoContext()) {
                try {
                    const result = await browser.storage.local.get(
                        lastFilenameStorageKey,
                    );
                    const savedFilename = result?.[lastFilenameStorageKey];
                    if (
                        typeof savedFilename === 'string' &&
                        savedFilename.trim() !== '' &&
                        !filenameManuallyEdited &&
                        !filenameAutoDetected
                    ) {
                        codeFilename.value = savedFilename.trim();
                        updatePickers();
                    }
                } catch (error) {
                    console.error(error);
                }
            }
        }
    }

    initializeDraftAndFilename();

    function applyTextareaEdit(edit) {
        if (!edit) {
            return;
        }
        codeTextarea.focus();
        codeTextarea.selectionStart = edit.replaceStart;
        codeTextarea.selectionEnd = edit.replaceEnd;
        const expected =
            codeTextarea.value.slice(0, edit.replaceStart) +
            edit.replacement +
            codeTextarea.value.slice(edit.replaceEnd);
        let appliedViaExecCommand = false;
        if (typeof document.execCommand === 'function') {
            try {
                appliedViaExecCommand = Boolean(
                    document.execCommand('insertText', false, edit.replacement),
                );
            } catch {
                appliedViaExecCommand = false;
            }
        }
        if (!appliedViaExecCommand || codeTextarea.value !== expected) {
            if (typeof codeTextarea.setRangeText === 'function') {
                codeTextarea.setRangeText(
                    edit.replacement,
                    edit.replaceStart,
                    edit.replaceEnd,
                    'end',
                );
            } else {
                codeTextarea.value = expected;
            }
        }
        codeTextarea.selectionStart = edit.nextStart;
        codeTextarea.selectionEnd = edit.nextEnd;
    }

    // Tab / Shift+Tab, Enter auto-indent, smart `}` dedent, and Ctrl/Cmd+Enter submit
    codeTextarea.addEventListener('keydown', (event) => {
        if (event.isComposing || event.keyCode === 229) {
            return;
        }

        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            if (!submitButton.disabled) {
                if (typeof form.requestSubmit === 'function') {
                    form.requestSubmit();
                } else {
                    form.dispatchEvent(
                        new Event('submit', {
                            cancelable: true,
                            bubbles: true,
                        }),
                    );
                }
            }
            return;
        }

        if (event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }

        if (event.key === 'Tab') {
            event.preventDefault();
            const edit = computeTabEdit(
                codeTextarea.value,
                codeTextarea.selectionStart,
                codeTextarea.selectionEnd,
                event.shiftKey,
                currentTabSize,
            );
            applyTextareaEdit(edit);
            saveDraft(problemSelect.value, true);
            updatePickers();
            return;
        }

        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            const edit = computeEnterAutoIndent(
                codeTextarea.value,
                codeTextarea.selectionStart,
                codeTextarea.selectionEnd,
                currentTabSize,
            );
            applyTextareaEdit(edit);
            saveDraft(problemSelect.value);
            updatePickers();
            return;
        }

        if (event.key === '}') {
            const edit = computeClosingBraceDedent(
                codeTextarea.value,
                codeTextarea.selectionStart,
                codeTextarea.selectionEnd,
                currentTabSize,
            );
            if (edit) {
                event.preventDefault();
                applyTextareaEdit(edit);
                saveDraft(problemSelect.value);
                updatePickers();
            }
        }
    });

    codeTextarea.addEventListener('scroll', syncBackdropScroll);

    if (typeof ResizeObserver === 'function') {
        const resizeObserver = new ResizeObserver(() => {
            syncBackdropScroll();
        });
        resizeObserver.observe(codeTextarea);
    }

    if (typeof MutationObserver === 'function') {
        const getThemeSignature = () => {
            const cl = document.documentElement.classList;
            return `${cl.contains('se-dark-mode') ? 1 : 0}:${cl.contains('se-theme-gruvbox-dark') ? 1 : 0}:${cl.contains('se-theme-gruvbox-light') ? 1 : 0}`;
        };
        let lastThemeSig = getThemeSignature();
        const themeObserver = new MutationObserver(() => {
            const nowThemeSig = getThemeSignature();
            if (nowThemeSig !== lastThemeSig) {
                lastThemeSig = nowThemeSig;
                refreshHighlightThemeCss();
            } else {
                syncCaretColor();
            }
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class'],
        });
    }

    if (browser.storage && browser.storage.onChanged) {
        browser.storage.onChanged.addListener((changes) => {
            if (SUBMIT_TAB_SIZE_KEY in changes) {
                applyTabSize(changes[SUBMIT_TAB_SIZE_KEY].newValue);
            }
            if (SUBMIT_PROBLEM_CHOOSER_KEY in changes) {
                applyProblemChooserMode(
                    changes[SUBMIT_PROBLEM_CHOOSER_KEY].newValue,
                );
            }
            if (CODE_FONT_SIZE_KEY in changes) {
                const nextSize = applyCodeFontSize(
                    changes[CODE_FONT_SIZE_KEY].newValue,
                    document.documentElement,
                );
                if (document.activeElement !== fontSizeInput) {
                    fontSizeInput.value = String(nextSize);
                }
            }
            if (THEME_MODE_KEY in changes) {
                refreshHighlightThemeCss(changes[THEME_MODE_KEY].newValue);
            } else if (
                HIGHLIGHT_JS_STYLE_KEY in changes ||
                HIGHLIGHT_JS_STYLE_DARK_KEY in changes
            ) {
                refreshHighlightThemeCss();
            }
        });
    }

    function maybeAutoDetectFilenameFromCode(source) {
        if (filenameManuallyEdited || filenameAutoDetected || hasUrlFilename) {
            return;
        }
        const detected = detectLanguageExtension(source);
        if (detected) {
            filenameAutoDetected = true;
            codeFilename.value = `${getBaseFilename(codeFilename.value)}.${detected}`;
        }
    }

    // Auto-detect language extension on paste into textarea
    codeTextarea.addEventListener('paste', (event) => {
        if (filenameManuallyEdited || hasUrlFilename) {
            return;
        }
        const pasted = event.clipboardData?.getData('text') || '';
        const applyDetected = (source) => {
            if (filenameManuallyEdited || hasUrlFilename) {
                return;
            }
            const detected = detectLanguageExtension(source);
            if (detected) {
                filenameAutoDetected = true;
                codeFilename.value = `${getBaseFilename(codeFilename.value)}.${detected}`;
                updatePickers();
            }
        };
        if (pasted) {
            applyDetected(pasted);
        } else {
            setTimeout(() => applyDetected(codeTextarea.value), 0);
        }
    });

    // Drag-and-drop file upload onto #content form
    let dragDepth = 0;

    function hasDraggedFiles(event) {
        const types = event.dataTransfer?.types;
        if (!types) {
            return true;
        }
        return Array.from(types).includes('Files');
    }

    form.addEventListener('dragenter', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
        dragDepth++;
        form.classList.add('se-drop-active');
    });

    form.addEventListener('dragover', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        event.preventDefault();
        if (event.dataTransfer) {
            event.dataTransfer.dropEffect = 'copy';
        }
        form.classList.add('se-drop-active');
    });

    form.addEventListener('dragleave', (event) => {
        if (!hasDraggedFiles(event)) {
            return;
        }
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) {
            form.classList.remove('se-drop-active');
        }
    });

    form.addEventListener('drop', (event) => {
        event.preventDefault();
        dragDepth = 0;
        form.classList.remove('se-drop-active');

        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) {
            return;
        }
        const file = files[0];
        droppedFile = file;

        if (typeof DataTransfer === 'function') {
            try {
                const dt = new DataTransfer();
                dt.items.add(file);
                filePicker.files = dt.files;
            } catch {
                // Keep droppedFile fallback if filePicker.files assignment is blocked
            }
        }
        updatePickers();
    });

    problemSelect.addEventListener('change', async () => {
        const nextProblemID = problemSelect.value || '';
        syncProblemTrigger();
        saveDraft(currentProblemID, true);
        currentProblemID = nextProblemID;
        const restored = await restoreDraftIfAppropriate(nextProblemID);
        if (!restored && codeTextarea.value !== '') {
            saveDraft(nextProblemID, true);
        }
        updatePickers();
    });

    filePicker.addEventListener('change', () => {
        droppedFile = null;
        updatePickers();
    });

    codeTextarea.addEventListener('input', () => {
        if (codeTextarea.value.trim() === '') {
            filenameAutoDetected = false;
        } else {
            maybeAutoDetectFilenameFromCode(codeTextarea.value);
        }
        saveDraft(problemSelect.value);
        updatePickers();
    });

    codeFilename.addEventListener('input', () => {
        filenameManuallyEdited = true;
        updatePickers();
    });

    loadConfigurableEditorSettings();
    refreshHighlightThemeCss();
    updatePickers();

    /**
     * Parse results list HTML and return the URL of the latest submission.
     * @param {string} html
     * @returns {string}
     */
    function parseResultListHTML(html) {
        const doc = parseHtmlDocument(html);
        const resultsLink = doc.querySelector(
            'div#content table.results tbody > tr:nth-child(2) > td:first-child > a',
        );
        const href = resultsLink?.getAttribute('href');
        if (href && isSafeSatoriHref(href)) {
            return new URL(href.trim(), satoriBaseUrl).href;
        }
        throw new Error('Last submit result URL not found');
    }

    async function getLatestSubmit(url) {
        const response = await fetch(url, { credentials: 'same-origin' });
        if (!response.ok) {
            throw new Error(`HTTP Error ${response.status}`);
        }
        return parseResultListHTML(await response.text());
    }

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (loading) {
            return;
        }

        const formData = new FormData();
        const problemID = problemSelect.value;
        formData.set('problem', problemID);

        const selectedFile = getSelectedFile();
        let submittedCodeFilename = null;

        if (selectedFile !== null) {
            formData.set('codefile', selectedFile);
        } else if (codeTextarea.value !== '') {
            const filename = codeFilename.value.trim();
            if (filename === '') {
                return;
            }
            submittedCodeFilename = filename;
            const blob = new Blob([codeTextarea.value], {
                type: 'text/plain',
            });
            formData.set('codefile', blob, filename);
        } else {
            return;
        }

        // Build an absolute same-origin URL (required for Firefox content-script fetch)
        const actionAttr = form.getAttribute('action');
        let postUrl;
        try {
            postUrl = actionAttr
                ? new URL(actionAttr, satoriBaseUrl).href
                : window.location.href;
        } catch {
            postUrl = window.location.href;
        }
        if (!isSafeSatoriHref(postUrl)) {
            alert('Error: Invalid submit form action URL');
            return;
        }

        loading = true;
        updatePickers();
        try {
            const response = await fetch(postUrl, {
                method: 'POST',
                body: formData,
                redirect: 'manual',
                credentials: 'same-origin',
            });
            if (response.type === 'opaqueredirect') {
                clearDraft(problemID);
                if (submittedCodeFilename && !isIncognitoContext()) {
                    await browser.storage.local
                        .set({
                            [lastFilenameStorageKey]: submittedCodeFilename,
                        })
                        .catch(console.error);
                }
                try {
                    const latestUrl = await getLatestSubmit(
                        `${satoriBaseUrl}contest/${contestID}/results?results_limit=1&results_filter_problem=${encodeURIComponent(problemID)}`,
                    );
                    window.location.assign(latestUrl);
                } catch (error) {
                    console.error(error);
                    if (response.url && isSafeSatoriHref(response.url)) {
                        window.location.assign(response.url);
                    } else {
                        window.location.assign(
                            `${satoriBaseUrl}contest/${contestID}/results`,
                        );
                    }
                }
                return;
            }
            alert('Error: HTTP Status ' + response.status);
        } catch (error) {
            alert('Error: ' + error.message);
            console.error(error);
        }
        loading = false;
        updatePickers();
    });

    clearButton.addEventListener('click', (event) => {
        event.preventDefault();
        filePicker.value = '';
        droppedFile = null;
        updatePickers();
    });
})();
