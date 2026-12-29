(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    const highlighter = globalThis.SatoriHighlighter;
    if (!config || !common) {
        return;
    }

    const { SATORI_URL_HTTP, SATORI_URL_HTTPS } = config;
    const THEME_MODE_KEY = config.THEME_MODE_KEY || 'themeMode';
    const {
        getContestID,
        insertProblemLinks,
        parseHtmlDocument,
        isSafeSatoriHref,
    } = common;

    const REFRESH_INTERVAL = 5000;
    const HIDDEN_TAB_MIN_INTERVAL = 15000;
    const MAX_BACKOFF_INTERVAL = 60000;
    const MAX_POLL_DURATION_MS = 30 * 60 * 1000;

    const url = document.location.href;
    const contestID = getContestID(url);
    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;

    const originalTitle = document.title;

    async function getSettingsSafe() {
        if (typeof common.getSettings === 'function') {
            return common.getSettings();
        }
        const storage = browser.storage.sync || browser.storage.local;
        try {
            return await storage.get({ [THEME_MODE_KEY]: 'system' });
        } catch {
            return { [THEME_MODE_KEY]: 'system' };
        }
    }

    async function resolveIsDarkMode() {
        if (document.documentElement.classList.contains('se-dark-mode')) {
            return true;
        }
        const settings = await getSettingsSafe();
        const mode = settings[THEME_MODE_KEY] || 'system';
        if (mode === 'dark') {
            return true;
        }
        if (mode === 'light') {
            return false;
        }
        return (
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-color-scheme: dark)').matches
        );
    }

    async function recordRecentSubmissionSafe(entry) {
        if (!entry || !entry.submitID || !entry.contestID) {
            return;
        }
        if (typeof common.recordRecentSubmission === 'function') {
            try {
                await common.recordRecentSubmission(entry);
            } catch (error) {
                console.error('Failed to record recent submission:', error);
            }
            return;
        }
        // Fallback persistence if shared helper is unavailable
        try {
            const stored = await browser.storage.local.get({
                recentSubmissions: [],
            });
            const list = Array.isArray(stored.recentSubmissions)
                ? stored.recentSubmissions
                : [];
            const filtered = list.filter(
                (item) => String(item?.submitID) !== String(entry.submitID),
            );
            filtered.unshift(entry);
            await browser.storage.local.set({
                recentSubmissions: filtered.slice(0, 10),
            });
        } catch (error) {
            console.error('Failed to store recent submission:', error);
        }
    }

    function attachCopyButtons() {
        if (typeof common.addCopyButtonsToCodeBlocks === 'function') {
            common.addCopyButtonsToCodeBlocks(document, 'pre.literal-block');
            return;
        }
        // Local fallback if shared helper is unavailable
        const blocks = document.querySelectorAll('pre.literal-block');
        for (const block of blocks) {
            if (block.dataset.seCopyAttached === '1') {
                continue;
            }
            block.dataset.seCopyAttached = '1';
            const wrapper = document.createElement('div');
            wrapper.className = 'se-code-block-wrapper';
            wrapper.style.position = 'relative';
            block.before(wrapper);
            wrapper.appendChild(block);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'se-copy-code-btn';
            btn.textContent = 'Copy';
            btn.addEventListener('click', async () => {
                const text = block.dataset.seRawCode ?? block.textContent ?? '';
                try {
                    await navigator.clipboard.writeText(text);
                    btn.textContent = 'Copied!';
                    setTimeout(() => {
                        btn.textContent = 'Copy';
                    }, 1500);
                } catch (error) {
                    console.error('Failed to copy code block:', error);
                }
            });
            wrapper.appendChild(btn);
        }
    }

    function createSpinner() {
        const spinner = document.createElement('div');
        spinner.className = 'sk-three-bounce satoriEnhancementsSpinner';
        for (let i = 1; i <= 3; i++) {
            const child = document.createElement('div');
            child.className = `sk-child sk-bounce${i}`;
            spinner.appendChild(child);
        }
        return spinner;
    }

    const table = document.querySelector('table.results');
    const tbodyRows = table ? table.querySelectorAll('tbody > tr') : [];
    const lastRow =
        tbodyRows.length > 0 ? tbodyRows[tbodyRows.length - 1] : null;
    const rowCells = lastRow ? lastRow.querySelectorAll('td') : [];
    const submitID = rowCells.length > 0 ? rowCells[0].textContent.trim() : '';
    const problemCode =
        rowCells.length >= 3 ? rowCells[2].textContent.trim() : '';
    const statusCell =
        rowCells.length > 0 ? rowCells[rowCells.length - 1] : null;
    const problemStatus = statusCell ? statusCell.textContent.trim() : '';

    if (submitID && contestID) {
        recordRecentSubmissionSafe({
            submitID,
            contestID,
            problemCode,
            status: problemStatus,
            url,
            timestamp: Date.now(),
        });
    }

    /**
     * Extract original download filename from the submit download link, if any.
     * @returns {string|null}
     */
    function getDownloadFilename() {
        const downloadLink = document.querySelector(
            'a[href^="/download/Submit/"]',
        );
        const downloadUrl = downloadLink?.getAttribute('href');
        if (!downloadUrl) {
            return null;
        }
        const lastSlash = downloadUrl.lastIndexOf('/');
        const filename =
            lastSlash !== -1
                ? downloadUrl.substring(lastSlash + 1)
                : downloadUrl;
        const trimmed = filename.trim();
        return trimmed === '' ? null : trimmed;
    }

    /**
     * Get submission file extension if available from the download link.
     * @returns {string|null} extension without dot or null
     */
    function getExt() {
        const filename = getDownloadFilename();
        if (!filename) {
            return null;
        }
        const dotPos = filename.lastIndexOf('.');
        if (dotPos === -1) {
            return null;
        }
        const ext = filename.substring(dotPos + 1).trim();
        if (ext === '') {
            return null;
        }
        return ext;
    }

    const downloadFilename = getDownloadFilename();
    const ext = getExt();

    /**
     * Parse submission page HTML and extract the status text if found.
     * @param {string} html
     * @returns {string|undefined}
     */
    function parseStatusHTML(html) {
        const doc = parseHtmlDocument(html);
        const rows = doc.querySelectorAll('table.results tr');
        if (rows.length === 0) {
            return undefined;
        }
        const lastTr = rows[rows.length - 1];
        const tds = lastTr.querySelectorAll('td');
        if (tds.length === 0) {
            return undefined;
        }
        return tds[tds.length - 1].textContent.trim();
    }

    /**
     * Poll the submit results page while status is QUE, updating document title
     * with status and applying capped backoff + a 30-minute maximum poll cap.
     */
    if (problemStatus === 'QUE' && statusCell) {
        const spinner = createSpinner();
        statusCell.appendChild(spinner);
        document.title = `[QUE] ${originalTitle}`;

        const pollStartTime = Date.now();
        let consecutiveErrors = 0;
        let pollTimerId = null;
        let pollingStopped = false;

        function computeNextDelay() {
            const backoffDelay =
                consecutiveErrors > 0
                    ? Math.min(
                          REFRESH_INTERVAL * Math.pow(2, consecutiveErrors),
                          MAX_BACKOFF_INTERVAL,
                      )
                    : REFRESH_INTERVAL;
            if (document.hidden) {
                return Math.min(
                    Math.max(backoffDelay, HIDDEN_TAB_MIN_INTERVAL),
                    MAX_BACKOFF_INTERVAL,
                );
            }
            return backoffDelay;
        }

        function scheduleNextCheck() {
            if (pollingStopped) {
                return;
            }
            if (Date.now() - pollStartTime >= MAX_POLL_DURATION_MS) {
                pollingStopped = true;
                spinner.remove();
                document.title = originalTitle;
                return;
            }
            pollTimerId = setTimeout(checkStatus, computeNextDelay());
        }

        async function checkStatus() {
            pollTimerId = null;
            if (pollingStopped) {
                return;
            }
            if (Date.now() - pollStartTime >= MAX_POLL_DURATION_MS) {
                pollingStopped = true;
                spinner.remove();
                document.title = originalTitle;
                return;
            }

            try {
                const response = await fetch(url, {
                    credentials: 'same-origin',
                });
                if (!response.ok) {
                    throw new Error(`HTTP Status ${response.status}`);
                }
                const html = await response.text();
                const status = parseStatusHTML(html);
                consecutiveErrors = 0;

                if (typeof status !== 'undefined' && status !== 'QUE') {
                    pollingStopped = true;
                    document.title = `[${status}] ${originalTitle}`;
                    if (submitID && contestID) {
                        await recordRecentSubmissionSafe({
                            submitID,
                            contestID,
                            problemCode,
                            status,
                            url,
                            timestamp: Date.now(),
                        });
                    }
                    await browser.runtime
                        .sendMessage({
                            action: 'displayStatusNotification',
                            submitID,
                            problemCode,
                            problemStatus: status,
                        })
                        .catch(console.error);
                    window.location.reload();
                    return;
                }
            } catch (error) {
                consecutiveErrors++;
                console.error('Failed to check submission status:', error);
            }

            scheduleNextCheck();
        }

        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && !pollingStopped && pollTimerId !== null) {
                clearTimeout(pollTimerId);
                pollTimerId = setTimeout(checkStatus, REFRESH_INTERVAL);
            }
        });

        scheduleNextCheck();
    }

    // Preserve raw source text on all code blocks BEFORE highlighting runs
    const codeBlocks = Array.from(
        document.querySelectorAll('pre.literal-block'),
    );
    for (const block of codeBlocks) {
        block.dataset.seRawCode = block.textContent;
    }

    async function initializeSyntaxHighlighter() {
        if (codeBlocks.length === 0) {
            return;
        }

        const isDark = await resolveIsDarkMode();
        let highlightEnabled = true;

        try {
            const result = await browser.runtime.sendMessage({
                action: 'injectHighlightJsCss',
                isDark,
            });
            if (result && result.enabled === false) {
                highlightEnabled = false;
            }
        } catch (error) {
            console.error('Failed to inject syntax highlighter CSS:', error);
        }

        let hasHighlighted = false;

        function applySyntaxHighlighting() {
            if (hasHighlighted) {
                return;
            }
            hasHighlighted = true;
            const lang = ext === 'asm' ? 'x86asm' : ext;
            const safeLangClass =
                lang && /^[a-zA-Z0-9_+-]+$/.test(lang) ? `lang-${lang}` : null;

            for (const block of codeBlocks) {
                if (safeLangClass) {
                    block.classList.add(safeLangClass);
                }
                if (
                    highlighter &&
                    typeof highlighter.highlightElement === 'function'
                ) {
                    highlighter.highlightElement(block, lang);
                }
            }
        }

        function restorePlainCodeBlocks() {
            if (!hasHighlighted) {
                return;
            }
            hasHighlighted = false;
            for (const block of codeBlocks) {
                block.classList.remove('hljs');
                block.textContent = block.dataset.seRawCode ?? '';
            }
        }

        if (highlightEnabled) {
            applySyntaxHighlighting();
        }

        attachCopyButtons();

        // React if dark mode class toggles live while viewing this page
        if (typeof MutationObserver === 'function') {
            let lastDark = isDark;
            const observer = new MutationObserver(() => {
                const nowDark =
                    document.documentElement.classList.contains('se-dark-mode');
                if (nowDark !== lastDark) {
                    lastDark = nowDark;
                    browser.runtime
                        .sendMessage({
                            action: 'injectHighlightJsCss',
                            isDark: nowDark,
                        })
                        .then((res) => {
                            if (res && res.enabled === false) {
                                restorePlainCodeBlocks();
                            } else {
                                applySyntaxHighlighting();
                            }
                        })
                        .catch(console.error);
                }
            });
            observer.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['class'],
            });
        }
    }

    const submitUrlRegex = /submit\?select=(\d+)/;

    initializeSyntaxHighlighter();

    insertProblemLinks(false)
        .then((submitUrl) => {
            if (!submitUrl || !contestID) {
                return;
            }
            const match = submitUrlRegex.exec(submitUrl);
            if (!match) {
                return;
            }
            const problemID = match[1];
            const resultsTable = document.querySelector('#content .results');
            if (!resultsTable) {
                return;
            }

            let resubmitUrl;
            try {
                resubmitUrl = new URL(submitUrl, window.location.href);
            } catch {
                return;
            }
            if (!isSafeSatoriHref(resubmitUrl.href)) {
                return;
            }
            if (ext !== null) {
                resubmitUrl.searchParams.set('filename', `program.${ext}`);
            }

            const resultsButton = document.createElement('a');
            resultsButton.className = 'button';
            resultsButton.setAttribute(
                'href',
                `${satoriBaseUrl}contest/${contestID}/results?results_filter_problem=${problemID}`,
            );
            resultsButton.textContent = 'All submissions';

            const submitButton = document.createElement('a');
            submitButton.className = 'button';
            submitButton.setAttribute('href', resubmitUrl.href);
            submitButton.textContent = 'Submit another';

            const buttonBar = document.createElement('div');
            buttonBar.className = 'button_bar';
            buttonBar.append(resultsButton, submitButton);

            if (codeBlocks.length > 0) {
                const rawCode =
                    codeBlocks[0].dataset.seRawCode ?? codeBlocks[0].textContent;
                const editFilename =
                    downloadFilename || (ext ? `program.${ext}` : 'program.cpp');

                const editResubmitButton = document.createElement('a');
                editResubmitButton.className = 'button se-edit-resubmit-btn';
                editResubmitButton.setAttribute('href', resubmitUrl.href);
                editResubmitButton.textContent = 'Edit & resubmit';
                editResubmitButton.addEventListener('click', (event) => {
                    event.preventDefault();
                    try {
                        sessionStorage.setItem(
                            'se-resubmit-payload',
                            JSON.stringify({
                                contestID,
                                problemID,
                                code: rawCode,
                                filename: editFilename,
                            }),
                        );
                    } catch (error) {
                        console.error(
                            'Failed to store resubmit payload:',
                            error,
                        );
                    }
                    window.location.assign(resubmitUrl.href);
                });
                buttonBar.appendChild(editResubmitButton);
            }

            resultsTable.after(buttonBar);
        })
        .catch(console.error);
})();
