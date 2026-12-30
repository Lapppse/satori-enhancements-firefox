(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    const highlighter = globalThis.SatoriHighlighter;
    if (!config || !common) {
        return;
    }

    const { THEME_MODE_KEY, FEATURE_NOTIFICATIONS_KEY } = config;
    const {
        isIncognitoContext,
        getSettings,
        getSatoriBaseUrl,
        resolveIsDarkMode: resolveThemeDark,
        tagStatusCells,
        recordRecentSubmission,
        setRawCode,
        getRawCode,
        addCopyButtonsToCodeBlocks,
        getContestID,
        findProblemById,
        insertProblemLinks,
        parseHtmlDocument,
        isSafeSatoriHref,
    } = common;

    const storage = browser.storage.sync || browser.storage.local;
    let notificationsEnabled =
        config.DEFAULT_SETTINGS[FEATURE_NOTIFICATIONS_KEY] !== false;
    /** @type {HTMLButtonElement | null} */
    let notifToggleButton = null;

    function syncNotifToggleLabel() {
        if (!notifToggleButton) {
            return;
        }
        notifToggleButton.textContent = notificationsEnabled
            ? 'Notifications: On'
            : 'Notifications: Off';
        notifToggleButton.setAttribute(
            'aria-pressed',
            notificationsEnabled ? 'true' : 'false',
        );
    }

    function createNotifToggleButton() {
        if (notifToggleButton) {
            return notifToggleButton;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'button se-notif-toggle-btn';
        btn.title = 'Toggle desktop notifications when submission judging finishes';
        btn.addEventListener('click', () => {
            notificationsEnabled = !notificationsEnabled;
            syncNotifToggleLabel();
            if (!isIncognitoContext()) {
                storage
                    .set({ [FEATURE_NOTIFICATIONS_KEY]: notificationsEnabled })
                    .catch(console.error);
            }
        });
        notifToggleButton = btn;
        syncNotifToggleLabel();
        return btn;
    }

    getSettings({ [FEATURE_NOTIFICATIONS_KEY]: true })
        .then((settings) => {
            notificationsEnabled =
                settings[FEATURE_NOTIFICATIONS_KEY] !== false;
            syncNotifToggleLabel();
        })
        .catch(console.error);

    if (browser.storage && browser.storage.onChanged) {
        browser.storage.onChanged.addListener((changes) => {
            if (FEATURE_NOTIFICATIONS_KEY in changes) {
                notificationsEnabled =
                    changes[FEATURE_NOTIFICATIONS_KEY].newValue !== false;
                syncNotifToggleLabel();
            }
        });
    }

    const REFRESH_INTERVAL = 5000;
    const HIDDEN_TAB_MIN_INTERVAL = 15000;
    const MAX_BACKOFF_INTERVAL = 60000;
    const MAX_POLL_DURATION_MS = 30 * 60 * 1000;

    const url = document.location.href;
    const contestID = getContestID(url);
    const satoriBaseUrl = getSatoriBaseUrl();

    const originalTitle = document.title;

    async function isDarkModeEnabled() {
        if (document.documentElement.classList.contains('se-dark-mode')) {
            return true;
        }
        const settings = await getSettings({ [THEME_MODE_KEY]: 'system' });
        return resolveThemeDark(settings[THEME_MODE_KEY]);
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

    tagStatusCells(document);

    if (submitID && contestID) {
        recordRecentSubmission({
            submitID,
            contestID,
            problemCode,
            status: problemStatus,
            url,
            timestamp: Date.now(),
        }).catch(console.error);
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
                        await recordRecentSubmission({
                            submitID,
                            contestID,
                            problemCode,
                            status,
                            url,
                            timestamp: Date.now(),
                        });
                    }
                    if (notificationsEnabled) {
                        await browser.runtime
                            .sendMessage({
                                action: 'displayStatusNotification',
                                submitID,
                                problemCode,
                                problemStatus: status,
                            })
                            .catch(console.error);
                    }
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
        document.querySelectorAll('#content pre.literal-block, #content pre'),
    ).filter((el, idx, arr) => arr.indexOf(el) === idx && !el.closest('dialog'));
    for (const block of codeBlocks) {
        setRawCode(block, block.textContent);
    }

    async function initializeSyntaxHighlighter() {
        if (codeBlocks.length === 0) {
            return;
        }

        const isDark = await isDarkModeEnabled();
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
                block.textContent = getRawCode(block) ?? '';
            }
        }

        if (highlightEnabled) {
            applySyntaxHighlighting();
        }

        addCopyButtonsToCodeBlocks(document, '#content pre', {
            defaultLabel: downloadFilename || 'Source code',
        });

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

    /** @type {HTMLDivElement | null} */
    let notifFallbackBar = null;

    insertProblemLinks(false)
        .then(async (submitUrl) => {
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
                resubmitUrl = new URL(submitUrl, satoriBaseUrl);
            } catch {
                return;
            }
            if (!isSafeSatoriHref(resubmitUrl.href)) {
                return;
            }
            if (ext !== null) {
                resubmitUrl.searchParams.set('filename', `program.${ext}`);
            }

            let statementHref = null;
            try {
                const problems =
                    (await browser.runtime.sendMessage({
                        action: 'getContestProblemList',
                        contestID,
                    })) || {};
                const { entry } = findProblemById(problems, problemID);
                const candidate =
                    (entry && (entry.href || entry.pdfHref)) ||
                    (problemCode &&
                    Object.hasOwn(problems, problemCode) &&
                    problems[problemCode]
                        ? problems[problemCode].href ||
                          problems[problemCode].pdfHref
                        : null);
                if (candidate && isSafeSatoriHref(candidate)) {
                    statementHref = candidate;
                }
            } catch {
                statementHref = null;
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
            if (statementHref) {
                const statementButton = document.createElement('a');
                statementButton.className = 'button se-problem-statement-btn';
                statementButton.setAttribute('href', statementHref);
                statementButton.textContent = 'Problem statement';
                buttonBar.appendChild(statementButton);
            }
            buttonBar.append(resultsButton, submitButton);

            if (codeBlocks.length > 0) {
                const rawCode =
                    getRawCode(codeBlocks[0]) ?? codeBlocks[0].textContent;
                const editFilename =
                    downloadFilename || (ext ? `program.${ext}` : 'program.cpp');

                const editResubmitButton = document.createElement('a');
                editResubmitButton.className = 'button se-edit-resubmit-btn';
                editResubmitButton.setAttribute('href', resubmitUrl.href);
                editResubmitButton.textContent = 'Edit & resubmit';
                editResubmitButton.addEventListener('click', async (event) => {
                    event.preventDefault();
                    try {
                        await browser.runtime.sendMessage({
                            action: 'setResubmitPayload',
                            contestID,
                            problemID,
                            code: rawCode,
                            filename: editFilename,
                        });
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

            if (notifFallbackBar && notifFallbackBar.isConnected) {
                notifFallbackBar.remove();
            }
            buttonBar.appendChild(createNotifToggleButton());
            resultsTable.after(buttonBar);
        })
        .catch(console.error);

    if (problemStatus === 'QUE' && table) {
        notifFallbackBar = document.createElement('div');
        notifFallbackBar.className = 'button_bar se-notif-fallback-bar';
        notifFallbackBar.appendChild(createNotifToggleButton());
        table.after(notifFallbackBar);
    }
})();
