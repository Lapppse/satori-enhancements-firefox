(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const { SATORI_URL_HTTP, SATORI_URL_HTTPS } = config;
    const {
        getContestID,
        parseHtmlDocument,
        parseProblemListFromDocument,
        isSafeSatoriHref,
    } = common;

    const contestID = getContestID(document.location.href);
    if (!contestID) {
        return;
    }

    const STATUS_ERR = 4;
    const STATUS_INT = 3;
    const STATUS_OK = 2;
    const STATUS_QUE = 1;
    const STATUS_NONE = 1000;
    const STATUS_MAP = {
        [STATUS_ERR]: 'err',
        [STATUS_INT]: 'int',
        [STATUS_OK]: 'ok',
        [STATUS_QUE]: 'que',
        [STATUS_NONE]: 'none',
    };
    const TEST_NUMBER_REGEX = /^(\d+) \/ \1$/;
    const ACCURACY_REGEX = /^\d\.\d+$/;

    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;

    function classifyStatus(statusText) {
        const status = String(statusText ?? '').trim();
        if (status.includes('QUE')) {
            return STATUS_QUE;
        }
        if (
            status.startsWith('100') ||
            status.includes('OK') ||
            TEST_NUMBER_REGEX.test(status) ||
            ACCURACY_REGEX.test(status)
        ) {
            return STATUS_OK;
        }
        if (status.includes('INT')) {
            return STATUS_INT;
        }
        return STATUS_ERR;
    }

    function applyStriping(table) {
        const rows = table.querySelectorAll('tbody > tr:not(:first-child)');
        let visibleIndex = 0;
        for (const row of rows) {
            row.classList.remove(
                'satoriEnhancementsEven',
                'satoriEnhancementsOdd',
            );
            if (!row.classList.contains('satori-enhancements-collapsed')) {
                row.classList.add(
                    visibleIndex % 2 === 0
                        ? 'satoriEnhancementsEven'
                        : 'satoriEnhancementsOdd',
                );
                visibleIndex++;
            }
        }
    }

    function saveProblemList() {
        const problems = parseProblemListFromDocument(document);
        if (Object.keys(problems).length > 0) {
            browser.runtime
                .sendMessage({
                    action: 'saveContestProblemList',
                    contestID,
                    problems,
                })
                .catch(console.error);
        }
    }

    function addResultsLinks() {
        const tables = document.querySelectorAll('#content table.results');
        for (const table of tables) {
            const rows = table.querySelectorAll('tr');
            if (rows.length === 0) {
                continue;
            }
            const resultsTh = document.createElement('th');
            resultsTh.textContent = 'Results';
            rows[0].appendChild(resultsTh);

            for (let i = 1; i < rows.length; i++) {
                const tr = rows[i];
                const submitLink = tr.querySelector('a[href*="submit?select="]');
                const td = document.createElement('td');
                td.className = 'centered small';
                if (submitLink) {
                    const match = /select=(\d+)/.exec(
                        submitLink.getAttribute('href') || '',
                    );
                    if (match) {
                        const a = document.createElement('a');
                        a.className = 'stdlink';
                        const href = `${satoriBaseUrl}contest/${contestID}/results?results_filter_problem=${match[1]}`;
                        if (isSafeSatoriHref(href)) {
                            a.setAttribute('href', href);
                            a.textContent = 'Results';
                            td.appendChild(a);
                        }
                    }
                }
                tr.appendChild(td);
            }
        }
    }

    async function highlightStatuses() {
        const statusKey = `problemStatus-${contestID}`;
        const codeToCell = new Map();
        for (const table of document.querySelectorAll('#content table.results')) {
            const rows = table.querySelectorAll('tr');
            for (let i = 1; i < rows.length; i++) {
                const codeCell = rows[i].querySelector('td:first-child');
                if (codeCell) {
                    const code = codeCell.textContent.trim();
                    if (code) {
                        codeToCell.set(code, codeCell);
                    }
                }
            }
        }

        function applyStatusMap(statuses) {
            for (const [code, cell] of codeToCell.entries()) {
                const val = statuses[code];
                const suffix = STATUS_MAP[val];
                if (suffix && suffix !== 'none') {
                    cell.classList.add(`satori-enhancements-status-${suffix}`);
                }
            }
        }

        try {
            const cached = await browser.storage.local.get({ [statusKey]: {} });
            applyStatusMap(cached[statusKey] || {});
        } catch (error) {
            console.error('Failed to read cached problem statuses:', error);
        }

        try {
            const response = await fetch(
                `${satoriBaseUrl}contest/${contestID}/results?results_limit=1000`,
                { credentials: 'same-origin' },
            );
            if (!response.ok) {
                return;
            }
            const doc = parseHtmlDocument(await response.text());
            const rows = doc.querySelectorAll('#content table.results tr');
            const computed = {};
            for (let i = 1; i < rows.length; i++) {
                const cells = rows[i].querySelectorAll('td');
                if (cells.length < 4) {
                    continue;
                }
                const code = cells[1].textContent.trim();
                const status = classifyStatus(
                    cells[cells.length - 1].textContent.trim(),
                );
                if (!code) {
                    continue;
                }
                if (!(code in computed) || status < computed[code]) {
                    computed[code] = status;
                }
            }
            applyStatusMap(computed);
            await browser.storage.local.set({ [statusKey]: computed });
        } catch (error) {
            console.error('Failed to fetch problem statuses:', error);
        }
    }

    async function setupHideProblems() {
        const hiddenProblems = new Set(
            (await browser.runtime
                .sendMessage({
                    action: 'getContestItemList',
                    listName: 'hiddenProblems',
                })
                .catch(() => [])) || [],
        );

        for (const table of document.querySelectorAll('#content table.results')) {
            const rows = table.querySelectorAll('tr');
            if (rows.length === 0) {
                continue;
            }
            const hideTh = document.createElement('th');
            hideTh.textContent = 'Hide';
            rows[0].appendChild(hideTh);

            for (let i = 1; i < rows.length; i++) {
                const row = rows[i];
                const codeCell = row.querySelector('td:first-child');
                const code = codeCell ? codeCell.textContent.trim() : '';
                const td = document.createElement('td');
                td.className = 'satoriEnhancementsProblemHide';

                if (code) {
                    const link = document.createElement('a');
                    link.className = 'stdlink';
                    link.textContent = '×';
                    link.title = 'Hide problem';
                    link.addEventListener('click', () => {
                        row.classList.add('satori-enhancements-collapsed');
                        applyStriping(table);
                        browser.runtime
                            .sendMessage({
                                action: 'modifyContestItemList',
                                listName: 'hiddenProblems',
                                value: code,
                                add: true,
                            })
                            .catch(console.error);
                    });
                    td.appendChild(link);
                    if (hiddenProblems.has(code)) {
                        row.classList.add('satori-enhancements-collapsed');
                    }
                }
                row.appendChild(td);
            }
            applyStriping(table);
        }
    }

    saveProblemList();
    addResultsLinks();
    setupHideProblems().catch(console.error);
    highlightStatuses().catch(console.error);
})();
