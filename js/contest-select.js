(function () {
    'use strict';

    const { isSafeSatoriHref } = globalThis.SatoriCommon;

    function findJoinedContestsTable() {
        const headings = document.querySelectorAll('#content h3');
        for (const heading of headings) {
            if (heading.textContent.includes('Joined contests:')) {
                const next = heading.nextElementSibling;
                if (next && next.matches('table.results')) {
                    return next;
                }
            }
        }
        return null;
    }

    function storeContestList() {
        const table = findJoinedContestsTable();
        if (!table) {
            return;
        }

        const trs = table.querySelectorAll('tr');
        const rows = [];
        for (let i = 1; i < trs.length; i++) {
            const tr = trs[i];
            const link = tr.querySelector('td:nth-child(1) .stdlink');
            if (!link) {
                continue;
            }
            const href = link.getAttribute('href');
            if (!isSafeSatoriHref(href)) {
                continue;
            }
            const descriptionCell = tr.querySelector('td:nth-child(2)');
            rows.push({
                href,
                name: link.textContent.trim(),
                description: descriptionCell
                    ? descriptionCell.textContent.trim()
                    : '',
            });
        }

        browser.runtime
            .sendMessage({
                action: 'setJoinedContestList',
                contestList: rows,
            })
            .catch(console.error);
    }

    storeContestList();
})();
