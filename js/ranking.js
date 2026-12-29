(function (root) {
    'use strict';

    const NUMBER_REGEX = /-?(\d+\.?\d+|\d*\.?\d+)/;
    const TABLE_FOOTER_LABELS = ['Rank', 'Name', 'Score'];

    // Table max-height is calculated as viewport height - this value
    const PAGE_CONTENT_HEIGHT = 165;
    const MIN_TABLE_HEIGHT = 250;

    // Characters that do not decompose to ASCII base letters under Unicode NFD
    const EXTRA_DIACRITIC_MAP = {
        ł: 'l',
        Ł: 'l',
        đ: 'd',
        Đ: 'd',
        ø: 'o',
        Ø: 'o',
        ß: 'ss',
        æ: 'ae',
        Æ: 'ae',
        œ: 'oe',
        Œ: 'oe',
    };

    const RANK_HEADER_REGEX =
        /^(rank|lp\.?|#|place|miejsce|pos\.?|position)$/i;
    const STRING_HEADER_REGEX =
        /\b(name|imi[eę]|nazwisko|user|login|team|dru[zż]yna|uczestnik|contestant)\b/i;
    const LOGGED_IN_TEXT_REGEX =
        /(?:Logged in as|Zalogowany jako)\s*:?\s*([^\n|•·()[\]]+?)(?:\s*(?:[|\n•·()[\]]|Logout|Log out|Wyloguj|Change password|Profile|Profil)|$)/i;
    const GENERIC_PROFILE_LINK_REGEX =
        /^(profile|profil|logout|log out|wyloguj|account|konto|settings|ustawienia)$/i;

    const POLISH_COLLATOR = new Intl.Collator('pl', { numeric: true });

    /**
     * Extract a numeric score value from a Satori ranking cell.
     * - '-' -> -Infinity (lowest possible score)
     * - '(x)' (when parentheses wrap the first matched number) -> x - 1000
     * - numeric text (including '0.00 (1.00)') -> first matched number
     * - non-numeric text -> null
     * @param {string} text
     * @returns {number|null}
     */
    function findPointNumber(text) {
        const str = String(text ?? '').trim();
        if (str === '-') {
            // Treat "-" as the lowest possible number of points
            return -Infinity;
        }
        const match = str.match(NUMBER_REGEX);
        if (!match || match.length === 0) {
            return null;
        }
        const parsed = parseFloat(match[0]);
        if (Number.isNaN(parsed)) {
            return null;
        }

        const maxNumberPos = str.indexOf('(' + match[0] + ')');
        if (
            maxNumberPos !== -1 &&
            // Don't match "0.00 (1.00)"
            maxNumberPos + 1 === str.indexOf(match[0])
        ) {
            // e.g. "(1.0)" - indicates number of points granted for solving
            // problem (but not the actual number of points one has got)
            return parsed - 1000;
        }
        return parsed;
    }

    /**
     * Compute the negated score order value so that an ascending sort
     * displays highest scores first (matching Satori ranking convention).
     * @param {string} text
     * @returns {number|null}
     */
    function getScoreOrderValue(text) {
        const val = findPointNumber(text);
        if (val === null) {
            return null;
        }
        return val === 0 ? 0 : -val;
    }

    /**
     * Normalize text for diacritic-insensitive, case-insensitive search,
     * including Polish characters such as ł/Ł.
     * @param {string} text
     * @returns {string}
     */
    function normalizeSearchText(text) {
        return String(text ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[łŁđĐøØßæÆœŒ]/g, (ch) => EXTRA_DIACRITIC_MAP[ch] || ch)
            .toLowerCase();
    }

    /**
     * Check whether a pre-normalized row string matches all whitespace-separated
     * search tokens in the query.
     * @param {string} normalizedRowText
     * @param {string} query
     * @returns {boolean}
     */
    function matchesSearchQuery(normalizedRowText, query) {
        const normalizedQuery = normalizeSearchText(query).trim();
        if (normalizedQuery === '') {
            return true;
        }
        const tokens = normalizedQuery.split(/\s+/);
        return tokens.every((token) => normalizedRowText.includes(token));
    }

    /**
     * Determine column sorting strategy: 'string', 'rank', or 'score'.
     * @param {string} headerText
     * @param {string[]} cellTexts
     * @returns {'string'|'rank'|'score'}
     */
    function detectColumnType(headerText, cellTexts) {
        const header = String(headerText ?? '').trim();
        if (STRING_HEADER_REGEX.test(header)) {
            return 'string';
        }
        if (RANK_HEADER_REGEX.test(header)) {
            return 'rank';
        }
        if (Array.isArray(cellTexts) && cellTexts.length > 0) {
            const hasNumeric = cellTexts.some(
                (t) => findPointNumber(t) !== null,
            );
            if (!hasNumeric) {
                return 'string';
            }
        }
        return 'score';
    }

    /**
     * Compare two cell text values according to column type.
     * - 'score': uses negated findPointNumber so ascending places highest score first
     * - 'rank': uses natural numeric order (1, 2, 3, ...)
     * - 'string': uses Polish locale collation (Intl.Collator('pl'))
     * @param {string} textA
     * @param {string} textB
     * @param {'string'|'rank'|'score'} colType
     * @returns {number}
     */
    function compareCellValues(textA, textB, colType) {
        const a = String(textA ?? '').trim();
        const b = String(textB ?? '').trim();

        if (colType === 'string') {
            return POLISH_COLLATOR.compare(a, b);
        }

        const keyA =
            colType === 'rank' ? findPointNumber(a) : getScoreOrderValue(a);
        const keyB =
            colType === 'rank' ? findPointNumber(b) : getScoreOrderValue(b);

        if (keyA !== null && keyB !== null) {
            if (keyA === keyB) {
                return 0;
            }
            return keyA < keyB ? -1 : 1;
        }
        if (keyA !== null) {
            return -1;
        }
        if (keyB !== null) {
            return 1;
        }
        return POLISH_COLLATOR.compare(a, b);
    }

    /**
     * Calculate maximum scroll container height based on viewport height.
     * @param {number} viewportHeight
     * @returns {number}
     */
    function calculateTableMaxHeight(viewportHeight) {
        return Math.max(
            viewportHeight - PAGE_CONTENT_HEIGHT,
            MIN_TABLE_HEIGHT,
        );
    }

    /**
     * RFC-4180 CSV field escaping.
     * Quotes fields containing commas, double quotes, CR, or LF.
     * @param {string} value
     * @returns {string}
     */
    function escapeCsvField(value) {
        const str = String(value ?? '');
        if (/[",\r\n]/.test(str)) {
            return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
    }

    /**
     * Serialize table headers and visible rows into RFC-4180 CSV text.
     * @param {string[]} headers
     * @param {string[][]} rows
     * @returns {string}
     */
    function serializeToCsv(headers, rows) {
        const lines = [];
        if (Array.isArray(headers) && headers.length > 0) {
            lines.push(headers.map(escapeCsvField).join(','));
        }
        for (const row of rows) {
            lines.push(row.map(escapeCsvField).join(','));
        }
        return lines.join('\r\n');
    }

    /**
     * Build a sanitized CSV filename from the current ranking page pathname.
     * @param {string} pathname
     * @returns {string}
     */
    function buildCsvFilename(pathname) {
        const path = String(pathname ?? '').trim();
        const contestMatch = path.match(/\/contest\/([^/]+)\/ranking\/([^/]+)/i);
        if (contestMatch) {
            const contest = contestMatch[1].replace(/[^a-zA-Z0-9._-]+/g, '-');
            const page = contestMatch[2].replace(/[^a-zA-Z0-9._-]+/g, '-');
            return `ranking-${contest}-${page}.csv`;
        }
        const slug = path
            .replace(/^\/+|\/+$/g, '')
            .replace(/[^a-zA-Z0-9._-]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '');
        if (!slug) {
            return 'ranking.csv';
        }
        return slug.toLowerCase().startsWith('ranking-')
            ? `${slug}.csv`
            : `ranking-${slug}.csv`;
    }

    /**
     * Detect logged-in user's name/login from Satori's header.
     * Prefers SatoriCommon.getLoggedInUsername(doc) when loaded, with safe fallback.
     * @param {Document} doc
     * @returns {string|null}
     */
    function detectLoggedInUsername(doc) {
        if (
            root.SatoriCommon &&
            typeof root.SatoriCommon.getLoggedInUsername === 'function'
        ) {
            try {
                const name = root.SatoriCommon.getLoggedInUsername(doc);
                if (typeof name === 'string' && name.trim() !== '') {
                    return name.trim();
                }
            } catch (_err) {
                // Fall through to local fallback
            }
        }
        if (!doc || typeof doc.querySelector !== 'function') {
            return null;
        }
        const header = doc.querySelector('#header');
        if (!header) {
            return null;
        }
        const text = header.textContent || '';
        const textMatch = text.match(LOGGED_IN_TEXT_REGEX);
        if (textMatch && textMatch[1]) {
            const candidate = textMatch[1].trim();
            if (candidate !== '') {
                return candidate;
            }
        }
        if (typeof header.querySelectorAll === 'function') {
            const profileLinks = header.querySelectorAll(
                'a[href*="/profile"], a[href*="/user/"], a[href*="/account"]',
            );
            for (const link of profileLinks) {
                const label = (link.textContent || '').trim();
                if (label !== '' && !GENERIC_PROFILE_LINK_REGEX.test(label)) {
                    return label;
                }
            }
        }
        return null;
    }

    /**
     * Find the row index matching the logged-in username against the Name column.
     * Prefers exact normalized match before diacritic-insensitive contains match.
     * @param {string[]} nameCellTexts
     * @param {string|null|undefined} username
     * @returns {number} matched row index or -1
     */
    function findMatchingUserRowIndex(nameCellTexts, username) {
        const normUser = normalizeSearchText(username).trim();
        if (!normUser || !Array.isArray(nameCellTexts)) {
            return -1;
        }
        const normalizedCells = nameCellTexts.map((t) =>
            normalizeSearchText(t).trim(),
        );

        // 1. Exact diacritic-insensitive match
        for (let i = 0; i < normalizedCells.length; i += 1) {
            if (normalizedCells[i] === normUser) {
                return i;
            }
        }

        // 2. Diacritic-insensitive contains match (avoid single-char noise)
        if (normUser.length >= 2) {
            for (let i = 0; i < normalizedCells.length; i += 1) {
                const cell = normalizedCells[i];
                if (!cell) {
                    continue;
                }
                if (
                    cell.includes(normUser) ||
                    (cell.length >= 3 && normUser.includes(cell))
                ) {
                    return i;
                }
            }
        }

        return -1;
    }

    /**
     * Safe helper to check whether the ranking enhancer feature toggle is enabled.
     * @returns {Promise<boolean>}
     */
    async function isRankingEnhancerEnabled() {
        const featureKey =
            (root.SatoriConfig &&
                root.SatoriConfig.FEATURE_RANKING_ENHANCER_KEY) ||
            'featureRankingEnhancer';
        try {
            if (
                root.SatoriCommon &&
                typeof root.SatoriCommon.getSettings === 'function'
            ) {
                const settings = await root.SatoriCommon.getSettings({
                    [featureKey]: true,
                });
                return settings ? settings[featureKey] !== false : true;
            }
            if (typeof browser !== 'undefined' && browser.storage) {
                const area = browser.storage.sync || browser.storage.local;
                if (area && typeof area.get === 'function') {
                    const result = await area.get({ [featureKey]: true });
                    return result ? result[featureKey] !== false : true;
                }
            }
        } catch (_err) {
            return true;
        }
        return true;
    }

    function getDefaultLocalStorage() {
        if (
            typeof browser !== 'undefined' &&
            browser.storage &&
            browser.storage.local
        ) {
            return browser.storage.local;
        }
        return null;
    }

    async function safeStorageGet(storageArea, keys) {
        if (!storageArea || typeof storageArea.get !== 'function') {
            return {};
        }
        try {
            const result = await storageArea.get(keys);
            return result && typeof result === 'object' ? result : {};
        } catch (_err) {
            return {};
        }
    }

    async function safeStorageSet(storageArea, data) {
        if (!storageArea || typeof storageArea.set !== 'function') {
            return;
        }
        try {
            await storageArea.set(data);
        } catch (_err) {
            // Ignore storage quota / permission errors gracefully
        }
    }

    /**
     * Enhance a Satori ranking <table> with native sorting, live diacritic-insensitive
     * search, footer handling, zebra striping, sticky header/footer/columns,
     * self-row highlight + jump button, row pinning, sort memory, and CSV export.
     * @param {HTMLTableElement} table
     * @param {Window} [win]
     * @param {object} [options]
     */
    function enhanceRankingTable(table, win, options) {
        if (!table || table.dataset.seRankingInitialized === 'true') {
            return null;
        }

        const doc = table.ownerDocument;
        const view = win || doc.defaultView;
        const tbody = table.tBodies && table.tBodies[0];
        if (!tbody) {
            return null;
        }

        const opts = options && typeof options === 'object' ? options : {};
        const storageLocal =
            opts.storageLocal !== undefined
                ? opts.storageLocal
                : getDefaultLocalStorage();
        const pathname =
            typeof opts.pathname === 'string'
                ? opts.pathname
                : (view && view.location && view.location.pathname) ||
                  '/ranking';
        const pinsStorageKey = `rankingPins-${pathname}`;
        const sortStorageKey = `rankingSort-${pathname}`;

        table.dataset.seRankingInitialized = 'true';

        function getOrCreateTfoot() {
            if (table.tFoot) {
                return table.tFoot;
            }
            const tfoot = doc.createElement('tfoot');
            table.appendChild(tfoot);
            return tfoot;
        }

        // Check if there's a ranking footer inside <tbody> by checking if the last
        // table row has specific labels (['Rank', 'Name', 'Score'])
        let hiddenFooterRow = null;
        const initialBodyRows = Array.from(tbody.rows);
        if (initialBodyRows.length > 0) {
            const lastRow = initialBodyRows[initialBodyRows.length - 1];
            const footerLabels = Array.from(
                lastRow.querySelectorAll(':scope > td'),
                (td) => td.textContent.trim(),
            );
            if (
                TABLE_FOOTER_LABELS.every((label) =>
                    footerLabels.includes(label),
                )
            ) {
                const tfoot = getOrCreateTfoot();
                tfoot.appendChild(lastRow.cloneNode(true));
                // Don't remove the last row as some custom CSS stylesheets expect it
                // to be there (like: "don't include person number in the last row")
                lastRow.style.display = 'none';
                lastRow.classList.add('se-hidden');
                hiddenFooterRow = lastRow;
            }
        }

        // Move "Total" line, if present (indicated by <strong> in first cell), to <tfoot>
        for (const row of Array.from(tbody.rows)) {
            if (row === hiddenFooterRow) {
                continue;
            }
            if (row.querySelector(':scope > td:first-child strong')) {
                const tfoot = getOrCreateTfoot();
                tfoot.appendChild(row);
            }
        }

        // Remove <colgroup> as it interferes with sticky column sizing on Firefox
        for (const colgroup of Array.from(table.querySelectorAll('colgroup'))) {
            colgroup.remove();
        }

        // Ensure <thead> exists if the table placed a header row inside <tbody>
        if (!table.tHead && tbody.rows.length > 0) {
            const firstRow = tbody.rows[0];
            if (
                firstRow !== hiddenFooterRow &&
                firstRow.querySelector(':scope > th') &&
                !firstRow.querySelector(':scope > td')
            ) {
                const thead = doc.createElement('thead');
                thead.appendChild(firstRow);
                table.insertBefore(thead, tbody);
            }
        }

        const headerRow =
            table.tHead && table.tHead.rows.length > 0
                ? table.tHead.rows[table.tHead.rows.length - 1]
                : null;
        const headerCells = headerRow
            ? Array.from(headerRow.querySelectorAll(':scope > th'))
            : [];

        // Map each <th> to its corresponding cell index in <tbody> rows
        const headerColIndices = [];
        let colCursor = 0;
        for (const th of headerCells) {
            headerColIndices.push(colCursor);
            colCursor += th.colSpan || 1;
        }

        const dataRows = Array.from(tbody.rows).filter(
            (row) => row !== hiddenFooterRow,
        );

        const colTypes = headerCells.map((th, idx) => {
            const colIdx = headerColIndices[idx];
            const columnTexts = dataRows.map((row) =>
                row.cells[colIdx] ? row.cells[colIdx].textContent : '',
            );
            return detectColumnType(th.textContent, columnTexts);
        });

        // Identify the Name column index (for user matching and pinning)
        let nameColIndex = -1;
        for (let i = 0; i < headerCells.length; i += 1) {
            if (STRING_HEADER_REGEX.test(headerCells[i].textContent.trim())) {
                nameColIndex = headerColIndices[i];
                break;
            }
        }
        if (nameColIndex === -1) {
            nameColIndex = headerColIndices.length >= 2 ? headerColIndices[1] : 0;
        }

        // Build row metadata BEFORE inserting pin buttons so cellTexts & CSV are clean
        const rowEntries = dataRows.map((row, originalIndex) => {
            const cellTexts = Array.from(row.cells, (cell) =>
                cell.textContent.trim(),
            );
            for (let i = 0; i < headerCells.length; i += 1) {
                const colIdx = headerColIndices[i];
                const cell = row.cells[colIdx];
                if (!cell) {
                    continue;
                }
                if (colTypes[i] === 'score') {
                    const orderVal = getScoreOrderValue(cellTexts[colIdx]);
                    if (orderVal !== null) {
                        cell.setAttribute('data-order', String(orderVal));
                    }
                }
            }
            const nameText = cellTexts[nameColIndex] ?? '';
            const pinKey =
                normalizeSearchText(nameText).trim() ||
                normalizeSearchText(cellTexts.join(' ')).trim();
            return {
                row,
                originalIndex,
                cellTexts,
                nameText,
                pinKey,
                pinned: false,
                pinButton: null,
                searchText: normalizeSearchText(cellTexts.join(' ')),
            };
        });

        // Detect logged-in user's row
        const loggedInUsername =
            opts.username !== undefined
                ? opts.username
                : detectLoggedInUsername(doc);
        const myRowIndex = findMatchingUserRowIndex(
            rowEntries.map((entry) => entry.nameText),
            loggedInUsername,
        );
        const myRowEntry = myRowIndex >= 0 ? rowEntries[myRowIndex] : null;
        if (myRowEntry) {
            myRowEntry.row.classList.add('se-my-row');
        }

        // Build wrapper, toolbar (info + actions + search), and scroll container
        table.classList.add('se-ranking-table');

        const wrapper = doc.createElement('div');
        wrapper.className = 'se-ranking-wrapper';

        const toolbar = doc.createElement('div');
        toolbar.className = 'se-ranking-toolbar';

        const infoEl = doc.createElement('div');
        infoEl.className = 'se-ranking-info';
        infoEl.setAttribute('role', 'status');
        infoEl.setAttribute('aria-live', 'polite');

        const actionsContainer = doc.createElement('div');
        actionsContainer.className = 'se-ranking-actions';

        let jumpMeButton = null;
        if (myRowEntry) {
            jumpMeButton = doc.createElement('button');
            jumpMeButton.type = 'button';
            jumpMeButton.className = 'se-ranking-btn se-jump-me-btn';
            jumpMeButton.textContent = 'Jump to me';
            actionsContainer.appendChild(jumpMeButton);
        }

        const exportCsvButton = doc.createElement('button');
        exportCsvButton.type = 'button';
        exportCsvButton.className = 'se-ranking-btn se-export-csv-btn';
        exportCsvButton.textContent = 'Export CSV';
        actionsContainer.appendChild(exportCsvButton);

        const searchContainer = doc.createElement('div');
        searchContainer.id = 'table-search-container';

        const searchInput = doc.createElement('input');
        searchInput.type = 'search';
        searchInput.id = 'table-search-input';
        searchInput.placeholder = 'Search';
        searchInput.setAttribute('aria-label', 'Search ranking');

        searchContainer.appendChild(searchInput);
        actionsContainer.appendChild(searchContainer);

        toolbar.appendChild(infoEl);
        toolbar.appendChild(actionsContainer);

        const scrollContainer = doc.createElement('div');
        scrollContainer.className = 'se-ranking-scroll';

        const parent = table.parentNode;
        if (parent) {
            parent.insertBefore(wrapper, table);
        }
        wrapper.appendChild(toolbar);
        wrapper.appendChild(scrollContainer);
        scrollContainer.appendChild(table);

        function updateRowStripingAndInfo() {
            let visibleCount = 0;
            for (const entry of rowEntries) {
                const isHidden = entry.row.classList.contains('se-hidden');
                if (isHidden) {
                    entry.row.classList.remove('se-odd', 'se-even');
                } else {
                    const isOdd = visibleCount % 2 === 0;
                    entry.row.classList.toggle('se-odd', isOdd);
                    entry.row.classList.toggle('se-even', !isOdd);
                    visibleCount += 1;
                }
            }
            const total = rowEntries.length;
            const unit = total === 1 ? 'entry' : 'entries';
            const hasFilter = searchInput.value.trim() !== '';
            infoEl.textContent = hasFilter
                ? `Showing ${visibleCount} of ${total} ${unit} (filtered)`
                : `Showing ${visibleCount} of ${total} ${unit}`;
        }

        function updateScrollHeight() {
            if (view && typeof view.innerHeight === 'number') {
                scrollContainer.style.maxHeight = `${calculateTableMaxHeight(
                    view.innerHeight,
                )}px`;
            }
        }

        function getFirstColumnCell() {
            if (
                headerCells.length > 0 &&
                (headerCells[0].colSpan || 1) === 1
            ) {
                return headerCells[0];
            }
            for (const entry of rowEntries) {
                if (
                    !entry.row.classList.contains('se-hidden') &&
                    entry.row.cells.length > 0 &&
                    (entry.row.cells[0].colSpan || 1) === 1
                ) {
                    return entry.row.cells[0];
                }
            }
            return null;
        }

        function updateStickyColumnOffset() {
            const firstColCell = getFirstColumnCell();
            if (!firstColCell) {
                return;
            }
            let width = 0;
            if (typeof firstColCell.getBoundingClientRect === 'function') {
                width = firstColCell.getBoundingClientRect().width;
            }
            if (!width && typeof firstColCell.offsetWidth === 'number') {
                width = firstColCell.offsetWidth;
            }
            if (width > 0) {
                table.style.setProperty('--se-col1-width', `${width}px`);
            }
        }

        let currentSortHeaderIndex = -1;
        let currentSortDir = 1;
        let userHasSorted = false;
        let userHasToggledPin = false;

        function syncPinVisual(entry) {
            entry.row.classList.toggle('se-pinned-row', entry.pinned);
            if (entry.pinButton) {
                entry.pinButton.textContent = entry.pinned ? '★' : '☆';
                entry.pinButton.classList.toggle('is-pinned', entry.pinned);
                entry.pinButton.setAttribute(
                    'aria-pressed',
                    entry.pinned ? 'true' : 'false',
                );
                const labelTarget = entry.nameText || 'row';
                entry.pinButton.title = entry.pinned ? 'Unpin row' : 'Pin row';
                entry.pinButton.setAttribute(
                    'aria-label',
                    entry.pinned
                        ? `Unpin ${labelTarget}`
                        : `Pin ${labelTarget}`,
                );
            }
        }

        function persistPinnedRows() {
            const pinnedKeys = Array.from(
                new Set(
                    rowEntries
                        .filter((entry) => entry.pinned && entry.pinKey)
                        .map((entry) => entry.pinKey),
                ),
            );
            return safeStorageSet(storageLocal, {
                [pinsStorageKey]: pinnedKeys,
            });
        }

        function reorderAndRenderRows() {
            const colIdx =
                currentSortHeaderIndex >= 0
                    ? headerColIndices[currentSortHeaderIndex]
                    : -1;
            const colType =
                currentSortHeaderIndex >= 0
                    ? colTypes[currentSortHeaderIndex] || 'score'
                    : 'score';

            rowEntries.sort((a, b) => {
                if (a.pinned !== b.pinned) {
                    return a.pinned ? -1 : 1;
                }
                if (colIdx >= 0) {
                    const textA = a.cellTexts[colIdx] ?? '';
                    const textB = b.cellTexts[colIdx] ?? '';
                    const cmp = compareCellValues(textA, textB, colType);
                    if (cmp !== 0) {
                        return currentSortDir * cmp;
                    }
                }
                return a.originalIndex - b.originalIndex;
            });

            const frag = doc.createDocumentFragment();
            for (const entry of rowEntries) {
                frag.appendChild(entry.row);
            }
            if (hiddenFooterRow) {
                frag.appendChild(hiddenFooterRow);
            }
            tbody.appendChild(frag);

            updateRowStripingAndInfo();
            updateStickyColumnOffset();
        }

        function sortByHeaderIndex(headerIndex, forcedDir, sortOptions) {
            if (headerIndex < 0 || headerIndex >= headerCells.length) {
                return;
            }
            const shouldPersist =
                !sortOptions || sortOptions.persist !== false;
            const dir =
                forcedDir === 1 || forcedDir === -1
                    ? forcedDir
                    : currentSortHeaderIndex === headerIndex
                      ? -currentSortDir
                      : 1;

            currentSortHeaderIndex = headerIndex;
            currentSortDir = dir;

            for (let i = 0; i < headerCells.length; i += 1) {
                const th = headerCells[i];
                th.classList.remove('sorting', 'sorting_asc', 'sorting_desc');
                if (i === headerIndex) {
                    th.classList.add(dir === 1 ? 'sorting_asc' : 'sorting_desc');
                    th.setAttribute(
                        'aria-sort',
                        dir === 1 ? 'ascending' : 'descending',
                    );
                } else {
                    th.classList.add('sorting');
                    th.setAttribute('aria-sort', 'none');
                }
            }

            reorderAndRenderRows();

            if (shouldPersist) {
                safeStorageSet(storageLocal, {
                    [sortStorageKey]: { col: headerIndex, dir },
                });
            }
        }

        function applyFilter(query) {
            for (const entry of rowEntries) {
                const matches = matchesSearchQuery(entry.searchText, query);
                entry.row.classList.toggle('se-hidden', !matches);
            }
            updateRowStripingAndInfo();
            updateStickyColumnOffset();
        }

        function togglePinForEntry(entry) {
            userHasToggledPin = true;
            entry.pinned = !entry.pinned;
            syncPinVisual(entry);
            reorderAndRenderRows();
            persistPinnedRows();
        }

        // Attach compact pin toggle button (★ / ☆) to each data row's Name cell
        for (const entry of rowEntries) {
            const targetCell =
                entry.row.cells[nameColIndex] || entry.row.cells[0];
            if (!targetCell) {
                continue;
            }
            const pinBtn = doc.createElement('button');
            pinBtn.type = 'button';
            pinBtn.className = 'se-pin-btn';
            entry.pinButton = pinBtn;
            syncPinVisual(entry);

            pinBtn.addEventListener('click', (event) => {
                if (event && typeof event.stopPropagation === 'function') {
                    event.stopPropagation();
                }
                togglePinForEntry(entry);
            });

            targetCell.insertBefore(pinBtn, targetCell.firstChild || null);
        }

        // Wire "Jump to me" button
        let flashTimeoutId = null;
        if (jumpMeButton && myRowEntry) {
            jumpMeButton.addEventListener('click', () => {
                if (
                    searchInput.value.trim() !== '' ||
                    myRowEntry.row.classList.contains('se-hidden')
                ) {
                    searchInput.value = '';
                    applyFilter('');
                }
                if (typeof myRowEntry.row.scrollIntoView === 'function') {
                    myRowEntry.row.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                        inline: 'nearest',
                    });
                }
                myRowEntry.row.classList.remove('se-jump-flash');
                // Force reflow so repeated clicks re-trigger the flash animation
                void myRowEntry.row.offsetWidth;
                myRowEntry.row.classList.add('se-jump-flash');
                if (flashTimeoutId !== null) {
                    clearTimeout(flashTimeoutId);
                }
                flashTimeoutId = setTimeout(() => {
                    myRowEntry.row.classList.remove('se-jump-flash');
                    flashTimeoutId = null;
                }, 1600);
            });
        }

        // Build CSV from header + currently visible (filtered & sorted) rows
        function getVisibleCsvData() {
            const headers = headerCells.map((th) => th.textContent.trim());
            const visibleRows = rowEntries
                .filter((entry) => !entry.row.classList.contains('se-hidden'))
                .map((entry) => entry.cellTexts);
            return serializeToCsv(headers, visibleRows);
        }

        exportCsvButton.addEventListener('click', () => {
            const csv = getVisibleCsvData();
            const filename = buildCsvFilename(pathname);
            const BlobCtor = (view && view.Blob) || root.Blob;
            const UrlObj = (view && view.URL) || root.URL;
            if (!BlobCtor || !UrlObj || typeof UrlObj.createObjectURL !== 'function') {
                return;
            }
            const blob = new BlobCtor(['\uFEFF' + csv], {
                type: 'text/csv;charset=utf-8;',
            });
            const url = UrlObj.createObjectURL(blob);
            const link = doc.createElement('a');
            link.href = url;
            link.download = filename;
            link.style.display = 'none';
            if (doc.body && typeof doc.body.appendChild === 'function') {
                doc.body.appendChild(link);
            }
            if (typeof link.click === 'function') {
                link.click();
            }
            if (typeof link.remove === 'function') {
                link.remove();
            }
            setTimeout(() => {
                if (typeof UrlObj.revokeObjectURL === 'function') {
                    UrlObj.revokeObjectURL(url);
                }
            }, 1000);
        });

        // Wire clickable & keyboard-accessible sort headers
        for (let i = 0; i < headerCells.length; i += 1) {
            const th = headerCells[i];
            th.classList.add('sorting');
            th.setAttribute('aria-sort', 'none');
            th.tabIndex = 0;

            th.addEventListener('click', (event) => {
                if (
                    event.target &&
                    typeof event.target.closest === 'function' &&
                    event.target.closest('a')
                ) {
                    return;
                }
                userHasSorted = true;
                sortByHeaderIndex(i);
            });

            th.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    userHasSorted = true;
                    sortByHeaderIndex(i);
                }
            });
        }

        // Live diacritic-insensitive search
        searchInput.addEventListener('input', () => {
            applyFilter(searchInput.value);
        });

        // Initial render state
        updateRowStripingAndInfo();
        updateScrollHeight();
        updateStickyColumnOffset();

        // Restore persisted pinned rows & sort state from browser.storage.local
        const restorePromise = safeStorageGet(storageLocal, [
            pinsStorageKey,
            sortStorageKey,
        ]).then((stored) => {
            let needsReorder = false;

            const savedPins = stored[pinsStorageKey];
            if (Array.isArray(savedPins) && savedPins.length > 0) {
                const pinSet = new Set(
                    savedPins
                        .filter((k) => typeof k === 'string')
                        .map((k) => k.trim())
                        .filter(Boolean),
                );
                for (const entry of rowEntries) {
                    if (!userHasToggledPin && pinSet.has(entry.pinKey)) {
                        entry.pinned = true;
                        syncPinVisual(entry);
                        needsReorder = true;
                    }
                }
            }

            const savedSort = stored[sortStorageKey];
            if (
                !userHasSorted &&
                savedSort &&
                Number.isInteger(savedSort.col) &&
                savedSort.col >= 0 &&
                savedSort.col < headerCells.length &&
                (savedSort.dir === 1 || savedSort.dir === -1)
            ) {
                sortByHeaderIndex(savedSort.col, savedSort.dir, {
                    persist: false,
                });
                needsReorder = false;
            }

            if (needsReorder) {
                reorderAndRenderRows();
            }
        });

        if (view && typeof view.requestAnimationFrame === 'function') {
            view.requestAnimationFrame(updateStickyColumnOffset);
        }
        if (view && typeof view.addEventListener === 'function') {
            view.addEventListener('resize', () => {
                updateScrollHeight();
                updateStickyColumnOffset();
            });
        }
        if (
            typeof ResizeObserver === 'function' &&
            headerCells.length > 0 &&
            (headerCells[0].colSpan || 1) === 1
        ) {
            const observer = new ResizeObserver(() => {
                updateStickyColumnOffset();
            });
            observer.observe(headerCells[0]);
        }

        return {
            table,
            wrapper,
            toolbar,
            infoEl,
            searchInput,
            scrollContainer,
            jumpMeButton,
            exportCsvButton,
            myRowEntry,
            sortByHeaderIndex,
            applyFilter,
            getVisibleCsvData,
            updateStickyColumnOffset,
            updateScrollHeight,
            restorePromise,
        };
    }

    async function init() {
        if (typeof document === 'undefined') {
            return;
        }
        const enabled = await isRankingEnhancerEnabled();
        if (!enabled) {
            return;
        }
        const table = document.querySelector('div.ranking table');
        if (table) {
            enhanceRankingTable(
                table,
                typeof window !== 'undefined' ? window : undefined,
            );
        }
    }

    init();

    const rankingApi = {
        NUMBER_REGEX,
        TABLE_FOOTER_LABELS,
        PAGE_CONTENT_HEIGHT,
        MIN_TABLE_HEIGHT,
        findPointNumber,
        getScoreOrderValue,
        normalizeSearchText,
        matchesSearchQuery,
        detectColumnType,
        compareCellValues,
        calculateTableMaxHeight,
        escapeCsvField,
        serializeToCsv,
        buildCsvFilename,
        detectLoggedInUsername,
        findMatchingUserRowIndex,
        isRankingEnhancerEnabled,
        enhanceRankingTable,
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = rankingApi;
    } else {
        root.SatoriRanking = rankingApi;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
