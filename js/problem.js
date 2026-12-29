(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const { SATORI_URL_HTTP, SATORI_URL_HTTPS } = config;
    const {
        getContestAndProblemID,
        parseHtmlDocument,
        sanitizeElementTree,
    } = common;

    const ids = getContestAndProblemID(document.location.href);
    if (!ids) {
        return;
    }

    const { contestID, problemID } = ids;
    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;
    const resultsUrl = `${satoriBaseUrl}contest/${contestID}/results?results_filter_problem=${problemID}`;

    const buttonBar = document.querySelector('#content > .buttton_bar');
    if (buttonBar) {
        const resultsButton = document.createElement('a');
        resultsButton.className = 'button';
        resultsButton.setAttribute('href', resultsUrl);
        resultsButton.textContent = 'Results';
        buttonBar.appendChild(resultsButton);
    }

    async function loadResults() {
        const response = await fetch(`${resultsUrl}&results_limit=20`, {
            credentials: 'same-origin',
        });
        if (!response.ok) {
            throw new Error(`HTTP status ${response.status}`);
        }

        const doc = parseHtmlDocument(await response.text());
        const remoteContent = doc.querySelector('#content');
        const remoteTable = remoteContent?.querySelector(
            ':scope > table.results',
        );
        if (!remoteTable) {
            return;
        }

        const table = document.importNode(remoteTable, true);
        sanitizeElementTree(table);

        for (const cell of table.querySelectorAll(
            'td:nth-child(2), th:nth-child(2)',
        )) {
            cell.remove();
        }

        const targetBody = table.tBodies[0] || table;
        const dataRows = table.querySelectorAll('tr:not(:first-child)');
        if (dataRows.length === 0) {
            const emptyRow = document.createElement('tr');
            const emptyTd = document.createElement('td');
            emptyTd.colSpan = 3;
            emptyTd.className = 'centered';
            emptyTd.textContent = 'No submissions yet';
            emptyRow.appendChild(emptyTd);
            targetBody.appendChild(emptyRow);
        }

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

        const contentEl = document.querySelector('#content');
        if (!contentEl) {
            return;
        }

        const sidebar = document.createElement('div');
        sidebar.id = 'results-sidebar';
        const heading = document.createElement('h3');
        heading.textContent = 'Recent submission results';
        sidebar.append(heading, table);
        contentEl.after(sidebar);
    }

    loadResults().catch(console.error);
})();
