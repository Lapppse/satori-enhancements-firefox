(function () {
    'use strict';

    const { getContestID, isSafeSatoriHref } = globalThis.SatoriCommon;

    /** @type {HTMLDialogElement | null} */
    let contestSelectDialogEl = null;

    async function addContestChangeDialog() {
        const contestList = await browser.runtime.sendMessage({
            action: 'getJoinedContestList',
        });
        if (!Array.isArray(contestList) || contestList.length === 0) {
            return;
        }

        const validContests = contestList.filter(
            (contest) => contest && isSafeSatoriHref(contest.href),
        );
        if (validContests.length === 0) {
            return;
        }

        const link = document.querySelector('#header a[href="/contest/select"]');
        if (
            !link ||
            (contestSelectDialogEl && contestSelectDialogEl.isConnected)
        ) {
            return;
        }

        const table = document.createElement('table');
        table.className = 'results';
        const tbody = document.createElement('tbody');

        for (const { name, href } of validContests) {
            const row = document.createElement('tr');
            const cell = document.createElement('td');
            const anchor = document.createElement('a');
            anchor.className = 'stdlink';
            anchor.setAttribute('href', href);
            anchor.textContent = String(name ?? '');
            cell.appendChild(anchor);
            row.appendChild(cell);
            tbody.appendChild(row);
        }

        const lastRow = document.createElement('tr');
        const lastCell = document.createElement('td');
        lastCell.className = 'centered';
        const seeAllAnchor = document.createElement('a');
        seeAllAnchor.className = 'stdlink';
        seeAllAnchor.setAttribute('href', '/contest/select');
        seeAllAnchor.textContent = 'See all contests';
        lastCell.appendChild(seeAllAnchor);
        lastRow.appendChild(lastCell);
        tbody.appendChild(lastRow);

        table.appendChild(tbody);

        const dialog = document.createElement('dialog');
        if (
            typeof HTMLDialogElement !== 'undefined' &&
            !(dialog instanceof HTMLDialogElement)
        ) {
            return;
        }
        dialog.id = 'contest-select-dialog';

        const heading = document.createElement('h3');
        heading.textContent = 'Select contest';

        dialog.appendChild(heading);
        dialog.appendChild(table);
        link.after(dialog);
        contestSelectDialogEl = dialog;

        document.addEventListener('pointerdown', (event) => {
            if (dialog.open && !dialog.contains(event.target)) {
                dialog.close();
            }
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && dialog.open) {
                dialog.close();
            }
        });

        document.addEventListener('se:open-contest-dialog', (event) => {
            event.preventDefault();
            if (!dialog.open) {
                dialog.show();
            }
        });

        link.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!dialog.open) {
                dialog.show();
            }
        });
    }

    const contestID = getContestID(document.location.href);
    browser.runtime
        .sendMessage(
            contestID
                ? { action: 'saveLastContestID', contestID }
                : { action: 'saveLastContestID' },
        )
        .catch(console.error);

    addContestChangeDialog().catch(console.error);
})();
