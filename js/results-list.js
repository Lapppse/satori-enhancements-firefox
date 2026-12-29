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

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { computeSideBySideDiff };
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return;
    }

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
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

    const contestID = getContestID(document.location.href);
    if (!contestID) {
        return;
    }

    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;

    function addSubmitAnotherButton() {
        const problemID = new URLSearchParams(document.location.search).get(
            'results_filter_problem',
        );
        if (!problemID || !/^\d+$/.test(problemID)) {
            return;
        }
        const buttonBar = document.querySelector('#content .button_bar');
        if (!buttonBar) {
            return;
        }
        const button = document.createElement('a');
        button.className = 'button';
        button.setAttribute(
            'href',
            `${satoriBaseUrl}contest/${contestID}/submit?select=${problemID}`,
        );
        button.textContent = 'Submit another';
        buttonBar.appendChild(button);
    }

    /**
     * Fetch a submission result page and extract its source code text.
     * @param {string} href
     * @returns {Promise<string>}
     */
    async function fetchSubmissionCode(href) {
        const url = new URL(href, window.location.href).href;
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

    /**
     * Build and display the accessible side-by-side diff dialog.
     * Uses safe DOM APIs and lightweight element.style defaults so it renders
     * cleanly even without a dedicated results-list stylesheet.
     * @param {{ submitId: string, href: string, status: string }} leftItem
     * @param {{ submitId: string, href: string, status: string }} rightItem
     */
    async function openDiffDialog(leftItem, rightItem) {
        const existing = document.getElementById('se-diff-dialog');
        if (existing) {
            existing.remove();
        }

        const isDark = document.documentElement.classList.contains('se-dark-mode');

        const dialog = document.createElement('dialog');
        dialog.id = 'se-diff-dialog';
        dialog.className = 'se-diff-dialog';
        dialog.style.width = 'min(94vw, 1280px)';
        dialog.style.maxHeight = '88vh';
        dialog.style.padding = '0';
        dialog.style.border = isDark ? '1px solid #454a60' : '1px solid #b5b5cc';
        dialog.style.borderRadius = '6px';
        dialog.style.backgroundColor = isDark ? '#1c1e28' : '#ffffff';
        dialog.style.color = isDark ? '#e6e8f2' : '#1f2328';
        dialog.style.overflow = 'hidden';

        const container = document.createElement('div');
        container.className = 'se-diff-container';
        container.style.display = 'flex';
        container.style.flexDirection = 'column';
        container.style.maxHeight = '88vh';

        const header = document.createElement('div');
        header.className = 'se-diff-header';
        header.style.display = 'flex';
        header.style.alignItems = 'center';
        header.style.justifyContent = 'space-between';
        header.style.gap = '12px';
        header.style.padding = '10px 14px';
        header.style.borderBottom = isDark
            ? '1px solid #383c4e'
            : '1px solid #d8d8e8';
        header.style.backgroundColor = isDark ? '#242736' : '#f4f4fa';

        const titleWrap = document.createElement('div');
        titleWrap.style.display = 'flex';
        titleWrap.style.flexWrap = 'wrap';
        titleWrap.style.alignItems = 'center';
        titleWrap.style.gap = '8px';
        titleWrap.style.fontWeight = '600';
        titleWrap.style.fontSize = '13px';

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
        statsSpan.style.fontWeight = '500';
        statsSpan.style.fontSize = '12px';
        statsSpan.style.opacity = '0.85';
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
        closeBtn.style.cursor = 'pointer';
        closeBtn.addEventListener('click', () => {
            dialog.close();
        });

        header.append(titleWrap, closeBtn);

        const body = document.createElement('div');
        body.className = 'se-diff-body';
        body.style.overflow = 'auto';
        body.style.flex = '1 1 auto';
        body.style.padding = '10px';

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
            diffTable.style.width = '100%';
            diffTable.style.borderCollapse = 'collapse';
            diffTable.style.fontFamily =
                "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";
            diffTable.style.fontSize = '12px';
            diffTable.style.lineHeight = '1.4';
            diffTable.style.tableLayout = 'fixed';

            const thead = document.createElement('thead');
            const headTr = document.createElement('tr');
            const makeHeadCell = (text, width) => {
                const th = document.createElement('th');
                th.textContent = text;
                th.style.textAlign = 'left';
                th.style.padding = '4px 8px';
                th.style.borderBottom = isDark
                    ? '1px solid #383c4e'
                    : '1px solid #d0d7de';
                th.style.backgroundColor = isDark ? '#242736' : '#f6f8fa';
                if (width) {
                    th.style.width = width;
                }
                return th;
            };
            headTr.append(
                makeHeadCell('', '42px'),
                makeHeadCell(`#${leftItem.submitId}`),
                makeHeadCell('', '42px'),
                makeHeadCell(`#${rightItem.submitId}`),
            );
            thead.appendChild(headTr);
            diffTable.appendChild(thead);

            const tbody = document.createElement('tbody');
            const delBg = isDark ? 'rgba(248, 81, 73, 0.22)' : '#ffebe9';
            const addBg = isDark ? 'rgba(63, 185, 80, 0.22)' : '#e6ffec';
            const emptyBg = isDark ? '#222531' : '#f6f8fa';
            const borderCol = isDark ? '#2e3242' : '#eaeef2';

            for (const row of rows) {
                const tr = document.createElement('tr');
                tr.className = `se-diff-row se-diff-${row.type}`;

                const leftLn = document.createElement('td');
                leftLn.className = 'se-diff-ln';
                leftLn.textContent =
                    row.leftNum !== null ? String(row.leftNum) : '';
                leftLn.style.textAlign = 'right';
                leftLn.style.padding = '1px 6px';
                leftLn.style.userSelect = 'none';
                leftLn.style.opacity = '0.55';
                leftLn.style.borderRight = `1px solid ${borderCol}`;
                leftLn.style.verticalAlign = 'top';

                const leftCode = document.createElement('td');
                leftCode.className =
                    row.type === 'del' || row.type === 'mod'
                        ? 'se-diff-del'
                        : row.leftNum === null
                          ? 'se-diff-empty'
                          : 'se-diff-eq';
                leftCode.textContent = row.leftText;
                leftCode.style.whiteSpace = 'pre-wrap';
                leftCode.style.wordBreak = 'break-all';
                leftCode.style.padding = '1px 8px';
                leftCode.style.borderRight = `1px solid ${borderCol}`;
                leftCode.style.verticalAlign = 'top';

                const rightLn = document.createElement('td');
                rightLn.className = 'se-diff-ln';
                rightLn.textContent =
                    row.rightNum !== null ? String(row.rightNum) : '';
                rightLn.style.textAlign = 'right';
                rightLn.style.padding = '1px 6px';
                rightLn.style.userSelect = 'none';
                rightLn.style.opacity = '0.55';
                rightLn.style.borderRight = `1px solid ${borderCol}`;
                rightLn.style.verticalAlign = 'top';

                const rightCode = document.createElement('td');
                rightCode.className =
                    row.type === 'add' || row.type === 'mod'
                        ? 'se-diff-add'
                        : row.rightNum === null
                          ? 'se-diff-empty'
                          : 'se-diff-eq';
                rightCode.textContent = row.rightText;
                rightCode.style.whiteSpace = 'pre-wrap';
                rightCode.style.wordBreak = 'break-all';
                rightCode.style.padding = '1px 8px';
                rightCode.style.verticalAlign = 'top';

                if (row.type === 'del' || row.type === 'mod') {
                    leftLn.style.backgroundColor = delBg;
                    leftCode.style.backgroundColor = delBg;
                } else if (row.leftNum === null) {
                    leftLn.style.backgroundColor = emptyBg;
                    leftCode.style.backgroundColor = emptyBg;
                }

                if (row.type === 'add' || row.type === 'mod') {
                    rightLn.style.backgroundColor = addBg;
                    rightCode.style.backgroundColor = addBg;
                } else if (row.rightNum === null) {
                    rightLn.style.backgroundColor = emptyBg;
                    rightCode.style.backgroundColor = emptyBg;
                }

                tr.append(leftLn, leftCode, rightLn, rightCode);
                tbody.appendChild(tr);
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
        compareBtn.style.marginLeft = '4px';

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

    addSubmitAnotherButton();
    setupSubmissionDiff();
    insertProblemLinks(true).catch(console.error);
})();
