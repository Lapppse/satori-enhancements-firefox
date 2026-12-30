(function () {
    'use strict';

    const config =
        globalThis.SatoriConfig ||
        (typeof require === 'function' ? require('./config.js') : null);
    const common =
        globalThis.SatoriCommon ||
        (typeof require === 'function' ? require('./common.js') : null);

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
    const STATUS_KIND_TO_PRIORITY = {
        que: STATUS_QUE,
        ok: STATUS_OK,
        int: STATUS_INT,
        err: STATUS_ERR,
        none: STATUS_NONE,
    };
    const ALL_STATUS_CLASSES = Object.values(STATUS_MAP).map(
        (suffix) => `satori-enhancements-status-${suffix}`,
    );

    const normalizeSearchText = common.normalizeSearchText;

    /**
     * Classify a Satori submission status string into numeric priority.
     * Lower number wins when combining multiple submissions for one problem.
     * @param {string} statusText
     * @returns {number}
     */
    function classifyStatus(statusText) {
        const kind = common.classifyStatus(statusText);
        return STATUS_KIND_TO_PRIORITY[kind] ?? STATUS_ERR;
    }

    /**
     * Parse results table rows from a Document into a prototype-free map of
     * problem code -> best status priority.
     * @param {Document} doc
     * @returns {Record<string, number>}
     */
    function parseResultsStatusesFromDocument(doc) {
        const statuses = Object.create(null);
        if (!doc || typeof doc.querySelectorAll !== 'function') {
            return statuses;
        }
        const trs = doc.querySelectorAll('table.results tbody tr');

        for (const tr of trs) {
            const cells = tr.querySelectorAll('td');
            if (cells.length < 2) {
                continue;
            }
            const problemName = cells[1].textContent.trim();
            if (problemName === '') {
                continue;
            }

            const statusCell = tr.querySelector('td.status');
            const status = statusCell ? statusCell.textContent.trim() : '';
            const statusInt = classifyStatus(status);
            const existing = Object.hasOwn(statuses, problemName)
                ? statuses[problemName]
                : STATUS_NONE;

            statuses[problemName] = Math.min(existing, statusInt);
        }

        return statuses;
    }

    /**
     * Given a category's problem codes, current statuses, and currently hidden
     * codes, determine whether clicking "Hide solved" should hide or show solved
     * problems and return the target codes to toggle.
     * @param {string[]} codes
     * @param {Record<string, number>} statuses
     * @param {Set<string>} hiddenCodes
     * @returns {{ action: 'hide'|'show'|'none', targets: string[], solvedCount: number }}
     */
    function computeSolvedToggleTargets(codes, statuses, hiddenCodes) {
        const solvedCodes = [];
        for (const code of codes) {
            if (
                statuses &&
                Object.hasOwn(statuses, code) &&
                statuses[code] === STATUS_OK
            ) {
                solvedCodes.push(code);
            }
        }
        if (solvedCodes.length === 0) {
            return { action: 'none', targets: [], solvedCount: 0 };
        }
        const visibleSolved = solvedCodes.filter((c) => !hiddenCodes.has(c));
        if (visibleSolved.length > 0) {
            return {
                action: 'hide',
                targets: visibleSolved,
                solvedCount: solvedCodes.length,
            };
        }
        return {
            action: 'show',
            targets: solvedCodes,
            solvedCount: solvedCodes.length,
        };
    }

    /**
     * Update a problem row's collapsed CSS class when toggling hidden state.
     * Hides the row when `hide && problemsHidden`; always clears the collapsed
     * class when `hide` is false so "Show solved" restores visibility.
     * @param {{ classList: { toggle: (cls: string, force: boolean) => void } }} tr
     * @param {boolean} hide
     * @param {boolean} problemsHidden
     */
    function applyRowHiddenVisibility(tr, hide, problemsHidden) {
        if (!tr || !tr.classList) {
            return;
        }
        if (hide && problemsHidden) {
            tr.classList.toggle('satori-enhancements-collapsed', true);
        } else if (!hide) {
            tr.classList.toggle('satori-enhancements-collapsed', false);
        }
    }

    /**
     * Compute the true column count of a table section by summing `colSpan`
     * across header and data rows (ignoring our own banner row).
     * @param {Element|null|undefined} tbody
     * @returns {number}
     */
    function computeTableColumnCount(tbody) {
        if (!tbody || typeof tbody.querySelectorAll !== 'function') {
            return 1;
        }
        let maxCols = 0;
        const rows = Array.from(tbody.querySelectorAll(':scope > tr'));
        for (const row of rows) {
            if (
                row.classList &&
                row.classList.contains('se-hidden-problems-row')
            ) {
                continue;
            }
            const cells = row.children ? Array.from(row.children) : [];
            let sum = 0;
            for (const cell of cells) {
                const span = Number(cell.colSpan);
                sum += Number.isInteger(span) && span > 0 ? span : 1;
            }
            if (sum > maxCols) {
                maxCols = sum;
            }
        }
        return maxCols > 0 ? maxCols : 1;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            STATUS_ERR,
            STATUS_INT,
            STATUS_OK,
            STATUS_QUE,
            STATUS_NONE,
            normalizeSearchText,
            classifyStatus,
            parseResultsStatusesFromDocument,
            computeSolvedToggleTargets,
            applyRowHiddenVisibility,
            computeTableColumnCount,
        };
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return;
    }

    if (!config || !common) {
        return;
    }

    const {
        isIncognitoContext,
        getSatoriBaseUrl,
        getContestID,
        parseProblemListFromDocument,
        parseHtmlDocument,
    } = common;

    const contestID = getContestID(document.location.href);
    if (!contestID) {
        return;
    }

    const satoriBaseUrl = getSatoriBaseUrl();
    const resultsURL = `${satoriBaseUrl}contest/${contestID}/results`;

    /** @type {Array<() => void>} */
    const groupStripeUpdaters = [];

    /**
     * Track metadata for each problem row and each group for filtering & progress.
     * @type {Array<{ tr: HTMLTableRowElement, code: string, searchKey: string, groupIndex: number }>}
     */
    const problemEntries = [];

    /**
     * @type {Array<{ table: HTMLTableElement, badgeEl: HTMLSpanElement | null, hideSolvedBtn: HTMLButtonElement | null, total: number, controller: { getCodes: () => string[], getHiddenCodes: () => Set<string>, setCodeHidden: (code: string, hide: boolean) => void } | null }>}
     */
    const groupMeta = [];

    /** @type {Record<string, number>} */
    let currentStatuses = Object.create(null);
    let activeStatusFilter = 'all';
    let currentSearchQuery = '';
    /** @type {HTMLSpanElement | null} */
    let overallProgressEl = null;
    /** @type {HTMLButtonElement | null} */
    let hideAllSolvedBtn = null;

    function updateHideSolvedButtons() {
        let anySolvedAcrossAll = false;
        let anyVisibleSolvedAcrossAll = false;

        for (const meta of groupMeta) {
            if (!meta.controller) {
                if (meta.hideSolvedBtn) {
                    meta.hideSolvedBtn.disabled = true;
                }
                continue;
            }
            const plan = computeSolvedToggleTargets(
                meta.controller.getCodes(),
                currentStatuses,
                meta.controller.getHiddenCodes(),
            );
            if (plan.solvedCount > 0) {
                anySolvedAcrossAll = true;
            }
            if (plan.action === 'hide') {
                anyVisibleSolvedAcrossAll = true;
            }
            if (meta.hideSolvedBtn) {
                meta.hideSolvedBtn.disabled = plan.action === 'none';
                meta.hideSolvedBtn.textContent =
                    plan.action === 'show' ? 'Show solved' : 'Hide solved';
            }
        }

        if (hideAllSolvedBtn) {
            hideAllSolvedBtn.disabled = !anySolvedAcrossAll;
            hideAllSolvedBtn.textContent =
                anySolvedAcrossAll && !anyVisibleSolvedAcrossAll
                    ? 'Show all solved'
                    : 'Hide all solved';
        }
    }

    function updateAllGroupStripes() {
        for (const updater of groupStripeUpdaters) {
            updater();
        }
    }

    /**
     * Check whether a problem matches the active status filter.
     * @param {string} code
     * @returns {boolean}
     */
    function matchesStatusFilter(code) {
        const status = Object.prototype.hasOwnProperty.call(
            currentStatuses,
            code,
        )
            ? currentStatuses[code]
            : STATUS_NONE;

        switch (activeStatusFilter) {
            case 'solved':
                return status === STATUS_OK;
            case 'unsolved':
                return status !== STATUS_OK;
            case 'attempted':
                return (
                    status === STATUS_ERR ||
                    status === STATUS_INT ||
                    status === STATUS_QUE
                );
            case 'all':
            default:
                return true;
        }
    }

    /**
     * Apply current status filter and search query to all problem rows,
     * preserving independent user-hidden row state and updating row striping.
     */
    function applyFilters() {
        const normalizedQuery = normalizeSearchText(currentSearchQuery).trim();
        const tokens = normalizedQuery ? normalizedQuery.split(/\s+/) : [];

        for (const entry of problemEntries) {
            const statusMatch = matchesStatusFilter(entry.code);
            let searchMatch = true;
            if (tokens.length > 0) {
                for (const token of tokens) {
                    if (!entry.searchKey.includes(token)) {
                        searchMatch = false;
                        break;
                    }
                }
            }
            const visible = statusMatch && searchMatch;
            entry.tr.classList.toggle('se-problem-filtered-out', !visible);
        }

        updateAllGroupStripes();
    }

    /**
     * Update overall solved counter and per-group solved badges.
     */
    function updateProgressCounters() {
        let totalSolved = 0;
        const groupSolved = new Array(groupMeta.length).fill(0);

        for (const entry of problemEntries) {
            if (
                Object.prototype.hasOwnProperty.call(
                    currentStatuses,
                    entry.code,
                ) &&
                currentStatuses[entry.code] === STATUS_OK
            ) {
                totalSolved++;
                if (
                    entry.groupIndex >= 0 &&
                    entry.groupIndex < groupSolved.length
                ) {
                    groupSolved[entry.groupIndex]++;
                }
            }
        }

        if (overallProgressEl) {
            overallProgressEl.textContent = `${totalSolved} / ${problemEntries.length} solved`;
        }

        for (let i = 0; i < groupMeta.length; i++) {
            const meta = groupMeta[i];
            if (meta.badgeEl) {
                meta.badgeEl.textContent = `${groupSolved[i]} / ${meta.total} solved`;
            }
        }
    }

    /**
     * Locate the group heading (<h4>) associated with a problem table, if any.
     * @param {HTMLTableElement} table
     * @returns {HTMLElement | null}
     */
    function findGroupHeading(table) {
        const prev = table.previousElementSibling;
        if (prev && prev.tagName === 'H4') {
            return prev;
        }
        const wrapper = table.parentElement;
        if (wrapper && wrapper.tagName === 'DIV') {
            const wrapperPrev = wrapper.previousElementSibling;
            if (wrapperPrev && wrapperPrev.tagName === 'H4') {
                return wrapperPrev;
            }
        }
        return null;
    }

    /**
     * Build and insert the quick filter bar and progress summary above tables.
     * @param {NodeListOf<HTMLTableElement>} tables
     */
    function buildFilterBar(tables) {
        if (tables.length === 0) {
            return;
        }

        const filterBar = document.createElement('div');
        filterBar.id = 'se-problems-filter-bar';
        filterBar.className = 'se-problems-filter-bar';

        const btnGroup = document.createElement('div');
        btnGroup.className = 'se-filter-buttons';
        btnGroup.setAttribute('role', 'group');
        btnGroup.setAttribute('aria-label', 'Filter problems by status');

        const filterDefs = [
            { id: 'all', label: 'All' },
            { id: 'unsolved', label: 'Unsolved' },
            { id: 'solved', label: 'Solved' },
            { id: 'attempted', label: 'Attempted' },
        ];

        /** @type {HTMLButtonElement[]} */
        const filterButtons = [];

        for (const def of filterDefs) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'se-filter-btn';
            btn.dataset.filter = def.id;
            btn.textContent = def.label;
            const isActive = def.id === activeStatusFilter;
            btn.classList.toggle('se-filter-active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));

            btn.addEventListener('click', () => {
                activeStatusFilter = def.id;
                for (const other of filterButtons) {
                    const active = other.dataset.filter === activeStatusFilter;
                    other.classList.toggle('se-filter-active', active);
                    other.setAttribute('aria-pressed', String(active));
                }
                applyFilters();
            });

            filterButtons.push(btn);
            btnGroup.appendChild(btn);
        }

        const searchInput = document.createElement('input');
        searchInput.type = 'search';
        searchInput.id = 'se-problems-search';
        searchInput.className = 'se-problems-search';
        searchInput.placeholder = 'Filter by code or title...';
        searchInput.setAttribute('aria-label', 'Filter problems by code or title');
        searchInput.addEventListener('input', () => {
            currentSearchQuery = searchInput.value;
            applyFilters();
        });
        searchInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
            }
        });

        overallProgressEl = document.createElement('span');
        overallProgressEl.id = 'se-problems-progress';
        overallProgressEl.className = 'se-problems-progress';

        hideAllSolvedBtn = document.createElement('button');
        hideAllSolvedBtn.type = 'button';
        hideAllSolvedBtn.id = 'se-hide-all-solved-btn';
        hideAllSolvedBtn.className = 'se-filter-btn se-hide-solved-btn';
        hideAllSolvedBtn.textContent = 'Hide all solved';
        hideAllSolvedBtn.disabled = true;
        hideAllSolvedBtn.addEventListener('click', () => {
            const plans = groupMeta
                .filter((m) => m.controller)
                .map((m) => ({
                    meta: m,
                    plan: computeSolvedToggleTargets(
                        m.controller.getCodes(),
                        currentStatuses,
                        m.controller.getHiddenCodes(),
                    ),
                }));
            const shouldHide = plans.some((p) => p.plan.action === 'hide');
            for (const { meta, plan } of plans) {
                if (shouldHide && plan.action === 'hide') {
                    for (const code of plan.targets) {
                        meta.controller.setCodeHidden(code, true);
                    }
                } else if (!shouldHide && plan.action === 'show') {
                    for (const code of plan.targets) {
                        meta.controller.setCodeHidden(code, false);
                    }
                }
            }
            updateAllGroupStripes();
            updateHideSolvedButtons();
        });

        filterBar.append(
            btnGroup,
            searchInput,
            hideAllSolvedBtn,
            overallProgressEl,
        );

        const contentForm = document.querySelector('div#content > form');
        if (contentForm) {
            contentForm.before(filterBar);
        } else {
            const firstHeading = findGroupHeading(tables[0]);
            if (firstHeading) {
                firstHeading.before(filterBar);
            } else {
                tables[0].before(filterBar);
            }
        }
    }

    /**
     * Set up "Hide problem" feature for a given problem group table.
     * @param {HTMLTableElement} problemTable
     * @param {number} groupIndex
     */
    function processProblemGroup(problemTable, groupIndex) {
        const tbody =
            problemTable.tBodies[0] || problemTable.querySelector('tbody');
        if (!tbody) {
            return;
        }

        /** @type {HiddenProblemsController | undefined} */
        let hiddenProblemsController;
        /** @type {HTMLTableRowElement[]} */
        const hiddenProblemTrs = [];
        /** @type {Map<string, HTMLTableRowElement>} */
        const codeToRow = new Map();

        function setTrVisibility(tr, visible) {
            tr.classList.toggle('satori-enhancements-collapsed', !visible);
        }

        /**
         * Top table banner row showing hidden count badge + Show hidden / Re-hide button.
         */
        class HiddenProblemsController {
            /**
             * @param {() => void} toggleHiddenCallback
             * @param {() => number} getColSpan
             */
            constructor(toggleHiddenCallback, getColSpan) {
                this.toggleProblemsHiddenCallback = toggleHiddenCallback;
                this._getColSpan = getColSpan;
                this._count = 0;
                // true if hidden problems are currently collapsed
                this._problemsHidden = true;

                this.badgeEl = document.createElement('span');
                this.badgeEl.className = 'se-hidden-count-badge';

                this.textSpan = document.createElement('span');
                this.textSpan.className = 'se-hidden-banner-text';

                const infoWrap = document.createElement('div');
                infoWrap.className = 'se-hidden-banner-info';
                infoWrap.append(this.badgeEl, this.textSpan);

                this.toggleBtn = document.createElement('button');
                this.toggleBtn.type = 'button';
                this.toggleBtn.className =
                    'se-filter-btn se-hidden-toggle-btn';
                this.toggleBtn.addEventListener('click', (event) => {
                    event.preventDefault();
                    this._toggleProblemsHidden();
                });

                const banner = document.createElement('div');
                banner.className = 'se-hidden-banner';
                banner.append(infoWrap, this.toggleBtn);

                this.td = document.createElement('td');
                this.td.colSpan = this._getColSpan();
                this.td.className = 'satoriEnhancementsProblemHide';
                this.td.appendChild(banner);

                this.tr = document.createElement('tr');
                this.tr.className = 'se-hidden-problems-row';
                this.tr.appendChild(this.td);

                this.updateHiddenProblemsNum(0);
                this._updateTexts();
            }

            /**
             * @returns {boolean}
             */
            get problemsHidden() {
                return this._problemsHidden;
            }

            /**
             * @returns {HTMLTableRowElement}
             */
            get element() {
                return this.tr;
            }

            refreshColSpan() {
                this.td.colSpan = this._getColSpan();
            }

            /**
             * Update displayed number of hidden problems and toggle row visibility.
             * @param {number} problemsNum
             */
            updateHiddenProblemsNum(problemsNum) {
                this._count = Number.isFinite(problemsNum) ? problemsNum : 0;
                this.refreshColSpan();
                this._updateTexts();
                setTrVisibility(this.tr, this._count !== 0);
            }

            _updateTexts() {
                const count = this._count;
                this.badgeEl.textContent = this._problemsHidden
                    ? `${count} hidden`
                    : `${count} shown`;
                this.textSpan.textContent = this._problemsHidden
                    ? count === 1
                        ? 'Hidden problem'
                        : 'Hidden problems'
                    : 'Hidden problems temporarily visible';
                this.toggleBtn.textContent = this._problemsHidden
                    ? 'Show hidden'
                    : 'Re-hide';
                this.toggleBtn.setAttribute(
                    'aria-expanded',
                    this._problemsHidden ? 'false' : 'true',
                );
            }

            _toggleProblemsHidden() {
                this._problemsHidden = !this._problemsHidden;
                this._updateTexts();
                this.toggleProblemsHiddenCallback();
            }
        }

        /**
         * Toggle whether a problem row is hidden and persist via background.
         * @param {HTMLTableRowElement} tr
         * @param {boolean} [initial=false]
         */
        function toggleProblemHidden(tr, initial = false) {
            const idx = hiddenProblemTrs.indexOf(tr);
            let hide = idx === -1;
            if (initial) {
                hide = !hide;
            } else if (hide) {
                hiddenProblemTrs.push(tr);
            } else {
                hiddenProblemTrs.splice(idx, 1);
            }

            applyRowHiddenVisibility(
                tr,
                hide,
                hiddenProblemsController.problemsHidden,
            );

            const hideBtn = tr.querySelector(
                'td > a.satori_enhancements_hide_btn',
            );
            if (hideBtn) {
                hideBtn.textContent = hide ? 'Show' : 'Hide';
            }

            hiddenProblemsController.updateHiddenProblemsNum(
                hiddenProblemTrs.length,
            );

            if (!initial) {
                const firstTd = tr.querySelector('td');
                if (firstTd) {
                    browser.runtime
                        .sendMessage({
                            action: 'modifyContestItemList',
                            listName: 'hiddenProblems',
                            value: firstTd.textContent.trim(),
                            add: hide,
                        })
                        .catch(console.error);
                }
                updateHideSolvedButtons();
            }
        }

        /**
         * Add alternating odd/even classes to visible (non-collapsed, non-filtered) rows.
         */
        function updateEvenTrs() {
            const visibleRows = Array.from(
                tbody.querySelectorAll(
                    ':scope > tr:not(.satori-enhancements-collapsed):not(.se-problem-filtered-out)',
                ),
            ).slice(1);
            visibleRows.forEach((row, index) => {
                row.classList.toggle('satoriEnhancementsOdd', index % 2 === 1);
                row.classList.toggle('satoriEnhancementsEven', index % 2 === 0);
            });
        }

        groupStripeUpdaters.push(updateEvenTrs);

        /**
         * Temporarily reveal or re-hide rows marked as hidden.
         */
        function toggleProblemsHidden() {
            for (const tr of hiddenProblemTrs) {
                setTrVisibility(tr, !hiddenProblemsController.problemsHidden);
            }
            updateEvenTrs();
        }

        const headerRow = tbody.querySelector(':scope > tr');
        const headerThs = headerRow
            ? headerRow.querySelectorAll(':scope > th')
            : [];
        if (headerThs.length > 0) {
            headerThs[headerThs.length - 1].before(
                document.createElement('th'),
            );
        }

        browser.runtime
            .sendMessage({
                action: 'getContestItemList',
                listName: 'hiddenProblems',
            })
            .then((response) => {
                const hiddenList = Array.isArray(response) ? response : [];

                hiddenProblemsController = new HiddenProblemsController(
                    toggleProblemsHidden,
                    () => computeTableColumnCount(tbody),
                );

                // Add "Hide"/"Show" button to each problem row
                const firstCells = tbody.querySelectorAll(
                    ':scope > tr > td:first-child',
                );
                for (const firstTd of firstCells) {
                    const tr = firstTd.parentElement;
                    if (!tr) {
                        continue;
                    }
                    const rawCode = firstTd.textContent;
                    const code = rawCode.trim();
                    if (code) {
                        codeToRow.set(code, tr);
                    }
                    if (
                        hiddenList.includes(code) ||
                        hiddenList.includes(rawCode)
                    ) {
                        hiddenProblemTrs.push(tr);
                    }

                    const btn = document.createElement('a');
                    btn.className =
                        'button button_small satori_enhancements_hide_btn';
                    btn.addEventListener('click', (event) => {
                        event.preventDefault();
                        toggleProblemHidden(tr);
                        updateEvenTrs();
                    });

                    const td = document.createElement('td');
                    td.className = 'centered small';
                    td.appendChild(btn);

                    const rowCells = tr.querySelectorAll(':scope > td');
                    const lastTd =
                        rowCells.length > 0
                            ? rowCells[rowCells.length - 1]
                            : null;
                    if (lastTd) {
                        lastTd.before(td);
                    } else {
                        tr.appendChild(td);
                    }

                    toggleProblemHidden(tr, true);
                }

                if (headerRow) {
                    headerRow.after(hiddenProblemsController.element);
                } else {
                    tbody.prepend(hiddenProblemsController.element);
                }
                hiddenProblemsController.refreshColSpan();

                if (groupMeta[groupIndex]) {
                    groupMeta[groupIndex].controller = {
                        getCodes: () => Array.from(codeToRow.keys()),
                        getHiddenCodes: () => {
                            const set = new Set();
                            for (const [code, row] of codeToRow.entries()) {
                                if (hiddenProblemTrs.includes(row)) {
                                    set.add(code);
                                }
                            }
                            return set;
                        },
                        setCodeHidden(code, shouldHide) {
                            const row = codeToRow.get(code);
                            if (!row) {
                                return;
                            }
                            const isHidden = hiddenProblemTrs.includes(row);
                            if (Boolean(shouldHide) !== isHidden) {
                                toggleProblemHidden(row, false);
                            }
                        },
                    };
                }

                updateEvenTrs();
                updateHideSolvedButtons();
            })
            .catch(console.error);
    }

    /**
     * Restore "hidden" state of problem groups from extension storage.
     */
    async function hideProblemGroups() {
        try {
            const response = await browser.runtime.sendMessage({
                action: 'getContestItemList',
                listName: 'hiddenGroups',
            });
            if (!Array.isArray(response)) {
                return;
            }
            for (const id of response) {
                if (typeof id !== 'string' || id === '') {
                    continue;
                }
                const el = document.getElementById(id);
                if (el) {
                    el.classList.remove('unhidden');
                    el.classList.add('hidden');
                }
            }
        } catch (error) {
            console.error('Failed to restore hidden problem groups:', error);
        }
    }

    /**
     * Persist problem group visibility toggle.
     * @param {string} id
     */
    function toggleProblemGroup(id) {
        if (!id) {
            return;
        }
        const el = document.getElementById(id);
        if (!el) {
            return;
        }
        // Click runs before href="javascript:unhide(...)", so if our div has
        // class 'unhidden', it is being hidden now.
        const hidden = el.classList.contains('unhidden');
        browser.runtime
            .sendMessage({
                action: 'modifyContestItemList',
                listName: 'hiddenGroups',
                value: id,
                add: hidden,
            })
            .catch(console.error);
    }

    /**
     * Attach click listeners to problem group "Hide" links.
     */
    function connectGroupHideLinks() {
        const links = document.querySelectorAll(
            'div#content > form > h4 > a[href^="javascript:unhide"]',
        );
        for (const link of links) {
            link.addEventListener('click', () => {
                const href = link.getAttribute('href') || '';
                const firstQuote = href.indexOf("'");
                const lastQuote = href.lastIndexOf("'");
                if (firstQuote !== -1 && lastQuote > firstQuote) {
                    toggleProblemGroup(
                        href.substring(firstQuote + 1, lastQuote),
                    );
                }
            });
        }
    }

    // Save problem list BEFORE mutating table columns
    browser.runtime
        .sendMessage({
            action: 'saveContestProblemList',
            contestID,
            problems: parseProblemListFromDocument(document),
        })
        .catch(console.error);

    hideProblemGroups();
    connectGroupHideLinks();

    const tables = document.querySelectorAll('table.results');

    // Index problem rows & attach per-group solved badges before adding columns
    tables.forEach((table, groupIndex) => {
        const tbody = table.tBodies[0] || table.querySelector('tbody');
        let groupCount = 0;
        if (tbody) {
            const firstCells = tbody.querySelectorAll(
                ':scope > tr > td:first-child',
            );
            for (const firstCell of firstCells) {
                const tr = firstCell.parentElement;
                if (!tr) {
                    continue;
                }
                const cells = tr.querySelectorAll(':scope > td');
                const code = cells[0] ? cells[0].textContent.trim() : '';
                const title = cells[1] ? cells[1].textContent.trim() : '';
                if (!code) {
                    continue;
                }
                problemEntries.push({
                    tr,
                    code,
                    searchKey: normalizeSearchText(`${code} ${title}`),
                    groupIndex,
                });
                groupCount++;
            }
        }

        let badgeEl = null;
        let hideSolvedBtn = null;
        const heading = findGroupHeading(table);
        hideSolvedBtn = document.createElement('button');
        hideSolvedBtn.type = 'button';
        hideSolvedBtn.className = 'se-filter-btn se-hide-solved-btn se-group-hide-solved-btn';
        hideSolvedBtn.textContent = 'Hide solved';
        hideSolvedBtn.disabled = true;
        hideSolvedBtn.addEventListener('click', (event) => {
            event.preventDefault();
            const meta = groupMeta[groupIndex];
            if (!meta || !meta.controller) {
                return;
            }
            const plan = computeSolvedToggleTargets(
                meta.controller.getCodes(),
                currentStatuses,
                meta.controller.getHiddenCodes(),
            );
            if (plan.action === 'none') {
                return;
            }
            const shouldHide = plan.action === 'hide';
            for (const code of plan.targets) {
                meta.controller.setCodeHidden(code, shouldHide);
            }
            updateAllGroupStripes();
            updateHideSolvedButtons();
        });

        if (heading) {
            badgeEl = document.createElement('span');
            badgeEl.className = 'se-group-progress-badge';
            badgeEl.textContent = `0 / ${groupCount} solved`;
            heading.appendChild(badgeEl);
            heading.appendChild(hideSolvedBtn);
        } else {
            const bar = document.createElement('div');
            bar.className = 'se-group-inline-actions';
            bar.appendChild(hideSolvedBtn);
            table.before(bar);
        }

        groupMeta.push({
            table,
            badgeEl,
            hideSolvedBtn,
            total: groupCount,
            controller: null,
        });
    });

    buildFilterBar(tables);
    updateProgressCounters();

    tables.forEach((table, groupIndex) => {
        processProblemGroup(table, groupIndex);
    });

    // "Results" button column
    const submitUrlRegex = /submit\?select=(\d+)/;
    const pdfUrlRegex = /view\/ProblemMapping\/(\d+)\//;

    for (const table of tables) {
        const tbody = table.tBodies[0] || table.querySelector('tbody');
        if (!tbody) {
            continue;
        }

        const firstCells = tbody.querySelectorAll(
            ':scope > tr > td:first-child',
        );
        for (const firstCell of firstCells) {
            const tr = firstCell.parentElement;
            if (!tr) {
                continue;
            }
            const cells = tr.querySelectorAll(':scope > td');
            if (cells.length === 0) {
                continue;
            }
            const lastTd = cells[cells.length - 1];
            const submitUrl = lastTd.querySelector('a')?.getAttribute('href');
            const pdfUrl = cells[2]?.querySelector('a')?.getAttribute('href');

            const newTd = document.createElement('td');
            newTd.className = 'centered small';

            let problemId = null;
            if (submitUrl) {
                const match = submitUrlRegex.exec(submitUrl);
                if (match) {
                    problemId = match[1];
                }
            }
            if (problemId === null && pdfUrl) {
                const match = pdfUrlRegex.exec(pdfUrl);
                if (match) {
                    problemId = match[1];
                }
            }

            if (problemId !== null) {
                const btn = document.createElement('a');
                btn.setAttribute(
                    'href',
                    `${resultsURL}?results_filter_problem=${problemId}`,
                );
                btn.className = 'button button_small';
                btn.textContent = 'Results';
                newTd.appendChild(btn);
            }

            lastTd.before(newTd);
        }

        const headerRow = tbody.querySelector(':scope > tr:first-child');
        const headerThs = headerRow
            ? headerRow.querySelectorAll(':scope > th')
            : [];
        if (headerThs.length > 0) {
            headerThs[headerThs.length - 1].before(
                document.createElement('th'),
            );
        }
    }

    const statusesStorageKey = `statuses-${contestID}`;

    /**
     * Parse results page HTML into a map of problem code -> best status priority.
     * @param {string} html
     * @returns {Record<string, number>}
     */
    function parseResultsStatuses(html) {
        return parseResultsStatusesFromDocument(parseHtmlDocument(html));
    }

    /**
     * Apply status highlight CSS classes to matching problem code cells and
     * refresh filter visibility and solved counters.
     * @param {Record<string, number>|undefined} statuses
     */
    function annotateProblems(statuses) {
        if (!statuses || typeof statuses !== 'object') {
            return;
        }
        currentStatuses = Object.assign(Object.create(null), statuses);

        const tableTds = document.querySelectorAll(
            'table.results tbody tr td:first-child',
        );
        for (const td of tableTds) {
            if (td.classList.contains('satoriEnhancementsProblemHide')) {
                continue;
            }
            const problemName = td.textContent.trim();
            if (!Object.hasOwn(currentStatuses, problemName)) {
                continue;
            }
            const statusVal = currentStatuses[problemName];
            const cssClassSuffix = Object.hasOwn(STATUS_MAP, statusVal)
                ? STATUS_MAP[statusVal]
                : undefined;
            if (!cssClassSuffix) {
                continue;
            }
            td.classList.remove(...ALL_STATUS_CLASSES);
            td.classList.add(`satori-enhancements-status-${cssClassSuffix}`);
        }

        updateProgressCounters();
        applyFilters();
        updateHideSolvedButtons();
    }

    // Apply cached statuses immediately (outside Private Browsing)
    if (!isIncognitoContext()) {
        browser.storage.local
            .get(statusesStorageKey)
            .then((result) => annotateProblems(result?.[statusesStorageKey]))
            .catch(console.error);
    }

    // Fetch fresh statuses and batch-persist once (outside Private Browsing)
    fetch(`${resultsURL}?results_limit=10000`, {
        credentials: 'same-origin',
    })
        .then((response) => {
            if (!response.ok) {
                throw new Error(`HTTP Status ${response.status}`);
            }
            return response.text();
        })
        .then((html) => {
            const statuses = parseResultsStatuses(html);
            if (!isIncognitoContext()) {
                browser.storage.local
                    .set({ [statusesStorageKey]: statuses })
                    .catch(console.error);
            }
            annotateProblems(statuses);
        })
        .catch((error) => {
            console.error('Failed to load problem statuses:', error);
        });
})();
