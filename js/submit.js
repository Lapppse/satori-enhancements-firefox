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
    const DEFAULT_TAB_SIZE = 4;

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

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            DEFAULT_QUICK_EXTENSIONS,
            DEFAULT_TAB_SIZE,
            parseQuickExtensions,
            detectLanguageExtension,
            normalizeTabSize,
            extractLanguageFromFilename,
            computeTabEdit,
            computeEnterAutoIndent,
            computeClosingBraceDedent,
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
        THEME_MODE_KEY,
        HIGHLIGHT_JS_STYLE_KEY,
        HIGHLIGHT_JS_STYLE_DARK_KEY,
    } = config;
    const {
        isIncognitoContext,
        getSettings,
        resolveIsDarkMode,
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
    for (const sizeBtn of createFontSizeControls(document)) {
        codeEditorActions.appendChild(sizeBtn);
    }
    codeEditorHeader.append(codeEditorTitle, codeEditorActions);

    const codeEditorContainer = document.createElement('div');
    codeEditorContainer.className = 'se-code-editor mainsphinx';

    const codeBackdrop = document.createElement('pre');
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
    let highlightFrameId = null;
    /** @type {File | null} */
    let droppedFile = null;
    /** @type {HTMLButtonElement[]} */
    let setExtButtons = [];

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
        if (computedColor) {
            codeTextarea.style.caretColor = computedColor;
        }
    }

    function renderHighlightOverlayNow() {
        highlightFrameId = null;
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
        const ext = extractLanguageFromFilename(codeFilename.value);
        const lang = ext === 'asm' ? 'x86asm' : ext || 'cpp';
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
        if (highlightFrameId !== null) {
            return;
        }
        if (typeof window.requestAnimationFrame === 'function') {
            highlightFrameId = window.requestAnimationFrame(
                renderHighlightOverlayNow,
            );
        } else {
            renderHighlightOverlayNow();
        }
    }

    async function refreshHighlightThemeCss() {
        if (
            !highlighter ||
            typeof highlighter.renderTokensToElement !== 'function'
        ) {
            highlightEnabled = false;
            scheduleHighlightRender();
            return;
        }
        let isDark = document.documentElement.classList.contains('se-dark-mode');
        if (!isDark) {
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
            highlightEnabled = false;
        }
        scheduleHighlightRender();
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
            });
            const parsed = parseQuickExtensions(
                settings?.[SUBMIT_QUICK_EXTENSIONS_KEY],
            );
            renderQuickExtensionButtons(parsed);
            applyTabSize(settings?.[SUBMIT_TAB_SIZE_KEY]);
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
        let lastDark = document.documentElement.classList.contains('se-dark-mode');
        const themeObserver = new MutationObserver(() => {
            const nowDark =
                document.documentElement.classList.contains('se-dark-mode');
            if (nowDark !== lastDark) {
                lastDark = nowDark;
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
            if (
                HIGHLIGHT_JS_STYLE_KEY in changes ||
                HIGHLIGHT_JS_STYLE_DARK_KEY in changes
            ) {
                refreshHighlightThemeCss();
            }
        });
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
