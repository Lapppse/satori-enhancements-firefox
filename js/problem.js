(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const { FEATURE_PROBLEM_SIDEBAR_KEY } = config;
    const {
        getSettings,
        getSatoriBaseUrl,
        getContestAndProblemID,
        findProblemById,
        isSafeSatoriHref,
        parseHtmlDocument,
        sanitizeElementTree,
        tagStatusCells,
        setRawCode,
        getRawCode,
        addCopyButtonsToCodeBlocks,
    } = common;

    const ids = getContestAndProblemID(document.location.href);
    if (!ids) {
        return;
    }

    const { contestID, problemID } = ids;
    const satoriBaseUrl = getSatoriBaseUrl();
    const resultsUrl = `${satoriBaseUrl}contest/${contestID}/results?results_filter_problem=${problemID}`;

    const SIDEBAR_POLL_INTERVAL_MS = 5000;
    const SIDEBAR_MAX_POLL_MS = 15 * 60 * 1000;

    function attachSampleCopyButtons() {
        const blocks = document.querySelectorAll('#content pre');
        for (const block of blocks) {
            if (block.closest('#results-sidebar, dialog')) {
                continue;
            }
            if (getRawCode(block) === undefined) {
                setRawCode(block, block.textContent);
            }
        }
        addCopyButtonsToCodeBlocks(document, '#content pre', {
            defaultLabel: 'Sample',
        });
    }

    // Note: Satori uses the misspelled class `.buttton_bar` on problem pages
    const buttonBar = document.querySelector('#content > .buttton_bar');
    if (buttonBar) {
        const resultsButton = document.createElement('a');
        resultsButton.className = 'button';
        resultsButton.setAttribute('href', resultsUrl);
        resultsButton.textContent = 'Results';
        buttonBar.appendChild(resultsButton);
    }

    async function loadPrevNextNavigation() {
        try {
            const problems =
                (await browser.runtime.sendMessage({
                    action: 'getContestProblemList',
                    contestID,
                })) || {};
            const { prev, next } = findProblemById(problems, problemID);
            if (!prev && !next) {
                return;
            }

            let targetBar = buttonBar;
            if (!targetBar) {
                const contentEl = document.querySelector('#content');
                if (!contentEl) {
                    return;
                }
                targetBar = document.createElement('div');
                targetBar.className = 'button_bar se-problem-nav';
                contentEl.prepend(targetBar);
            }

            const navGroup = document.createElement('span');
            navGroup.className = 'se-problem-nav-group';

            if (prev) {
                const prevHref = prev.href || prev.pdfHref;
                if (prevHref && isSafeSatoriHref(prevHref)) {
                    const prevLink = document.createElement('a');
                    prevLink.className = 'button se-problem-nav-btn';
                    prevLink.setAttribute('href', prevHref);
                    prevLink.textContent = `\u2190 Previous (${prev.code})`;
                    if (prev.title) {
                        prevLink.title = `${prev.code} - ${prev.title}`;
                    }
                    navGroup.appendChild(prevLink);
                }
            }

            if (next) {
                const nextHref = next.href || next.pdfHref;
                if (nextHref && isSafeSatoriHref(nextHref)) {
                    const nextLink = document.createElement('a');
                    nextLink.className = 'button se-problem-nav-btn';
                    nextLink.setAttribute('href', nextHref);
                    nextLink.textContent = `Next (${next.code}) \u2192`;
                    if (next.title) {
                        nextLink.title = `${next.code} - ${next.title}`;
                    }
                    navGroup.appendChild(nextLink);
                }
            }

            if (navGroup.children.length > 0) {
                targetBar.appendChild(navGroup);
            }
        } catch (error) {
            console.error('Failed to build problem navigation:', error);
        }
    }

    attachSampleCopyButtons();
    loadPrevNextNavigation();

    /**
     * Fetch and build the sanitized recent-submissions table for the sidebar.
     * @returns {Promise<{ table: HTMLTableElement, hasQue: boolean } | null>}
     */
    async function fetchSidebarTable() {
        const response = await fetch(`${resultsUrl}&results_limit=20`, {
            credentials: 'same-origin',
        });
        if (!response.ok) {
            throw new Error(
                `Results request failed with HTTP status code ${response.status}`,
            );
        }

        const doc = parseHtmlDocument(await response.text());
        const remoteContent = doc.querySelector('#content');
        if (!remoteContent) {
            return null;
        }

        const remoteTable = remoteContent.querySelector(
            ':scope > table.results',
        );
        if (!remoteTable) {
            return null;
        }

        sanitizeElementTree(remoteTable);
        const table = document.importNode(remoteTable, true);
        tagStatusCells(table);

        // Remove the Problem column (redundant on the problem statement page)
        for (const cell of table.querySelectorAll(
            'td:nth-child(2), th:nth-child(2)',
        )) {
            cell.remove();
        }

        const targetBody = table.tBodies[0] || table;
        const dataRows = Array.from(table.querySelectorAll('tr:not(:first-child)'));
        let hasQue = false;

        for (const row of dataRows) {
            const statusCell =
                row.querySelector('td.status') ||
                row.querySelector('td:last-child');
            if (statusCell && statusCell.textContent.trim().includes('QUE')) {
                hasQue = true;
                break;
            }
        }

        if (dataRows.length === 0) {
            const emptyRow = document.createElement('tr');
            const emptyTd = document.createElement('td');
            emptyTd.colSpan = 3;
            emptyTd.className = 'centered';
            emptyTd.textContent = 'No submissions yet';
            emptyRow.appendChild(emptyTd);
            targetBody.appendChild(emptyRow);
        }

        // Page selector has more than one page - show link to see all submissions
        if (remoteContent.querySelector(':scope > .wheel > a.wheelitem')) {
            const moreRow = document.createElement('tr');
            const moreTd = document.createElement('td');
            moreTd.colSpan = 3;
            moreTd.className = 'centered';
            const moreLink = document.createElement('a');
            moreLink.className = 'stdlink';
            moreLink.setAttribute('href', resultsUrl);
            moreLink.textContent = 'See more submissions';
            moreTd.appendChild(moreLink);
            moreRow.appendChild(moreTd);
            targetBody.appendChild(moreRow);
        }

        return { table, hasQue };
    }

    async function loadResults() {
        const settings = await getSettings({
            [FEATURE_PROBLEM_SIDEBAR_KEY]: true,
        });
        const col1 = document.querySelector(
            '#container > .colmask > .colmid > .colleft > .col1',
        );
        if (settings[FEATURE_PROBLEM_SIDEBAR_KEY] === false) {
            if (col1) {
                col1.classList.add('se-no-sidebar');
            }
            return;
        }

        const initial = await fetchSidebarTable();
        if (!initial) {
            return;
        }

        const contentEl = document.querySelector('#content');
        if (!contentEl) {
            return;
        }

        const sidebar = document.createElement('div');
        sidebar.id = 'results-sidebar';
        const heading = document.createElement('h3');
        heading.textContent = 'Recent submission results';

        let currentTable = initial.table;
        sidebar.append(heading, currentTable);
        contentEl.after(sidebar);

        if (!initial.hasQue) {
            return;
        }

        const pollStartTime = Date.now();
        let consecutiveErrors = 0;

        async function pollSidebar() {
            if (Date.now() - pollStartTime >= SIDEBAR_MAX_POLL_MS) {
                return;
            }
            try {
                const updated = await fetchSidebarTable();
                consecutiveErrors = 0;
                if (updated && currentTable.isConnected) {
                    currentTable.replaceWith(updated.table);
                    currentTable = updated.table;
                    if (!updated.hasQue) {
                        return;
                    }
                } else {
                    return;
                }
            } catch (error) {
                consecutiveErrors++;
                console.error('Failed to refresh recent submissions:', error);
            }

            if (Date.now() - pollStartTime >= SIDEBAR_MAX_POLL_MS) {
                return;
            }
            const delay = Math.min(
                SIDEBAR_POLL_INTERVAL_MS * Math.pow(2, consecutiveErrors),
                30000,
            );
            setTimeout(pollSidebar, delay);
        }

        setTimeout(pollSidebar, SIDEBAR_POLL_INTERVAL_MS);
    }

    loadResults().catch((error) => {
        console.error('Failed to load recent submissions', error);
    });
})();
