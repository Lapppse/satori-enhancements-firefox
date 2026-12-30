(function () {
    'use strict';

    /**
     * Compute a side-by-side line diff using Longest Common Subsequence (LCS).
     * Strips common prefix/suffix first to keep DP compact and falls back to
     * linear pairing if the changed middle exceeds the DP cell budget.
     *
     * @param {string} textA
     * @param {string} textB
     * @returns {{ rows: Array<{ leftNum: number|null, leftText: string, rightNum: number|null, rightText: string, type: 'eq'|'add'|'del'|'mod' }>, added: number, removed: number }}
     */
    function computeSideBySideDiff(textA, textB) {
        const linesA =
            textA === '' ? [] : String(textA).replace(/\r\n?/g, '\n').split('\n');
        const linesB =
            textB === '' ? [] : String(textB).replace(/\r\n?/g, '\n').split('\n');

        let prefix = 0;
        const minLen = Math.min(linesA.length, linesB.length);
        while (prefix < minLen && linesA[prefix] === linesB[prefix]) {
            prefix++;
        }

        let suffix = 0;
        while (
            suffix < minLen - prefix &&
            linesA[linesA.length - 1 - suffix] ===
                linesB[linesB.length - 1 - suffix]
        ) {
            suffix++;
        }

        const midA = linesA.slice(prefix, linesA.length - suffix);
        const midB = linesB.slice(prefix, linesB.length - suffix);

        /** @type {Array<{ op: 'eq'|'del'|'add', text: string }>} */
        const ops = [];

        for (let i = 0; i < prefix; i++) {
            ops.push({ op: 'eq', text: linesA[i] });
        }

        const m = midA.length;
        const n = midB.length;
        const MAX_DP_CELLS = 2000000;

        if (m === 0) {
            for (const line of midB) {
                ops.push({ op: 'add', text: line });
            }
        } else if (n === 0) {
            for (const line of midA) {
                ops.push({ op: 'del', text: line });
            }
        } else if (m * n <= MAX_DP_CELLS) {
            const width = n + 1;
            const dp = new Uint32Array((m + 1) * width);

            for (let i = m - 1; i >= 0; i--) {
                const rowOffset = i * width;
                const nextRowOffset = (i + 1) * width;
                const lineA = midA[i];
                for (let j = n - 1; j >= 0; j--) {
                    if (lineA === midB[j]) {
                        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
                    } else {
                        const down = dp[nextRowOffset + j];
                        const right = dp[rowOffset + j + 1];
                        dp[rowOffset + j] = down >= right ? down : right;
                    }
                }
            }

            let i = 0;
            let j = 0;
            while (i < m && j < n) {
                if (midA[i] === midB[j]) {
                    ops.push({ op: 'eq', text: midA[i] });
                    i++;
                    j++;
                } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
                    ops.push({ op: 'del', text: midA[i] });
                    i++;
                } else {
                    ops.push({ op: 'add', text: midB[j] });
                    j++;
                }
            }
            while (i < m) {
                ops.push({ op: 'del', text: midA[i++] });
            }
            while (j < n) {
                ops.push({ op: 'add', text: midB[j++] });
            }
        } else {
            // Budget fallback for very large files
            for (const line of midA) {
                ops.push({ op: 'del', text: line });
            }
            for (const line of midB) {
                ops.push({ op: 'add', text: line });
            }
        }

        for (let i = linesA.length - suffix; i < linesA.length; i++) {
            ops.push({ op: 'eq', text: linesA[i] });
        }

        // Pair consecutive deletions and additions into side-by-side rows
        const rows = [];
        let leftLine = 1;
        let rightLine = 1;
        let added = 0;
        let removed = 0;
        let idx = 0;

        while (idx < ops.length) {
            if (ops[idx].op === 'eq') {
                rows.push({
                    leftNum: leftLine++,
                    leftText: ops[idx].text,
                    rightNum: rightLine++,
                    rightText: ops[idx].text,
                    type: 'eq',
                });
                idx++;
                continue;
            }

            const dels = [];
            const adds = [];
            while (idx < ops.length && ops[idx].op !== 'eq') {
                if (ops[idx].op === 'del') {
                    dels.push(ops[idx].text);
                    removed++;
                } else {
                    adds.push(ops[idx].text);
                    added++;
                }
                idx++;
            }

            const maxPair = Math.max(dels.length, adds.length);
            for (let k = 0; k < maxPair; k++) {
                const hasLeft = k < dels.length;
                const hasRight = k < adds.length;
                rows.push({
                    leftNum: hasLeft ? leftLine++ : null,
                    leftText: hasLeft ? dels[k] : '',
                    rightNum: hasRight ? rightLine++ : null,
                    rightText: hasRight ? adds[k] : '',
                    type:
                        hasLeft && hasRight
                            ? 'mod'
                            : hasLeft
                              ? 'del'
                              : 'add',
                });
            }
        }

        return { rows, added, removed };
    }

    const MAX_DIFF_ROWS = 4000;

    /**
     * Summarize submission status strings on a results list page for filter chips.
     * @param {string[]} statusTexts
     * @param {(text: string) => 'que'|'ok'|'int'|'err'|'none'} classifyStatusFn
     * @returns {{ total: number, okCount: number, queCount: number, errCount: number, distinct: Array<{ label: string, count: number }> }}
     */
    function summarizeResultStatuses(statusTexts, classifyStatusFn) {
        const list = Array.isArray(statusTexts) ? statusTexts : [];
        let okCount = 0;
        let queCount = 0;
        let errCount = 0;
        const distinctCounts = Object.create(null);

        for (const raw of list) {
            const label = String(raw ?? '').trim().toUpperCase();
            const kind = classifyStatusFn(label);
            if (kind === 'ok') {
                okCount++;
            } else if (kind === 'que') {
                queCount++;
            } else if (kind === 'err' || kind === 'int') {
                errCount++;
                if (label) {
                    distinctCounts[label] =
                        (Object.hasOwn(distinctCounts, label)
                            ? distinctCounts[label]
                            : 0) + 1;
                }
            }
        }

        const distinct = Object.keys(distinctCounts)
            .map((label) => ({ label, count: distinctCounts[label] }))
            .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

        return {
            total: list.length,
            okCount,
            queCount,
            errCount,
            distinct,
        };
    }

    /**
     * Check whether a single result row's status text matches an active status filter.
     * @param {string} statusText
     * @param {string} filterKey ('all' | 'ok' | 'que' | 'err' | 'exact:<LABEL>')
     * @param {(text: string) => 'que'|'ok'|'int'|'err'|'none'} classifyStatusFn
     * @returns {boolean}
     */
    function matchesResultStatusFilter(statusText, filterKey, classifyStatusFn) {
        if (!filterKey || filterKey === 'all') {
            return true;
        }
        const label = String(statusText ?? '').trim().toUpperCase();
        const kind = classifyStatusFn(label);
        if (filterKey === 'ok') {
            return kind === 'ok';
        }
        if (filterKey === 'que') {
            return kind === 'que';
        }
        if (filterKey === 'err') {
            return kind === 'err' || kind === 'int';
        }
        if (filterKey.startsWith('exact:')) {
            return label === filterKey.slice(6);
        }
        return true;
    }

    /**
     * Cap diff rows for DOM rendering to prevent main-thread freezes on giant files.
     * @param {Array<object>} rows
     * @param {number} [maxRows=MAX_DIFF_ROWS]
     * @returns {{ visibleRows: Array<object>, truncated: boolean, totalRows: number }}
     */
    function capDiffRows(rows, maxRows = MAX_DIFF_ROWS) {
        const list = Array.isArray(rows) ? rows : [];
        if (list.length <= maxRows) {
            return {
                visibleRows: list,
                truncated: false,
                totalRows: list.length,
            };
        }
        return {
            visibleRows: list.slice(0, maxRows),
            truncated: true,
            totalRows: list.length,
        };
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            MAX_DIFF_ROWS,
            computeSideBySideDiff,
            capDiffRows,
            summarizeResultStatuses,
            matchesResultStatusFilter,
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

    const {
        getSatoriBaseUrl,
        getContestID,
        classifyStatus,
        findProblemById,
        tagStatusCells,
        insertProblemLinks,
        parseHtmlDocument,
        isSafeSatoriHref,
    } = common;

    const contestID = getContestID(document.location.href);
    if (!contestID) {
        return;
    }

    const satoriBaseUrl = getSatoriBaseUrl();

    function getOrCreateButtonBar() {
        let buttonBar = document.querySelector('#content .button_bar');
        if (!buttonBar) {
            const contentEl = document.querySelector('#content');
            const table =
                document.querySelector('#content table.results') ||
                document.querySelector('table.results');
            if (!contentEl) {
                return null;
            }
            buttonBar = document.createElement('div');
            buttonBar.className = 'button_bar';
            if (table) {
                table.before(buttonBar);
            } else {
                contentEl.prepend(buttonBar);
            }
        }
        return buttonBar;
    }

    async function addFilteredProblemButtons() {
        const problemID = new URLSearchParams(document.location.search).get(
            'results_filter_problem',
        );
        if (!problemID || !/^\d+$/.test(problemID)) {
            return;
        }
        const buttonBar = getOrCreateButtonBar();
        if (!buttonBar) {
            return;
        }

        const submitButton = document.createElement('a');
        submitButton.className = 'button';
        submitButton.setAttribute(
            'href',
            `${satoriBaseUrl}contest/${contestID}/submit?select=${problemID}`,
        );
        submitButton.textContent = 'Submit another';
        buttonBar.appendChild(submitButton);

        try {
            const problems =
                (await browser.runtime.sendMessage({
                    action: 'getContestProblemList',
                    contestID,
                })) || {};
            const { entry } = findProblemById(problems, problemID);
            const statementHref = entry && (entry.href || entry.pdfHref);
            if (statementHref && isSafeSatoriHref(statementHref)) {
                const statementButton = document.createElement('a');
                statementButton.className = 'button se-problem-statement-btn';
                statementButton.setAttribute('href', statementHref);
                statementButton.textContent = 'Problem statement';
                if (entry.code && entry.title) {
                    statementButton.title = `${entry.code} - ${entry.title}`;
                }
                buttonBar.appendChild(statementButton);
            }
        } catch (error) {
            console.error('Failed to add problem statement button:', error);
        }
    }

    /**
     * Fetch a submission result page and extract its source code text.
     * @param {string} href
     * @returns {Promise<string>}
     */
    async function fetchSubmissionCode(href) {
        if (!isSafeSatoriHref(href)) {
            throw new Error('Invalid submission URL');
        }
        const url = new URL(href.trim(), satoriBaseUrl).href;
        if (!isSafeSatoriHref(url)) {
            throw new Error('Invalid submission URL');
        }
        const response = await fetch(url, { credentials: 'same-origin' });
        if (!response.ok) {
            throw new Error(`HTTP Status ${response.status}`);
        }
        const doc = parseHtmlDocument(await response.text());
        const blocks = doc.querySelectorAll('pre.literal-block');
        if (blocks.length === 0) {
            return '';
        }
        return Array.from(blocks)
            .map((b) => b.textContent)
            .join('\n');
    }

    /** @type {HTMLDialogElement | null} */
    let activeDiffDialogEl = null;

    /**
     * Build and display the accessible side-by-side diff dialog.
     * Styled via css/results-list.css so live dark-mode toggles restyle cleanly.
     * @param {{ submitId: string, href: string, status: string }} leftItem
     * @param {{ submitId: string, href: string, status: string }} rightItem
     */
    async function openDiffDialog(leftItem, rightItem) {
        if (activeDiffDialogEl && activeDiffDialogEl.isConnected) {
            activeDiffDialogEl.remove();
        }
        activeDiffDialogEl = null;

        const dialog = document.createElement('dialog');
        if (
            typeof HTMLDialogElement !== 'undefined' &&
            !(dialog instanceof HTMLDialogElement)
        ) {
            return;
        }
        dialog.id = 'se-diff-dialog';
        dialog.className = 'se-diff-dialog';
        activeDiffDialogEl = dialog;

        const container = document.createElement('div');
        container.className = 'se-diff-container';

        const header = document.createElement('div');
        header.className = 'se-diff-header';

        const titleWrap = document.createElement('div');
        titleWrap.className = 'se-diff-title';

        const makeLink = (item) => {
            const a = document.createElement('a');
            a.className = 'stdlink';
            a.setAttribute('href', item.href);
            a.textContent = `#${item.submitId}${item.status ? ` (${item.status})` : ''}`;
            return a;
        };

        const vsSpan = document.createElement('span');
        vsSpan.textContent = 'vs';
        const statsSpan = document.createElement('span');
        statsSpan.className = 'se-diff-stats';
        statsSpan.textContent = 'Loading...';

        titleWrap.append(
            document.createTextNode('Submission Diff: '),
            makeLink(leftItem),
            vsSpan,
            makeLink(rightItem),
            statsSpan,
        );

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'button se-diff-close-btn';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', () => {
            dialog.close();
        });

        header.append(titleWrap, closeBtn);

        const body = document.createElement('div');
        body.className = 'se-diff-body';

        const loadingNotice = document.createElement('p');
        loadingNotice.textContent = 'Loading submission source code...';
        body.appendChild(loadingNotice);

        container.append(header, body);
        dialog.appendChild(container);

        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) {
                dialog.close();
            }
        });
        dialog.addEventListener('close', () => {
            if (activeDiffDialogEl === dialog) {
                activeDiffDialogEl = null;
            }
            dialog.remove();
        });

        document.body.appendChild(dialog);
        if (typeof dialog.showModal === 'function') {
            dialog.showModal();
        } else {
            dialog.setAttribute('open', '');
        }

        try {
            const [codeA, codeB] = await Promise.all([
                fetchSubmissionCode(leftItem.href),
                fetchSubmissionCode(rightItem.href),
            ]);

            if (!codeA && !codeB) {
                statsSpan.textContent = '';
                const emptyMsg = document.createElement('p');
                emptyMsg.textContent =
                    'Source code is not available on these submission pages.';
                body.replaceChildren(emptyMsg);
                return;
            }

            const { rows, added, removed } = computeSideBySideDiff(codeA, codeB);
            statsSpan.textContent =
                added === 0 && removed === 0
                    ? '(Identical)'
                    : `(+${added} / -${removed})`;

            const diffTable = document.createElement('table');
            diffTable.className = 'se-diff-table';

            const thead = document.createElement('thead');
            const headTr = document.createElement('tr');
            const makeHeadCell = (text, isLineNum) => {
                const th = document.createElement('th');
                th.textContent = text;
                if (isLineNum) {
                    th.className = 'se-diff-col-ln';
                }
                return th;
            };
            headTr.append(
                makeHeadCell('', true),
                makeHeadCell(`#${leftItem.submitId}`, false),
                makeHeadCell('', true),
                makeHeadCell(`#${rightItem.submitId}`, false),
            );
            thead.appendChild(headTr);
            diffTable.appendChild(thead);

            const tbody = document.createElement('tbody');
            const { visibleRows, truncated, totalRows } = capDiffRows(rows);

            for (const row of visibleRows) {
                const tr = document.createElement('tr');
                tr.className = `se-diff-row se-diff-${row.type}`;

                const isDel = row.type === 'del' || row.type === 'mod';
                const isAdd = row.type === 'add' || row.type === 'mod';

                const leftLn = document.createElement('td');
                leftLn.className = isDel
                    ? 'se-diff-ln se-diff-ln-del'
                    : row.leftNum === null
                      ? 'se-diff-ln se-diff-ln-empty'
                      : 'se-diff-ln';
                leftLn.textContent =
                    row.leftNum !== null ? String(row.leftNum) : '';

                const leftCode = document.createElement('td');
                leftCode.className = isDel
                    ? 'se-diff-del se-diff-left'
                    : row.leftNum === null
                      ? 'se-diff-empty se-diff-left'
                      : 'se-diff-eq se-diff-left';
                leftCode.textContent = row.leftText;

                const rightLn = document.createElement('td');
                rightLn.className = isAdd
                    ? 'se-diff-ln se-diff-ln-add'
                    : row.rightNum === null
                      ? 'se-diff-ln se-diff-ln-empty'
                      : 'se-diff-ln';
                rightLn.textContent =
                    row.rightNum !== null ? String(row.rightNum) : '';

                const rightCode = document.createElement('td');
                rightCode.className = isAdd
                    ? 'se-diff-add'
                    : row.rightNum === null
                      ? 'se-diff-empty'
                      : 'se-diff-eq';
                rightCode.textContent = row.rightText;

                tr.append(leftLn, leftCode, rightLn, rightCode);
                tbody.appendChild(tr);
            }

            if (truncated) {
                const noticeTr = document.createElement('tr');
                noticeTr.className = 'se-diff-row se-diff-truncated';
                const noticeTd = document.createElement('td');
                noticeTd.colSpan = 4;
                noticeTd.className = 'se-diff-empty';
                noticeTd.textContent = `Diff truncated: showing first ${visibleRows.length} of ${totalRows} lines.`;
                noticeTr.appendChild(noticeTd);
                tbody.appendChild(noticeTr);
            }

            diffTable.appendChild(tbody);
            body.replaceChildren(diffTable);
        } catch (error) {
            console.error('Failed to load submissions for diff:', error);
            statsSpan.textContent = '(Error)';
            const errMsg = document.createElement('p');
            errMsg.textContent = `Failed to load submissions: ${error.message}`;
            body.replaceChildren(errMsg);
        }
    }

    function setupSubmissionDiff() {
        const table =
            document.querySelector('#content table.results') ||
            document.querySelector('table.results');
        if (!table) {
            return;
        }
        const tbody = table.tBodies[0] || table.querySelector('tbody');
        if (!tbody) {
            return;
        }
        const rows = Array.from(tbody.querySelectorAll(':scope > tr'));
        if (rows.length < 2) {
            return;
        }

        // Append Diff column as the LAST column so td:nth-child(2) remains the
        // Problem column for SatoriCommon.insertProblemLinks(true).
        const headerRow = rows[0];
        const diffTh = document.createElement('th');
        diffTh.className = 'se-diff-col';
        diffTh.textContent = 'Diff';
        diffTh.title = 'Select 2 submissions to compare side-by-side';
        headerRow.appendChild(diffTh);

        /** @type {Array<{ checkbox: HTMLInputElement, submitId: string, href: string, status: string, order: number }>} */
        const entries = [];

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            const td = document.createElement('td');
            td.className = 'centered small se-diff-col';

            const link = row.querySelector('td:first-child a[href]');
            const href = link?.getAttribute('href');
            const submitId = link ? link.textContent.trim() : '';

            if (href && isSafeSatoriHref(href) && submitId) {
                const statusCell =
                    row.querySelector('td.status') ||
                    row.querySelector('td:last-child');
                const status = statusCell ? statusCell.textContent.trim() : '';

                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.className = 'se-diff-checkbox';
                checkbox.setAttribute(
                    'aria-label',
                    `Select submission ${submitId} for diff`,
                );
                td.appendChild(checkbox);

                entries.push({
                    checkbox,
                    submitId,
                    href,
                    status,
                    order: i,
                });
            }

            row.appendChild(td);
        }

        if (entries.length < 2) {
            return;
        }

        let buttonBar = document.querySelector('#content .button_bar');
        if (!buttonBar) {
            buttonBar = document.createElement('div');
            buttonBar.className = 'button_bar';
            table.before(buttonBar);
        }

        const compareBtn = document.createElement('button');
        compareBtn.type = 'button';
        compareBtn.className = 'button se-compare-btn';
        compareBtn.disabled = true;
        compareBtn.textContent = 'Compare selected (0/2)';

        function updateSelectionState() {
            const selected = entries.filter((e) => e.checkbox.checked);
            const count = selected.length;
            compareBtn.textContent = `Compare selected (${count}/2)`;
            compareBtn.disabled = count !== 2;

            for (const entry of entries) {
                entry.checkbox.disabled = count >= 2 && !entry.checkbox.checked;
            }
        }

        for (const entry of entries) {
            entry.checkbox.addEventListener('change', updateSelectionState);
        }

        compareBtn.addEventListener('click', () => {
            const selected = entries.filter((e) => e.checkbox.checked);
            if (selected.length !== 2) {
                return;
            }
            // Show older submission (smaller numeric ID, or lower in table) on the left
            const id0 = parseInt(selected[0].submitId, 10);
            const id1 = parseInt(selected[1].submitId, 10);
            let leftItem = selected[0];
            let rightItem = selected[1];
            if (Number.isFinite(id0) && Number.isFinite(id1) && id0 !== id1) {
                if (id0 > id1) {
                    leftItem = selected[1];
                    rightItem = selected[0];
                }
            } else if (selected[0].order < selected[1].order) {
                leftItem = selected[1];
                rightItem = selected[0];
            }
            openDiffDialog(leftItem, rightItem);
        });

        buttonBar.appendChild(compareBtn);
    }

    function setupStatusFilterBar() {
        const table =
            document.querySelector('#content table.results') ||
            document.querySelector('table.results');
        if (!table) {
            return;
        }
        const tbody = table.tBodies[0] || table.querySelector('tbody');
        if (!tbody) {
            return;
        }
        const rows = Array.from(tbody.querySelectorAll(':scope > tr'));
        if (rows.length < 2) {
            return;
        }

        const dataEntries = [];
        for (let i = 1; i < rows.length; i++) {
            const row = rows[i];
            const statusCell =
                row.querySelector('td.status') ||
                row.querySelector('td:not(.se-diff-col):last-of-type') ||
                row.querySelector('td:last-child');
            const statusText = statusCell ? statusCell.textContent.trim() : '';
            dataEntries.push({ row, statusText });
        }

        if (dataEntries.length === 0) {
            return;
        }

        const summary = summarizeResultStatuses(
            dataEntries.map((e) => e.statusText),
            classifyStatus,
        );

        const bar = document.createElement('div');
        bar.id = 'se-results-filter-bar';
        bar.className = 'se-results-filter-bar';

        const chipsWrap = document.createElement('div');
        chipsWrap.className = 'se-results-filter-chips';
        chipsWrap.setAttribute('role', 'group');
        chipsWrap.setAttribute('aria-label', 'Filter submissions by status');

        const countEl = document.createElement('span');
        countEl.className = 'se-results-filter-count';

        const chipDefs = [
            { key: 'all', label: `All (${summary.total})` },
            { key: 'ok', label: `OK (${summary.okCount})` },
            { key: 'que', label: `QUE (${summary.queCount})` },
            { key: 'err', label: `Errors (${summary.errCount})` },
        ];
        for (const item of summary.distinct) {
            chipDefs.push({
                key: `exact:${item.label}`,
                label: `${item.label} (${item.count})`,
            });
        }

        let activeFilter = 'all';
        /** @type {HTMLButtonElement[]} */
        const chipButtons = [];

        function applyStatusFilter() {
            let visible = 0;
            for (const entry of dataEntries) {
                const match = matchesResultStatusFilter(
                    entry.statusText,
                    activeFilter,
                    classifyStatus,
                );
                entry.row.classList.toggle('se-result-filtered-out', !match);
                if (match) {
                    visible++;
                }
            }
            countEl.textContent = `Showing ${visible} of ${dataEntries.length}`;
        }

        for (const def of chipDefs) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'se-filter-btn';
            btn.dataset.statusFilter = def.key;
            btn.textContent = def.label;
            const isActive = def.key === activeFilter;
            btn.classList.toggle('se-filter-active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));

            btn.addEventListener('click', () => {
                activeFilter = def.key;
                for (const other of chipButtons) {
                    const active = other.dataset.statusFilter === activeFilter;
                    other.classList.toggle('se-filter-active', active);
                    other.setAttribute('aria-pressed', String(active));
                }
                applyStatusFilter();
            });

            chipButtons.push(btn);
            chipsWrap.appendChild(btn);
        }

        bar.append(chipsWrap, countEl);
        table.before(bar);
        applyStatusFilter();
    }

    tagStatusCells(document);
    addFilteredProblemButtons();
    setupStatusFilterBar();
    setupSubmissionDiff();
    insertProblemLinks(true).catch(console.error);
})();
