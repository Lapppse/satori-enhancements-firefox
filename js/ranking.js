(function (root) {
    'use strict';

    const NUMBER_REGEX = /-?(\d+\.?\d+|\d*\.\d+)/;
    const TABLE_FOOTER_LABELS = ['Rank', 'Name', 'Score'];
    const PAGE_CONTENT_HEIGHT = 165;
    const MIN_TABLE_HEIGHT = 250;
    const EXTRA_DIACRITIC_MAP = { ł: 'l', Ł: 'l', đ: 'd', Đ: 'd', ø: 'o', Ø: 'o' };
    const POLISH_COLLATOR = new Intl.Collator('pl', { numeric: true });

    function findPointNumber(text) {
        const str = String(text ?? '').trim();
        if (str === '-') {
            return -Infinity;
        }
        const match = str.match(NUMBER_REGEX);
        if (!match) {
            return null;
        }
        const parsed = parseFloat(match[0]);
        if (Number.isNaN(parsed)) {
            return null;
        }
        const maxNumberPos = str.indexOf('(' + match[0] + ')');
        if (maxNumberPos !== -1 && maxNumberPos + 1 === str.indexOf(match[0])) {
            return parsed - 1000;
        }
        return parsed;
    }

    function normalizeSearchText(text) {
        return String(text ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[łŁđĐøØ]/g, (ch) => EXTRA_DIACRITIC_MAP[ch] || ch)
            .toLowerCase();
    }

    function enhanceRankingTable(table) {
        if (!table || table.classList.contains('se-ranking-table')) {
            return;
        }
        const tbody = table.tBodies[0];
        const thead = table.tHead;
        if (!tbody || !thead) {
            return;
        }

        for (const cg of Array.from(table.querySelectorAll('colgroup'))) {
            cg.remove();
        }

        const tfoot = document.createElement('tfoot');
        const rows = Array.from(tbody.rows);
        if (rows.length > 0) {
            const lastRow = rows[rows.length - 1];
            const firstThree = Array.from(lastRow.cells)
                .slice(0, 3)
                .map((c) => c.textContent.trim());
            if (
                TABLE_FOOTER_LABELS.every((label, i) => firstThree[i] === label)
            ) {
                tfoot.appendChild(lastRow.cloneNode(true));
                lastRow.remove();
            } else if (
                lastRow.querySelector('strong') &&
                lastRow.textContent.includes('Total')
            ) {
                tfoot.appendChild(lastRow);
            }
        }
        if (tfoot.rows.length > 0) {
            table.appendChild(tfoot);
        }

        table.classList.add('se-ranking-table');

        const toolbar = document.createElement('div');
        toolbar.className = 'se-ranking-toolbar';
        const info = document.createElement('span');
        info.className = 'se-ranking-info';
        const searchWrap = document.createElement('div');
        searchWrap.id = 'table-search-container';
        const searchInput = document.createElement('input');
        searchInput.id = 'table-search-input';
        searchInput.type = 'search';
        searchInput.placeholder = 'Search...';
        searchWrap.appendChild(searchInput);
        toolbar.append(info, searchWrap);

        const scrollWrap = document.createElement('div');
        scrollWrap.className = 'se-ranking-scroll';
        table.before(toolbar, scrollWrap);
        scrollWrap.appendChild(table);

        const dataRows = Array.from(tbody.rows);

        function refreshRows() {
            const query = normalizeSearchText(searchInput.value).trim();
            let visible = 0;
            for (const row of dataRows) {
                const text = normalizeSearchText(row.textContent);
                const show = !query || text.includes(query);
                row.classList.toggle('se-hidden', !show);
                row.classList.remove('se-odd', 'se-even');
                if (show) {
                    row.classList.add(visible % 2 === 0 ? 'se-odd' : 'se-even');
                    visible++;
                }
            }
            info.textContent = `Showing ${visible} of ${dataRows.length} entries`;
        }

        const headers = Array.from(thead.querySelectorAll('th'));
        let activeSort = { col: -1, dir: 1 };

        headers.forEach((th, colIdx) => {
            th.classList.add('sorting');
            th.addEventListener('click', () => {
                const dir =
                    activeSort.col === colIdx ? -activeSort.dir : 1;
                activeSort = { col: colIdx, dir };
                for (const h of headers) {
                    h.classList.remove('sorting_asc', 'sorting_desc');
                    h.classList.add('sorting');
                }
                th.classList.remove('sorting');
                th.classList.add(dir === 1 ? 'sorting_asc' : 'sorting_desc');

                dataRows.sort((a, b) => {
                    const ta = a.cells[colIdx]?.textContent.trim() || '';
                    const tb = b.cells[colIdx]?.textContent.trim() || '';
                    const na = findPointNumber(ta);
                    const nb = findPointNumber(tb);
                    if (na !== null && nb !== null && colIdx > 1) {
                        return (nb - na) * dir;
                    }
                    return POLISH_COLLATOR.compare(ta, tb) * dir;
                });
                const frag = document.createDocumentFragment();
                for (const row of dataRows) {
                    frag.appendChild(row);
                }
                tbody.appendChild(frag);
                refreshRows();
            });
        });

        searchInput.addEventListener('input', refreshRows);

        function updateSizing() {
            const firstCol = table.querySelector('th:nth-child(1), td:nth-child(1)');
            if (firstCol) {
                table.style.setProperty(
                    '--se-col1-width',
                    `${firstCol.getBoundingClientRect().width}px`,
                );
            }
            scrollWrap.style.maxHeight = `${Math.max(
                MIN_TABLE_HEIGHT,
                window.innerHeight - PAGE_CONTENT_HEIGHT,
            )}px`;
        }

        refreshRows();
        updateSizing();
        window.addEventListener('resize', updateSizing);
    }

    if (typeof document !== 'undefined') {
        for (const table of document.querySelectorAll(
            'div.ranking .mainsphinx table.docutils',
        )) {
            enhanceRankingTable(table);
        }
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { findPointNumber, normalizeSearchText, enhanceRankingTable };
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
