(function (root) {
    'use strict';

    if (root.SatoriCommon) {
        return;
    }

    const config =
        root.SatoriConfig ||
        (typeof require === 'function' ? require('./config.js') : null);

    const MAX_RECENT_SUBMISSIONS = 10;
    const copyButtonTimers = new WeakMap();
    const rawCodeStore = new WeakMap();
    const copyAttachedBlocks = new WeakSet();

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
    const TEST_NUMBER_REGEX = /^(\d+) \/ \1$/;
    const ACCURACY_REGEX = /^\d\.\d+$/;

    /**
     * Resolve the WebExtension browser API object if available.
     * @returns {typeof browser|null}
     */
    function getExtBrowser() {
        if (typeof browser !== 'undefined' && browser) {
            return browser;
        }
        return root.browser || null;
    }

    /**
     * Return true when running inside a Firefox Private Browsing context.
     * @returns {boolean}
     */
    function isIncognitoContext() {
        const extBrowser = getExtBrowser();
        return Boolean(
            extBrowser &&
                extBrowser.extension &&
                extBrowser.extension.inIncognitoContext,
        );
    }

    /**
     * Read extension settings from sync/local storage, merged with defaults.
     * Falls back gracefully to defaults on storage errors.
     * @param {Record<string, unknown>} [defaults]
     * @returns {Promise<Record<string, unknown>>}
     */
    async function getSettings(defaults) {
        const base = Object.assign(
            {},
            defaults || (config ? config.DEFAULT_SETTINGS : {}),
        );
        try {
            const extBrowser = getExtBrowser();
            const storage =
                extBrowser &&
                extBrowser.storage &&
                (extBrowser.storage.sync || extBrowser.storage.local);
            if (!storage || typeof storage.get !== 'function') {
                return base;
            }
            const stored = await storage.get(base);
            return Object.assign({}, base, stored || {});
        } catch (error) {
            console.error('Failed to read settings:', error);
            return base;
        }
    }

    /**
     * Normalize text for diacritic-insensitive, case-insensitive search,
     * including Polish ł/Ł and other non-decomposing Latin characters.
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
     * Classify a Satori submission status string into a canonical status key.
     * @param {string|null|undefined} statusText
     * @returns {'que'|'ok'|'int'|'err'|'none'}
     */
    function classifyStatus(statusText) {
        const raw = String(statusText ?? '').trim();
        if (raw === '') {
            return 'none';
        }
        const upper = raw.toUpperCase();
        if (upper.includes('QUE')) {
            return 'que';
        }
        if (
            upper.includes('OK') ||
            raw.startsWith('100') ||
            TEST_NUMBER_REGEX.test(raw) ||
            ACCURACY_REGEX.test(raw)
        ) {
            return 'ok';
        }
        if (upper.includes('INT')) {
            return 'int';
        }
        return 'err';
    }

    const VALID_THEME_MODES = new Set(
        config?.THEME_MODES || [
            'system',
            'light',
            'dark',
            'gruvbox-light',
            'gruvbox-dark',
        ],
    );

    const STATUS_BADGE_CLASSES = [
        'se-status-ok',
        'se-status-err',
        'se-status-que',
        'se-status-int',
    ];

    /**
     * Resolve whether dark mode is currently active for a given themeMode.
     * @param {'system'|'light'|'dark'|'gruvbox-light'|'gruvbox-dark'|string|undefined} themeMode
     * @returns {boolean}
     */
    function resolveIsDarkMode(themeMode) {
        if (themeMode === 'dark' || themeMode === 'gruvbox-dark') {
            return true;
        }
        if (themeMode === 'light' || themeMode === 'gruvbox-light') {
            return false;
        }
        return (
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-color-scheme: dark)').matches
        );
    }

    /**
     * Normalize a theme mode and apply corresponding CSS theme classes to rootEl.
     * @param {string|undefined} themeMode
     * @param {Element|null} [rootEl]
     * @returns {{ mode: string, isDark: boolean }}
     */
    function applyThemeClasses(
        themeMode,
        rootEl = typeof document !== 'undefined'
            ? document.documentElement
            : null,
    ) {
        const mode = VALID_THEME_MODES.has(themeMode) ? themeMode : 'system';
        const isDark = resolveIsDarkMode(mode);
        if (rootEl && rootEl.classList && typeof rootEl.classList.toggle === 'function') {
            rootEl.classList.toggle('se-dark-mode', isDark);
            rootEl.classList.toggle(
                'se-theme-gruvbox-dark',
                mode === 'gruvbox-dark',
            );
            rootEl.classList.toggle(
                'se-theme-gruvbox-light',
                mode === 'gruvbox-light',
            );
        }
        return { mode, isDark };
    }

    /**
     * Tag Satori status cells (`td.status` and columns headed "Status") and
     * their direct badge children with semantic `se-status-*` classes so dark
     * and Gruvbox themes render legible contrast over Satori's inline colors.
     * @param {Document|Element|null} [rootNode=document]
     * @returns {number} number of tagged status cells
     */
    function tagStatusCells(
        rootNode = typeof document !== 'undefined' ? document : null,
    ) {
        if (!rootNode || typeof rootNode.querySelectorAll !== 'function') {
            return 0;
        }
        const cells = new Set();

        for (const td of rootNode.querySelectorAll('table.results td.status')) {
            cells.add(td);
        }

        const tables = [];
        if (
            rootNode.tagName &&
            String(rootNode.tagName).toLowerCase() === 'table'
        ) {
            tables.push(rootNode);
        }
        for (const table of rootNode.querySelectorAll('table.results')) {
            tables.push(table);
        }

        for (const table of tables) {
            if (!table || typeof table.querySelectorAll !== 'function') {
                continue;
            }
            const rows = Array.from(table.querySelectorAll('tr'));
            if (rows.length < 2) {
                continue;
            }
            const headerCells = Array.from(
                rows[0].querySelectorAll('th, td'),
            );
            const statusColIndices = [];
            headerCells.forEach((cell, idx) => {
                const text = String(cell.textContent || '')
                    .trim()
                    .toLowerCase();
                if (text === 'status' || text === 'result' || text === 'wynik') {
                    statusColIndices.push(idx);
                }
            });
            for (let r = 1; r < rows.length; r++) {
                const rowCells = rows[r].querySelectorAll('td');
                for (const colIdx of statusColIndices) {
                    if (rowCells[colIdx]) {
                        cells.add(rowCells[colIdx]);
                    }
                }
            }
        }

        let taggedCount = 0;
        for (const td of cells) {
            if (!td || !td.classList) {
                continue;
            }
            const kind = classifyStatus(td.textContent);
            const targets = [td];
            if (typeof td.querySelectorAll === 'function') {
                for (const desc of Array.from(td.querySelectorAll('*'))) {
                    if (desc && desc.classList) {
                        targets.push(desc);
                    }
                }
            } else if (td.children) {
                for (const child of Array.from(td.children)) {
                    if (child && child.classList) {
                        targets.push(child);
                    }
                }
            }
            for (const target of targets) {
                target.classList.remove(...STATUS_BADGE_CLASSES);
                if (kind !== 'none') {
                    target.classList.add(`se-status-${kind}`);
                }
            }
            if (kind !== 'none') {
                taggedCount++;
            }
        }
        return taggedCount;
    }

    /**
     * Clamp and normalize a code font size in pixels to [CODE_FONT_SIZE_MIN, CODE_FONT_SIZE_MAX].
     * @param {unknown} value
     * @returns {number}
     */
    function normalizeCodeFontSize(value) {
        const min = config?.CODE_FONT_SIZE_MIN ?? 10;
        const max = config?.CODE_FONT_SIZE_MAX ?? 24;
        const fallback = config?.CODE_FONT_SIZE_DEFAULT ?? 13;
        const parsed =
            typeof value === 'number'
                ? value
                : typeof value === 'string' && value.trim() !== ''
                  ? Number(value)
                  : NaN;
        if (!Number.isFinite(parsed)) {
            return fallback;
        }
        return Math.min(max, Math.max(min, Math.round(parsed)));
    }

    /**
     * Apply `--se-code-font-size` custom property on the given root element.
     * @param {unknown} size
     * @param {Element|null} [rootEl]
     * @returns {number}
     */
    function applyCodeFontSize(
        size,
        rootEl = typeof document !== 'undefined'
            ? document.documentElement
            : null,
    ) {
        const normalized = normalizeCodeFontSize(size);
        if (rootEl && rootEl.style && typeof rootEl.style.setProperty === 'function') {
            rootEl.style.setProperty('--se-code-font-size', `${normalized}px`);
        }
        return normalized;
    }

    /**
     * Adjust code font size by `delta` px, apply immediately, and persist to
     * extension storage when not in Private Browsing.
     * @param {number} delta
     * @param {Element|null} [rootEl]
     * @returns {Promise<number>}
     */
    async function adjustCodeFontSize(
        delta,
        rootEl = typeof document !== 'undefined'
            ? document.documentElement
            : null,
    ) {
        let current = config?.CODE_FONT_SIZE_DEFAULT ?? 13;
        if (
            rootEl &&
            rootEl.style &&
            typeof rootEl.style.getPropertyValue === 'function'
        ) {
            const raw = rootEl.style.getPropertyValue('--se-code-font-size');
            if (raw) {
                const parsed = parseInt(raw, 10);
                if (Number.isFinite(parsed)) {
                    current = parsed;
                }
            }
        }
        const next = applyCodeFontSize(current + delta, rootEl);
        if (!isIncognitoContext()) {
            try {
                const extBrowser = getExtBrowser();
                const storage =
                    extBrowser &&
                    extBrowser.storage &&
                    (extBrowser.storage.sync || extBrowser.storage.local);
                if (storage && typeof storage.set === 'function' && config) {
                    await storage.set({ [config.CODE_FONT_SIZE_KEY]: next });
                }
            } catch (error) {
                console.error('Failed to persist code font size:', error);
            }
        }
        return next;
    }

    /**
     * Build compact A− / A+ buttons that live-adjust `--se-code-font-size`.
     * @param {Document} ownerDoc
     * @returns {HTMLButtonElement[]}
     */
    function createFontSizeControls(ownerDoc) {
        if (!ownerDoc || typeof ownerDoc.createElement !== 'function') {
            return [];
        }
        const decBtn = ownerDoc.createElement('button');
        decBtn.type = 'button';
        decBtn.className = 'se-font-size-btn';
        decBtn.textContent = 'A\u2212';
        decBtn.title = 'Decrease code font size';
        decBtn.setAttribute('aria-label', 'Decrease code font size');
        decBtn.addEventListener('click', (event) => {
            event.preventDefault();
            adjustCodeFontSize(-1, ownerDoc.documentElement);
        });

        const incBtn = ownerDoc.createElement('button');
        incBtn.type = 'button';
        incBtn.className = 'se-font-size-btn';
        incBtn.textContent = 'A+';
        incBtn.title = 'Increase code font size';
        incBtn.setAttribute('aria-label', 'Increase code font size');
        incBtn.addEventListener('click', (event) => {
            event.preventDefault();
            adjustCodeFontSize(1, ownerDoc.documentElement);
        });

        return [decBtn, incBtn];
    }

    /**
     * Return the HTTPS Satori base URL (HTTPS-only).
     * @returns {string}
     */
    function getSatoriBaseUrl() {
        return config.SATORI_URL_HTTPS;
    }

    /**
     * Parse given URL and return the contest ID, or null if not a contest URL.
     * @param {string} url URL to parse
     * @returns {string|null} contest ID
     */
    function getContestID(url) {
        if (typeof url !== 'string') {
            return null;
        }
        const match = config.CONTEST_URL_REGEX.exec(url);
        return match ? match[1] : null;
    }

    /**
     * Parse given problem URL and return the contest and problem ID, or null.
     * @param {string} url URL to parse
     * @returns {{ contestID: string, problemID: string }|null}
     */
    function getContestAndProblemID(url) {
        if (typeof url !== 'string') {
            return null;
        }
        const match = config.PROBLEM_URL_REGEX.exec(url);
        if (!match) {
            return null;
        }
        return {
            contestID: match[1],
            problemID: match[2],
        };
    }

    const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;

    /**
     * Validate that a link href points to a safe root-relative path or HTTPS
     * Satori URL. Rejects control characters, backslashes, protocol-relative //,
     * plaintext http:, non-default ports, userinfo, and external domains.
     * @param {string|null|undefined} href
     * @returns {boolean}
     */
    function isSafeSatoriHref(href) {
        if (typeof href !== 'string') {
            return false;
        }
        if (CONTROL_CHAR_REGEX.test(href) || href.includes('\\')) {
            return false;
        }
        const trimmed = href.trim();
        if (trimmed === '' || trimmed.startsWith('//')) {
            return false;
        }
        if (!trimmed.startsWith('/') && !/^https:\/\//i.test(trimmed)) {
            return false;
        }
        try {
            const parsed = new URL(trimmed, config.SATORI_URL_HTTPS);
            return (
                parsed.protocol === 'https:' &&
                parsed.host === config.SATORI_HOST &&
                parsed.username === '' &&
                parsed.password === ''
            );
        } catch {
            return false;
        }
    }

    /**
     * Safely parse HTML text into a detached Document without executing scripts
     * or fetching external resources.
     * @param {string} htmlText
     * @returns {Document}
     */
    function parseHtmlDocument(htmlText) {
        const parser = new DOMParser();
        return parser.parseFromString(String(htmlText ?? ''), 'text/html');
    }

    /**
     * Extract problem metadata map from a Document (either live DOM or parsed).
     * @param {Document} doc
     * @returns {Record<string, { title: string, href: string|undefined, pdfHref: string|undefined, submitHref: string|undefined }>}
     */
    function parseProblemListFromDocument(doc) {
        const result = Object.create(null);
        if (!doc || typeof doc.querySelectorAll !== 'function') {
            return result;
        }

        let order = 0;
        const tables = doc.querySelectorAll('#content table.results');
        for (const table of tables) {
            const rows = table.querySelectorAll('tr');
            for (let i = 1; i < rows.length; i++) {
                const tr = rows[i];
                const cells = tr.querySelectorAll('td');
                if (cells.length < 2) {
                    continue;
                }
                const code = cells[0].textContent.trim();
                if (code === '') {
                    continue;
                }
                const title = cells[1].textContent.trim();
                const href =
                    cells[1].querySelector('a')?.getAttribute('href') ||
                    undefined;
                const pdfHref =
                    cells[2]?.querySelector('a')?.getAttribute('href') ||
                    undefined;
                const submitHref =
                    cells[4]?.querySelector('a')?.getAttribute('href') ||
                    undefined;

                result[code] = {
                    title,
                    href: isSafeSatoriHref(href) ? href : undefined,
                    pdfHref: isSafeSatoriHref(pdfHref) ? pdfHref : undefined,
                    submitHref: isSafeSatoriHref(submitHref)
                        ? submitHref
                        : undefined,
                    order: order++,
                };
            }
        }
        return result;
    }

    /**
     * Return contest problems as a deterministic ordered array using each
     * entry's `order` index (avoiding JS integer-key enumeration scrambling).
     * @param {Record<string, object>|null|undefined} problems
     * @returns {Array<{ code: string, title: string, href?: string, pdfHref?: string, submitHref?: string, order: number }>}
     */
    function getOrderedProblems(problems) {
        if (!problems || typeof problems !== 'object') {
            return [];
        }
        const list = [];
        let fallbackIdx = 0;
        for (const code of Object.keys(problems)) {
            if (!Object.hasOwn(problems, code)) {
                continue;
            }
            const entry = problems[code];
            if (!entry || typeof entry !== 'object') {
                continue;
            }
            const order =
                typeof entry.order === 'number' && Number.isFinite(entry.order)
                    ? entry.order
                    : fallbackIdx;
            list.push({
                code,
                title: String(entry.title ?? ''),
                href: isSafeSatoriHref(entry.href) ? entry.href : undefined,
                pdfHref: isSafeSatoriHref(entry.pdfHref)
                    ? entry.pdfHref
                    : undefined,
                submitHref: isSafeSatoriHref(entry.submitHref)
                    ? entry.submitHref
                    : undefined,
                order,
                _idx: fallbackIdx++,
            });
        }
        list.sort((a, b) => a.order - b.order || a._idx - b._idx);
        return list.map(({ _idx, ...item }) => item);
    }

    /**
     * Locate a problem by numeric problemID inside a contest problem map,
     * returning the matched entry along with its ordered `prev` and `next`
     * neighbors.
     * @param {Record<string, object>|null|undefined} problems
     * @param {string|number} problemID
     * @returns {{ entry: object|null, index: number, prev: object|null, next: object|null, ordered: Array<object> }}
     */
    function findProblemById(problems, problemID) {
        const ordered = getOrderedProblems(problems);
        const idStr = String(problemID ?? '').trim();
        if (!/^\d+$/.test(idStr)) {
            return { entry: null, index: -1, prev: null, next: null, ordered };
        }
        const hrefRe = new RegExp(`/problems/${idStr}(?:[/?#]|$)`);
        const submitRe = new RegExp(`[?&]select=${idStr}(?:&|$)`);
        const pdfRe = new RegExp(`/ProblemMapping/${idStr}/`);

        const index = ordered.findIndex((item) => {
            if (item.href && hrefRe.test(item.href)) {
                return true;
            }
            if (item.submitHref && submitRe.test(item.submitHref)) {
                return true;
            }
            if (item.pdfHref && pdfRe.test(item.pdfHref)) {
                return true;
            }
            return false;
        });

        if (index === -1) {
            return { entry: null, index: -1, prev: null, next: null, ordered };
        }
        return {
            entry: ordered[index],
            index,
            prev: index > 0 ? ordered[index - 1] : null,
            next: index + 1 < ordered.length ? ordered[index + 1] : null,
            ordered,
        };
    }

    /**
     * Parse raw HTML of a Satori problems page into a problem map.
     * @param {string} htmlText
     * @returns {Record<string, { title: string, href: string|undefined, pdfHref: string|undefined, submitHref: string|undefined }>}
     */
    function parseProblemList(htmlText) {
        return parseProblemListFromDocument(parseHtmlDocument(htmlText));
    }

    const GENERIC_HEADER_LINK_TEXT =
        /^(?:profile|profil|my profile|mój profil|account|konto|settings|ustawienia|login|log in|logout|log out|zaloguj|wyloguj|register|rejestracja|select contest|change contest|wybierz zawody)$/i;

    const LOGGED_IN_LABEL_REGEX =
        /(?:Logged in as|Zalogowany jako)\s*:?\s*(.*)/i;

    const TRAILING_HEADER_ACTION_REGEX =
        /\s+(?:Log\s*out|Logout|Wyloguj|Profile|Profil|Select contest|Change contest)\b.*$/i;

    function cleanExtractedUsername(raw) {
        if (typeof raw !== 'string') {
            return null;
        }
        const firstSegment = raw.split(/[|\n\r•()[\]]/)[0];
        const cleaned = firstSegment
            .replace(TRAILING_HEADER_ACTION_REGEX, '')
            .replace(/\s+/g, ' ')
            .trim();
        if (!cleaned || GENERIC_HEADER_LINK_TEXT.test(cleaned)) {
            return null;
        }
        return cleaned;
    }

    function findUsernameFromNodes(container) {
        if (!container || !container.childNodes) {
            return null;
        }
        const stack = Array.from(container.childNodes).reverse();
        while (stack.length > 0) {
            const node = stack.pop();
            if (!node) {
                continue;
            }
            if (node.nodeType === 3) {
                const text = node.nodeValue || '';
                const match = LOGGED_IN_LABEL_REGEX.exec(text);
                if (match) {
                    const inlineName = cleanExtractedUsername(match[1]);
                    if (inlineName) {
                        return inlineName;
                    }
                    let sibling = node.nextSibling;
                    while (
                        sibling &&
                        sibling.nodeType === 3 &&
                        !(sibling.nodeValue || '').trim()
                    ) {
                        sibling = sibling.nextSibling;
                    }
                    if (sibling && sibling.textContent) {
                        const siblingName = cleanExtractedUsername(
                            sibling.textContent,
                        );
                        if (siblingName) {
                            return siblingName;
                        }
                    }
                }
            } else if (node.childNodes && node.childNodes.length > 0) {
                const children = Array.from(node.childNodes);
                for (let i = children.length - 1; i >= 0; i--) {
                    stack.push(children[i]);
                }
            }
        }
        return null;
    }

    /**
     * Extract the logged-in user's name/login from Satori's `#header`.
     * Supports "Logged in as ...", "Zalogowany jako ...", and profile links.
     * @param {Document} [doc=document]
     * @returns {string|null}
     */
    function getLoggedInUsername(
        doc = typeof document !== 'undefined' ? document : null,
    ) {
        if (!doc || typeof doc.querySelector !== 'function') {
            return null;
        }
        const header = doc.querySelector('#header');
        if (!header) {
            return null;
        }

        const fromNodes = findUsernameFromNodes(header);
        if (fromNodes) {
            return fromNodes;
        }

        const headerText = header.textContent || '';
        const textMatch = LOGGED_IN_LABEL_REGEX.exec(headerText);
        if (textMatch) {
            const fromText = cleanExtractedUsername(textMatch[1]);
            if (fromText) {
                return fromText;
            }
        }

        if (typeof header.querySelectorAll === 'function') {
            const profileLinks = header.querySelectorAll(
                'a[href*="/profile"], a[href*="/user"], a[href*="/account"]',
            );
            for (const link of profileLinks) {
                const name = cleanExtractedUsername(link.textContent || '');
                if (name) {
                    return name;
                }
            }
        }

        return null;
    }

    /**
     * Copy text to clipboard using `navigator.clipboard.writeText` with a safe
     * textarea fallback, updating button text to "Copied!" for 1500ms.
     * @param {string} text
     * @param {HTMLElement|null|undefined} button
     * @param {string} [defaultLabel='Copy']
     * @returns {Promise<boolean>}
     */
    async function copyTextWithFeedback(text, button, defaultLabel = 'Copy') {
        const value = String(text ?? '');
        let copied = false;

        if (
            typeof navigator !== 'undefined' &&
            navigator.clipboard &&
            typeof navigator.clipboard.writeText === 'function'
        ) {
            try {
                await navigator.clipboard.writeText(value);
                copied = true;
            } catch {
                copied = false;
            }
        }

        if (
            !copied &&
            typeof document !== 'undefined' &&
            document.body &&
            typeof document.createElement === 'function'
        ) {
            const textarea = document.createElement('textarea');
            textarea.value = value;
            textarea.setAttribute('readonly', '');
            textarea.style.position = 'fixed';
            textarea.style.top = '-9999px';
            textarea.style.left = '-9999px';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            try {
                textarea.focus();
                textarea.select();
                if (typeof document.execCommand === 'function') {
                    copied = Boolean(document.execCommand('copy'));
                }
            } catch {
                copied = false;
            } finally {
                textarea.remove();
            }
        }

        if (copied && button) {
            const existingTimer = copyButtonTimers.get(button);
            if (existingTimer) {
                clearTimeout(existingTimer);
            }
            button.textContent = 'Copied!';
            if (button.classList) {
                button.classList.add('se-copied');
            }
            const timer = setTimeout(() => {
                button.textContent = defaultLabel;
                if (button.classList) {
                    button.classList.remove('se-copied');
                }
                copyButtonTimers.delete(button);
            }, 1500);
            copyButtonTimers.set(button, timer);
        }

        return copied;
    }

    /**
     * Store raw source/sample text for a code block element in a private WeakMap
     * (inaccessible to and unforgeable by page HTML/JS).
     * @param {Element} element
     * @param {string} text
     */
    function setRawCode(element, text) {
        if (element && typeof element === 'object') {
            rawCodeStore.set(element, String(text ?? ''));
        }
    }

    /**
     * Retrieve raw source/sample text stored via `setRawCode`, or `undefined`
     * if none was recorded (ignores any `data-se-raw-code` DOM attribute).
     * @param {Element} element
     * @returns {string|undefined}
     */
    function getRawCode(element) {
        if (!element || typeof element !== 'object') {
            return undefined;
        }
        return rawCodeStore.get(element);
    }

    const SAMPLE_LABEL_REGEX =
        /(?:sample|example|przyk[łl]ad|input|output|wej[śs]cie|wyj[śs]cie|test|\bin\b|\bout\b)/i;

    /**
     * Infer a concise Codeforces-style header label for a code/sample `<pre>` block
     * from its enclosing table column header or preceding heading/label element.
     * @param {Element} block
     * @param {{ getLabel?: (block: Element) => string|null|undefined, defaultLabel?: string }} [options]
     * @returns {string}
     */
    function detectCodeBlockLabel(block, options = {}) {
        if (options && typeof options.getLabel === 'function') {
            const custom = options.getLabel(block);
            if (typeof custom === 'string' && custom.trim() !== '') {
                return custom.trim();
            }
        }

        // 1. Check enclosing table column header (common in Satori sample tables)
        const cell =
            typeof block?.closest === 'function'
                ? block.closest('td, th')
                : null;
        if (cell && cell.parentElement) {
            const row = cell.parentElement;
            const table =
                typeof cell.closest === 'function'
                    ? cell.closest('table')
                    : null;
            if (table && row.children) {
                const colIdx = Array.from(row.children).indexOf(cell);
                if (colIdx >= 0 && typeof table.querySelector === 'function') {
                    const headerRow =
                        table.querySelector('thead tr') ||
                        table.querySelector('tr');
                    if (
                        headerRow &&
                        headerRow !== row &&
                        headerRow.children &&
                        headerRow.children[colIdx]
                    ) {
                        const headerText = String(
                            headerRow.children[colIdx].textContent || '',
                        )
                            .replace(/\s+/g, ' ')
                            .replace(/[:\s]+$/, '')
                            .trim();
                        if (headerText && headerText.length <= 40) {
                            return headerText;
                        }
                    }
                }
            }
        }

        // 2. Check preceding sibling heading or short label (e.g. "Sample Input", "Wejście:")
        let sibling = block?.previousElementSibling || null;
        let steps = 0;
        while (sibling && steps < 2) {
            const tag = String(
                sibling.localName || sibling.tagName || '',
            ).toLowerCase();
            const text = String(sibling.textContent || '')
                .replace(/\s+/g, ' ')
                .replace(/[:\s]+$/, '')
                .trim();
            if (
                text &&
                text.length <= 60 &&
                (/^h[1-6]$/.test(tag) ||
                    (['p', 'div', 'strong', 'b', 'dt', 'caption'].includes(
                        tag,
                    ) &&
                        SAMPLE_LABEL_REGEX.test(text)))
            ) {
                if (SAMPLE_LABEL_REGEX.test(text)) {
                    return text;
                }
            }
            if (text !== '') {
                break;
            }
            sibling = sibling.previousElementSibling || null;
            steps++;
        }

        const fallback =
            options && typeof options.defaultLabel === 'string'
                ? options.defaultLabel.trim()
                : '';
        return fallback || 'Code';
    }

    /**
     * Attach Codeforces-style header bars with flush Copy buttons above matching
     * code/sample `<pre>` blocks (idempotent).
     * Wraps each block in `.se-code-block-wrapper` so raw code stays cleanly
     * separated from UI controls.
     * @param {Document|Element} [rootNode=document]
     * @param {string} [selector='#content pre.literal-block']
     * @param {{ defaultLabel?: string, getLabel?: (block: Element) => string|null|undefined }} [options]
     * @returns {HTMLButtonElement[]}
     */
    function addCopyButtonsToCodeBlocks(
        rootNode = typeof document !== 'undefined' ? document : null,
        selector = '#content pre.literal-block',
        options = {},
    ) {
        const addedButtons = [];
        if (!rootNode || typeof rootNode.querySelectorAll !== 'function') {
            return addedButtons;
        }
        const ownerDoc = rootNode.ownerDocument || rootNode;
        if (!ownerDoc || typeof ownerDoc.createElement !== 'function') {
            return addedButtons;
        }

        const blocks = rootNode.querySelectorAll(selector);
        for (const block of blocks) {
            if (!block || !block.parentNode) {
                continue;
            }
            if (copyAttachedBlocks.has(block)) {
                continue;
            }
            if (
                typeof block.closest === 'function' &&
                block.closest('#results-sidebar, dialog')
            ) {
                continue;
            }

            const label = detectCodeBlockLabel(block, options);

            const header = ownerDoc.createElement('div');
            header.className = 'se-code-block-header';

            const titleSpan = ownerDoc.createElement('span');
            titleSpan.className = 'se-code-block-title';
            titleSpan.textContent = label;

            const actions = ownerDoc.createElement('div');
            actions.className = 'se-code-block-actions';

            if (!options || options.showFontSizeControls !== false) {
                for (const sizeBtn of createFontSizeControls(ownerDoc)) {
                    actions.appendChild(sizeBtn);
                }
            }

            const button = ownerDoc.createElement('button');
            button.type = 'button';
            button.className = 'se-copy-code-btn';
            button.textContent = 'Copy';
            button.setAttribute('aria-label', `Copy ${label}`);

            button.addEventListener('click', () => {
                const stored = getRawCode(block);
                const rawCode =
                    stored !== undefined ? stored : block.textContent || '';
                copyTextWithFeedback(rawCode, button, 'Copy');
            });

            actions.appendChild(button);
            header.appendChild(titleSpan);
            header.appendChild(actions);

            let container = block.parentElement;
            const createdContainer =
                !container ||
                !container.classList ||
                !container.classList.contains('se-code-block-wrapper');
            if (createdContainer) {
                container = ownerDoc.createElement('div');
                container.className = 'se-code-block-wrapper';
                block.parentNode.insertBefore(container, block);
                container.appendChild(header);
                container.appendChild(block);
            } else if (typeof container.insertBefore === 'function') {
                container.insertBefore(header, block);
            } else {
                container.appendChild(header);
            }

            copyAttachedBlocks.add(block);
            if (block.dataset) {
                block.dataset.seCopyAttached = '1';
            }
            addedButtons.push(button);
        }

        return addedButtons;
    }

    /**
     * Persist up to 10 most recent submissions in `browser.storage.local`
     * under `'recentSubmissions'`, deduplicated by `submitID`.
     * @param {{ submitID: string|number, contestID?: string|number, problemCode?: string, status?: string, url?: string, timestamp?: number }} entry
     * @returns {Promise<Array<object>>}
     */
    async function recordRecentSubmission(entry) {
        if (!entry || typeof entry !== 'object') {
            return [];
        }
        if (isIncognitoContext()) {
            return [];
        }
        const submitID = String(entry.submitID ?? '').trim();
        if (!submitID) {
            return [];
        }

        const extBrowser = getExtBrowser();
        const localStorage =
            extBrowser && extBrowser.storage && extBrowser.storage.local;
        if (
            !localStorage ||
            typeof localStorage.get !== 'function' ||
            typeof localStorage.set !== 'function'
        ) {
            return [];
        }

        try {
            const stored = await localStorage.get({ recentSubmissions: [] });
            const current = Array.isArray(stored?.recentSubmissions)
                ? stored.recentSubmissions
                : [];

            const existing = current.find(
                (item) => item && String(item.submitID) === submitID,
            );

            const rawUrl = typeof entry.url === 'string' ? entry.url.trim() : '';
            const safeUrl = isSafeSatoriHref(rawUrl)
                ? rawUrl
                : existing && isSafeSatoriHref(existing.url)
                  ? existing.url
                  : '';

            const normalized = {
                submitID,
                contestID:
                    entry.contestID != null && String(entry.contestID).trim()
                        ? String(entry.contestID).trim()
                        : existing?.contestID || '',
                problemCode:
                    entry.problemCode != null &&
                    String(entry.problemCode).trim()
                        ? String(entry.problemCode).trim()
                        : existing?.problemCode || '',
                status:
                    entry.status != null && String(entry.status).trim()
                        ? String(entry.status).trim()
                        : existing?.status || '',
                url: safeUrl,
                timestamp:
                    typeof entry.timestamp === 'number' &&
                    Number.isFinite(entry.timestamp)
                        ? entry.timestamp
                        : Date.now(),
            };

            const deduped = current.filter(
                (item) => item && String(item.submitID) !== submitID,
            );
            const updated = [normalized, ...deduped].slice(
                0,
                MAX_RECENT_SUBMISSIONS,
            );

            await localStorage.set({ recentSubmissions: updated });
            return updated;
        } catch (error) {
            console.error('Failed to record recent submission:', error);
            return [];
        }
    }

    const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
    const ALLOWED_HTML_TAGS = new Set([
        'table',
        'thead',
        'tbody',
        'tfoot',
        'tr',
        'th',
        'td',
        'a',
        'span',
        'div',
        'p',
        'strong',
        'b',
        'em',
        'i',
        'small',
        'code',
        'br',
    ]);
    const SAFE_SPAN_VALUE_REGEX = /^\d+$/;

    /**
     * Sanitize a DOM tree in place using a strict HTML-only tag and attribute
     * allowlist before inserting it into the live page.
     * @param {Element} rootElement
     */
    function sanitizeElementTree(rootElement) {
        if (!rootElement || typeof rootElement.querySelectorAll !== 'function') {
            return;
        }
        const elements = [rootElement, ...rootElement.querySelectorAll('*')];
        for (const el of elements) {
            if (!el) {
                continue;
            }
            const ns = el.namespaceURI;
            const isHtmlNs = !ns || ns === HTML_NAMESPACE;
            const tag = String(el.localName || el.tagName || '').toLowerCase();
            if (!isHtmlNs || !ALLOWED_HTML_TAGS.has(tag)) {
                if (typeof el.remove === 'function') {
                    el.remove();
                }
                continue;
            }
            if (el.attributes) {
                for (const attr of Array.from(el.attributes)) {
                    const name = String(attr.name || '').toLowerCase();
                    const value = String(attr.value ?? '');
                    if (name === 'class') {
                        continue;
                    }
                    if (
                        (tag === 'td' || tag === 'th') &&
                        (name === 'colspan' || name === 'rowspan') &&
                        SAFE_SPAN_VALUE_REGEX.test(value.trim())
                    ) {
                        continue;
                    }
                    if (
                        tag === 'a' &&
                        name === 'href' &&
                        isSafeSatoriHref(value)
                    ) {
                        continue;
                    }
                    el.removeAttribute(attr.name);
                }
            }
        }
    }

    /**
     * Replace bare problem codes in a results table with links to problem
     * statements and return the last matched submitHref (if any).
     * @param {boolean} isResultList true on /results, false on /results/<id>
     * @returns {Promise<string|undefined>}
     */
    async function insertProblemLinks(isResultList) {
        const contestID = getContestID(document.location.href);
        if (!contestID) {
            return undefined;
        }

        const column = isResultList ? 2 : 3;
        const problems =
            (await browser.runtime.sendMessage({
                action: 'getContestProblemList',
                contestID,
            })) || {};

        let submitHref;
        const cells = document.querySelectorAll(
            `table.results > tbody > tr:not(:first-of-type) > td:nth-child(${column})`,
        );

        for (const el of cells) {
            const code = el.textContent.trim();
            const problem = Object.hasOwn(problems, code)
                ? problems[code]
                : undefined;
            if (!problem || typeof problem !== 'object') {
                continue;
            }
            if (problem.submitHref && isSafeSatoriHref(problem.submitHref)) {
                submitHref = problem.submitHref;
            }
            const statementHref = problem.href || problem.pdfHref;
            const label = `${code} - ${problem.title}`;
            if (!statementHref || !isSafeSatoriHref(statementHref)) {
                el.textContent = label;
                continue;
            }
            const link = document.createElement('a');
            link.className = 'stdlink';
            link.setAttribute('href', statementHref);
            link.textContent = label;
            el.replaceChildren(link);
        }
        return submitHref;
    }

    const common = Object.freeze({
        isIncognitoContext,
        getSettings,
        normalizeSearchText,
        classifyStatus,
        resolveIsDarkMode,
        applyThemeClasses,
        tagStatusCells,
        normalizeCodeFontSize,
        applyCodeFontSize,
        adjustCodeFontSize,
        createFontSizeControls,
        getSatoriBaseUrl,
        getContestID,
        getContestAndProblemID,
        isSafeSatoriHref,
        parseHtmlDocument,
        parseProblemListFromDocument,
        parseProblemList,
        getOrderedProblems,
        findProblemById,
        getLoggedInUsername,
        copyTextWithFeedback,
        setRawCode,
        getRawCode,
        detectCodeBlockLabel,
        addCopyButtonsToCodeBlocks,
        recordRecentSubmission,
        sanitizeElementTree,
        insertProblemLinks,
    });

    root.SatoriCommon = common;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = common;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
