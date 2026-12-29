(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    const highlighter = globalThis.SatoriHighlighter;
    if (!config || !common) {
        return;
    }

    const { SATORI_URL_HTTP, SATORI_URL_HTTPS } = config;
    const {
        getContestID,
        insertProblemLinks,
        parseHtmlDocument,
        isSafeSatoriHref,
    } = common;

    const REFRESH_INTERVAL = 5000;
    const url = document.location.href;
    const contestID = getContestID(url);
    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;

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

    function getExt() {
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
        const dotPos = filename.lastIndexOf('.');
        if (dotPos === -1) {
            return null;
        }
        const ext = filename.substring(dotPos + 1).trim();
        return ext || null;
    }

    const ext = getExt();

    function parseStatusHTML(html) {
        const doc = parseHtmlDocument(html);
        const rows = doc.querySelectorAll('table.results tr');
        if (rows.length === 0) {
            return undefined;
        }
        const tds = rows[rows.length - 1].querySelectorAll('td');
        if (tds.length === 0) {
            return undefined;
        }
        return tds[tds.length - 1].textContent.trim();
    }

    async function checkStatus() {
        try {
            const response = await fetch(url, { credentials: 'same-origin' });
            if (!response.ok) {
                throw new Error(`HTTP Status ${response.status}`);
            }
            const status = parseStatusHTML(await response.text());
            if (typeof status !== 'undefined' && status !== 'QUE') {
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
            console.error('Failed to check submission status:', error);
        }
        setTimeout(checkStatus, REFRESH_INTERVAL);
    }

    if (problemStatus === 'QUE' && statusCell) {
        statusCell.appendChild(createSpinner());
        setTimeout(checkStatus, REFRESH_INTERVAL);
    }

    async function initializeSyntaxHighlighter() {
        const blocks = document.querySelectorAll('pre.literal-block');
        if (blocks.length === 0) {
            return;
        }
        try {
            const result = await browser.runtime.sendMessage({
                action: 'injectHighlightJsCss',
            });
            if (result && result.enabled === false) {
                return;
            }
        } catch (error) {
            console.error('Failed to inject syntax highlighter CSS:', error);
        }
        const lang = ext === 'asm' ? 'x86asm' : ext;
        const safeLangClass =
            lang && /^[a-zA-Z0-9_+-]+$/.test(lang) ? `lang-${lang}` : null;
        for (const block of blocks) {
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
            resultsTable.after(buttonBar);
        })
        .catch(console.error);
})();
