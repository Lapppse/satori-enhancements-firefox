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
            parseQuickExtensions,
            detectLanguageExtension,
        };
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return;
    }

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const { SUBMIT_QUICK_EXTENSIONS_KEY } = config;
    const {
        isIncognitoContext,
        getSettings,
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

    // Code textarea row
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
    for (const sizeBtn of createFontSizeControls(document)) {
        codeEditorActions.appendChild(sizeBtn);
    }
    codeEditorHeader.append(codeEditorTitle, codeEditorActions);

    const codeTextarea = document.createElement('textarea');
    codeTextarea.id = 'code-textarea';
    codeTextarea.tabIndex = 4;
    codeTextarea.spellcheck = false;
    codeTd.append(codeEditorHeader, codeTextarea);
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
    /** @type {File | null} */
    let droppedFile = null;
    /** @type {HTMLButtonElement[]} */
    let setExtButtons = [];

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

    async function loadConfigurableQuickExtensions() {
        try {
            const settings = await getSettings({
                [SUBMIT_QUICK_EXTENSIONS_KEY]:
                    DEFAULT_QUICK_EXTENSIONS.join(', '),
            });
            const parsed = parseQuickExtensions(
                settings?.[SUBMIT_QUICK_EXTENSIONS_KEY],
            );
            renderQuickExtensionButtons(parsed);
            updatePickers();
        } catch (error) {
            console.error('Failed to load quick extension settings:', error);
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

    // Tab / Shift+Tab indentation and Ctrl+Enter / Cmd+Enter submit
    codeTextarea.addEventListener('keydown', (event) => {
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

        if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
            event.preventDefault();
            const val = codeTextarea.value;
            const start = codeTextarea.selectionStart;
            const end = codeTextarea.selectionEnd;

            if (!event.shiftKey && start === end) {
                codeTextarea.value =
                    val.slice(0, start) + '    ' + val.slice(end);
                codeTextarea.selectionStart = start + 4;
                codeTextarea.selectionEnd = start + 4;
            } else {
                const lineStart =
                    start > 0 ? val.lastIndexOf('\n', start - 1) + 1 : 0;
                const lineEndIdx = val.indexOf('\n', end);
                const blockEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
                const block = val.slice(lineStart, blockEnd);
                const lines = block.split('\n');

                let firstLineDelta = 0;
                let totalDelta = 0;
                const updatedLines = lines.map((line, idx) => {
                    if (event.shiftKey) {
                        const match = /^( {1,4}|\t)/.exec(line);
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
                        firstLineDelta = 4;
                    }
                    totalDelta += 4;
                    return '    ' + line;
                });

                codeTextarea.value =
                    val.slice(0, lineStart) +
                    updatedLines.join('\n') +
                    val.slice(blockEnd);
                codeTextarea.selectionStart = Math.max(
                    lineStart,
                    start + firstLineDelta,
                );
                codeTextarea.selectionEnd = Math.max(
                    codeTextarea.selectionStart,
                    end + totalDelta,
                );
            }

            saveDraft(problemSelect.value);
            updatePickers();
        }
    });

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

    loadConfigurableQuickExtensions();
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
