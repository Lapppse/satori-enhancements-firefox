(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    const highlighter = globalThis.SatoriHighlighter || null;
    if (!config || !common) {
        return;
    }

    const {
        SATORI_HOST,
        SATORI_ORIGIN_PATTERN,
        SATORI_URL_HTTPS,
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        HIGHLIGHT_JS_STYLE_KEY,
        HIGHLIGHT_JS_STYLE_DARK_KEY,
        KEEP_SIGNED_IN_DURATION_KEY,
        THEME_MODE_KEY,
        THEME_MODES,
        CODE_FONT_SIZE_KEY,
        SUBMIT_QUICK_EXTENSIONS_KEY,
        SUBMIT_TAB_SIZE_KEY,
        SUBMIT_TAB_SIZE_DEFAULT,
        SUBMIT_PROBLEM_CHOOSER_KEY,
        SUBMIT_PROBLEM_CHOOSER_DEFAULT,
        FEATURE_REMOVE_EU_LOGOS_KEY,
        FEATURE_LAST_CONTEST_REDIRECT_KEY,
        FEATURE_NOTIFICATIONS_KEY,
        FEATURE_RANKING_ENHANCER_KEY,
        FEATURE_PROBLEM_SIDEBAR_KEY,
        FEATURE_KEYBOARD_SHORTCUTS_KEY,
        DEFAULT_SETTINGS,
        HIGHLIGHT_JS_STYLES,
    } = config;
    const {
        getSettings,
        isSafeSatoriHref,
        classifyStatus,
        applyThemeClasses,
        resolveIsDarkMode,
        normalizeCodeFontSize,
        applyCodeFontSize,
    } = common;

    const storage = browser.storage.sync || browser.storage.local;
    const localStorage = browser.storage.local;
    const HOST_PERMISSION = { origins: [SATORI_ORIGIN_PATTERN] };
    const COOKIES_PERMISSION = { permissions: ['cookies'] };
    const VALID_THEMES = new Set(THEME_MODES);
    const VALID_STYLES = new Set(HIGHLIGHT_JS_STYLES);

    const FEATURE_TOGGLES = [
        { id: 'popup-featureRemoveEuLogos', key: FEATURE_REMOVE_EU_LOGOS_KEY },
        {
            id: 'popup-featureLastContestRedirect',
            key: FEATURE_LAST_CONTEST_REDIRECT_KEY,
        },
        { id: 'popup-featureNotifications', key: FEATURE_NOTIFICATIONS_KEY },
        {
            id: 'popup-featureRankingEnhancer',
            key: FEATURE_RANKING_ENHANCER_KEY,
        },
        {
            id: 'popup-featureProblemSidebar',
            key: FEATURE_PROBLEM_SIDEBAR_KEY,
        },
        {
            id: 'popup-featureKeyboardShortcuts',
            key: FEATURE_KEYBOARD_SHORTCUTS_KEY,
        },
    ];

    const THEME_DISPLAY_NAMES = Object.assign(Object.create(null), {
        'gruvbox-light': 'Gruvbox Light',
        'gruvbox-dark': 'Gruvbox Dark',
    });

    const darkMediaQuery =
        typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;

    let currentThemeMode = DEFAULT_SETTINGS[THEME_MODE_KEY];
    let originalPreviewCode = '';
    let extensionsSaveTimer = null;

    function resolveAbsoluteSatoriUrl(href) {
        if (!isSafeSatoriHref(href)) {
            return null;
        }
        try {
            return new URL(href.trim(), SATORI_URL_HTTPS).href;
        } catch {
            return null;
        }
    }

    async function openSatoriUrl(url, openInNewTab) {
        const safeUrl = resolveAbsoluteSatoriUrl(url);
        if (!safeUrl) {
            return;
        }
        try {
            if (!openInNewTab && browser.tabs && browser.tabs.query) {
                const activeTabs = await browser.tabs.query({
                    active: true,
                    currentWindow: true,
                });
                const activeTab = activeTabs && activeTabs[0];
                if (
                    activeTab &&
                    typeof activeTab.id === 'number' &&
                    typeof activeTab.url === 'string' &&
                    isSafeSatoriHref(activeTab.url)
                ) {
                    await browser.tabs.update(activeTab.id, { url: safeUrl });
                    window.close();
                    return;
                }
            }
            await browser.tabs.create({ url: safeUrl });
            window.close();
        } catch (error) {
            console.error('Failed to open Satori URL:', error);
        }
    }

    function refreshSyntaxPreview() {
        const sampleEl = document.getElementById('popup-syntax-preview');
        const lightSelect = document.getElementById('popup-hjsstyle');
        const darkSelect = document.getElementById('popup-hjsstyle-dark');
        if (!sampleEl) {
            return;
        }
        const darkActive = resolveIsDarkMode(currentThemeMode);
        const activeSelect = darkActive ? darkSelect : lightSelect;
        if (!activeSelect) {
            return;
        }

        const selectedStyle = activeSelect.value;
        const prevLinks = Array.from(
            document.head.querySelectorAll('link[data-hljs-preview="true"]'),
        );

        if (selectedStyle === 'none') {
            for (const link of prevLinks) {
                link.remove();
            }
            sampleEl.classList.remove('hljs');
            sampleEl.textContent = originalPreviewCode;
            return;
        }

        const fallbackStyle = darkActive
            ? DEFAULT_SETTINGS[HIGHLIGHT_JS_STYLE_DARK_KEY]
            : DEFAULT_SETTINGS[HIGHLIGHT_JS_STYLE_KEY];
        const style = VALID_STYLES.has(selectedStyle)
            ? selectedStyle
            : fallbackStyle;

        if (
            highlighter &&
            typeof highlighter.renderTokensToElement === 'function'
        ) {
            sampleEl.classList.add('hljs');
            highlighter.renderTokensToElement(
                sampleEl,
                originalPreviewCode,
                'cpp',
                { padTrailingNewline: false },
            );
        }

        const targetHref = `css/hjsstyles/${style}.css`;
        if (
            prevLinks.length === 1 &&
            prevLinks[0].getAttribute('href') === targetHref
        ) {
            return;
        }

        const newLink = document.createElement('link');
        newLink.rel = 'stylesheet';
        newLink.href = targetHref;
        newLink.dataset.hljsPreview = 'true';
        const cleanupOld = () => {
            for (const link of prevLinks) {
                link.remove();
            }
        };
        newLink.addEventListener('load', cleanupOld, { once: true });
        newLink.addEventListener('error', cleanupOld, { once: true });
        document.head.appendChild(newLink);
    }

    function applyThemeMode(mode) {
        const applied = applyThemeClasses(mode);
        const normalized = applied.mode;
        currentThemeMode = normalized;

        const buttons = document.querySelectorAll('#theme-toggle .segment-btn');
        for (const btn of buttons) {
            const selected = btn.dataset.theme === normalized;
            btn.classList.toggle('active', selected);
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
        }

        const themeSelect = document.getElementById('popup-theme-select');
        if (themeSelect && themeSelect.value !== normalized) {
            themeSelect.value = normalized;
        }

        const noteEl = document.getElementById('active-theme-note');
        if (noteEl) {
            if (Object.hasOwn(THEME_DISPLAY_NAMES, normalized)) {
                noteEl.textContent = `Active custom theme: ${THEME_DISPLAY_NAMES[normalized]}`;
                noteEl.hidden = false;
            } else {
                noteEl.textContent = '';
                noteEl.hidden = true;
            }
        }

        refreshSyntaxPreview();
    }

    function renderCodeFontSize(size) {
        const normalized = applyCodeFontSize(size);
        const slider = document.getElementById('popup-code-font-size');
        const readout = document.getElementById('popup-code-font-size-value');
        if (slider) {
            slider.value = String(normalized);
        }
        if (readout) {
            readout.textContent = `${normalized} px`;
        }
        return normalized;
    }

    function renderTabSize(size) {
        const normalized = Number(size) === 2 ? 2 : SUBMIT_TAB_SIZE_DEFAULT;
        const buttons = document.querySelectorAll(
            '#popup-tab-size-toggle .segment-btn',
        );
        for (const btn of buttons) {
            const selected = Number(btn.dataset.tabSize) === normalized;
            btn.classList.toggle('active', selected);
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
        }
    }

    function renderProblemChooserMode(mode) {
        const normalized =
            mode === 'native' ? 'native' : SUBMIT_PROBLEM_CHOOSER_DEFAULT;
        const buttons = document.querySelectorAll(
            '#popup-problem-chooser-toggle .segment-btn',
        );
        for (const btn of buttons) {
            const selected = btn.dataset.chooserMode === normalized;
            btn.classList.toggle('active', selected);
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
        }
    }

    function syncNotificationToggles(enabled) {
        const quickToggle = document.getElementById(
            'popup-notifications-toggle',
        );
        if (quickToggle) {
            quickToggle.checked = enabled;
        }
        const featureToggle = document.getElementById(
            'popup-featureNotifications',
        );
        if (featureToggle) {
            featureToggle.checked = enabled;
        }
    }

    function getStatusBadgeClass(status) {
        const kind = classifyStatus(status);
        return kind === 'none' ? '' : `status-${kind}`;
    }

    function formatRelativeTime(timestamp) {
        if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) {
            return '';
        }
        const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
        if (diffSec < 60) {
            return 'now';
        }
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) {
            return `${diffMin}m`;
        }
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) {
            return `${diffHr}h`;
        }
        const diffDay = Math.floor(diffHr / 24);
        return `${diffDay}d`;
    }

    function renderContestList(contestList) {
        const listEl = document.getElementById('contest-list');
        const emptyEl = document.getElementById('contest-empty');
        if (!listEl || !emptyEl) {
            return;
        }

        const validContests = Array.isArray(contestList)
            ? contestList.filter((item) => item && isSafeSatoriHref(item.href))
            : [];

        listEl.replaceChildren();
        if (validContests.length === 0) {
            listEl.hidden = true;
            emptyEl.hidden = false;
            return;
        }

        listEl.hidden = false;
        emptyEl.hidden = true;

        const fragment = document.createDocumentFragment();
        for (const contest of validContests) {
            const li = document.createElement('li');
            const anchor = document.createElement('a');
            const targetUrl = resolveAbsoluteSatoriUrl(contest.href);
            anchor.className = 'item-row';
            anchor.setAttribute('href', targetUrl);

            const nameSpan = document.createElement('span');
            nameSpan.className = 'item-label';
            nameSpan.textContent =
                String(contest.name || '').trim() || contest.href;

            anchor.appendChild(nameSpan);
            anchor.addEventListener('click', (event) => {
                event.preventDefault();
                openSatoriUrl(
                    targetUrl,
                    event.ctrlKey || event.metaKey || event.button === 1,
                );
            });

            li.appendChild(anchor);
            fragment.appendChild(li);
        }

        listEl.appendChild(fragment);
    }

    function renderRecentSubmissions(submissions) {
        const listEl = document.getElementById('recent-submissions-list');
        const emptyEl = document.getElementById('submissions-empty');
        if (!listEl || !emptyEl) {
            return;
        }

        const valid = Array.isArray(submissions)
            ? submissions.filter((item) => item && item.submitID)
            : [];

        listEl.replaceChildren();
        if (valid.length === 0) {
            listEl.hidden = true;
            emptyEl.hidden = false;
            return;
        }

        listEl.hidden = false;
        emptyEl.hidden = true;

        const fragment = document.createDocumentFragment();
        for (const sub of valid) {
            const li = document.createElement('li');
            const targetUrl = resolveAbsoluteSatoriUrl(sub.url);
            const row = document.createElement(targetUrl ? 'a' : 'div');
            row.className = 'item-row';
            if (targetUrl) {
                row.setAttribute('href', targetUrl);
                row.addEventListener('click', (event) => {
                    event.preventDefault();
                    openSatoriUrl(
                        targetUrl,
                        event.ctrlKey || event.metaKey || event.button === 1,
                    );
                });
            }

            const label = document.createElement('span');
            label.className = 'item-label';
            const problemText = sub.problemCode
                ? `${sub.problemCode} #${sub.submitID}`
                : `#${sub.submitID}`;
            label.textContent = problemText;
            row.appendChild(label);

            const relTime = formatRelativeTime(sub.timestamp);
            if (relTime) {
                const timeSpan = document.createElement('span');
                timeSpan.className = 'item-sub';
                timeSpan.textContent = relTime;
                row.appendChild(timeSpan);
            }

            const badge = document.createElement('span');
            const badgeClass = getStatusBadgeClass(sub.status);
            badge.className = badgeClass
                ? `status-badge ${badgeClass}`
                : 'status-badge';
            badge.textContent = sub.status || '?';
            row.appendChild(badge);

            li.appendChild(row);
            fragment.appendChild(li);
        }

        listEl.appendChild(fragment);
    }

    function renderPermissionState(granted, note) {
        const banner = document.getElementById('permission-banner');
        const statusEl = document.getElementById('permission-status');
        if (!banner || !statusEl) {
            return;
        }
        banner.hidden = Boolean(granted);
        if (!granted) {
            statusEl.textContent = note
                ? `Host access to ${SATORI_HOST} is not granted (${note}).`
                : `Host access to ${SATORI_HOST} is required for Satori Enhancements to run.`;
        }
    }

    async function refreshPermissionState() {
        if (!browser.permissions || !browser.permissions.contains) {
            return;
        }
        try {
            const granted = await browser.permissions.contains(HOST_PERMISSION);
            renderPermissionState(granted);
        } catch (error) {
            console.error('Failed to check host permissions:', error);
            renderPermissionState(false, 'could not verify');
        }
    }

    function populateStyleSelect(selectEl) {
        if (!selectEl) {
            return;
        }
        const fragment = document.createDocumentFragment();
        for (const style of HIGHLIGHT_JS_STYLES) {
            const option = document.createElement('option');
            option.value = style;
            option.textContent = style;
            fragment.appendChild(option);
        }
        selectEl.appendChild(fragment);
    }

    function activateTab(tabName) {
        const tabs = Array.from(document.querySelectorAll('.popup-tab'));
        for (const tab of tabs) {
            const active = tab.dataset.tab === tabName;
            tab.classList.toggle('is-active', active);
            tab.setAttribute('aria-selected', active ? 'true' : 'false');
            tab.tabIndex = active ? 0 : -1;
            const panelId = tab.getAttribute('aria-controls');
            const panel = panelId ? document.getElementById(panelId) : null;
            if (panel) {
                panel.hidden = !active;
            }
        }
    }

    async function loadPopupData() {
        const [settings, localContestsData, recentData] = await Promise.all([
            getSettings(DEFAULT_SETTINGS),
            localStorage
                .get({ contestList: [] })
                .catch(() => ({ contestList: [] })),
            localStorage
                .get({ recentSubmissions: [] })
                .catch(() => ({ recentSubmissions: [] })),
        ]);

        let contestList = Array.isArray(localContestsData?.contestList)
            ? localContestsData.contestList
            : [];
        if (contestList.length === 0 && storage !== localStorage) {
            const syncContestsData = await storage
                .get({ contestList: [] })
                .catch(() => ({ contestList: [] }));
            if (Array.isArray(syncContestsData?.contestList)) {
                contestList = syncContestsData.contestList;
            }
        }

        const lightSelect = document.getElementById('popup-hjsstyle');
        if (lightSelect) {
            const saved = settings[HIGHLIGHT_JS_STYLE_KEY];
            lightSelect.value =
                saved === 'none' || VALID_STYLES.has(saved)
                    ? saved
                    : DEFAULT_SETTINGS[HIGHLIGHT_JS_STYLE_KEY];
        }

        const darkSelect = document.getElementById('popup-hjsstyle-dark');
        if (darkSelect) {
            const saved = settings[HIGHLIGHT_JS_STYLE_DARK_KEY];
            darkSelect.value =
                saved === 'none' || VALID_STYLES.has(saved)
                    ? saved
                    : DEFAULT_SETTINGS[HIGHLIGHT_JS_STYLE_DARK_KEY];
        }

        renderCodeFontSize(normalizeCodeFontSize(settings[CODE_FONT_SIZE_KEY]));
        renderTabSize(settings[SUBMIT_TAB_SIZE_KEY]);
        renderProblemChooserMode(settings[SUBMIT_PROBLEM_CHOOSER_KEY]);

        for (const input of document.querySelectorAll(
            'input[name="popup-primary-logo"]',
        )) {
            input.checked = input.value === settings[CHOSEN_LOGO_PRIMARY_KEY];
        }
        for (const input of document.querySelectorAll(
            'input[name="popup-secondary-logo"]',
        )) {
            input.checked = input.value === settings[CHOSEN_LOGO_SECONDARY_KEY];
        }

        const extInput = document.getElementById('popup-quick-extensions');
        if (extInput) {
            extInput.value =
                typeof settings[SUBMIT_QUICK_EXTENSIONS_KEY] === 'string'
                    ? settings[SUBMIT_QUICK_EXTENSIONS_KEY]
                    : DEFAULT_SETTINGS[SUBMIT_QUICK_EXTENSIONS_KEY];
        }

        const keepSignedInSelect = document.getElementById(
            'popup-keep-signed-in',
        );
        if (keepSignedInSelect) {
            keepSignedInSelect.value =
                settings[KEEP_SIGNED_IN_DURATION_KEY] ??
                DEFAULT_SETTINGS[KEEP_SIGNED_IN_DURATION_KEY];
        }

        for (const { id, key } of FEATURE_TOGGLES) {
            const el = document.getElementById(id);
            if (el) {
                el.checked = settings[key] !== false;
            }
        }
        syncNotificationToggles(settings[FEATURE_NOTIFICATIONS_KEY] !== false);

        applyThemeMode(settings[THEME_MODE_KEY]);
        renderContestList(contestList);
        renderRecentSubmissions(recentData?.recentSubmissions);
    }

    function init() {
        const previewEl = document.getElementById('popup-syntax-preview');
        if (previewEl) {
            originalPreviewCode = previewEl.textContent || '';
        }

        const lightSelect = document.getElementById('popup-hjsstyle');
        const darkSelect = document.getElementById('popup-hjsstyle-dark');
        populateStyleSelect(lightSelect);
        populateStyleSelect(darkSelect);

        // Accessible tab switching (click + ArrowLeft / ArrowRight)
        const tabs = Array.from(document.querySelectorAll('.popup-tab'));
        tabs.forEach((tab, idx) => {
            tab.addEventListener('click', () => activateTab(tab.dataset.tab));
            tab.addEventListener('keydown', (event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                    event.preventDefault();
                    const dir = event.key === 'ArrowRight' ? 1 : -1;
                    const nextTab =
                        tabs[(idx + dir + tabs.length) % tabs.length];
                    activateTab(nextTab.dataset.tab);
                    nextTab.focus();
                }
            });
        });

        const moreThemesBtn = document.getElementById('more-themes-btn');
        if (moreThemesBtn) {
            moreThemesBtn.addEventListener('click', () => {
                activateTab('appearance');
            });
        }

        const optionsBtn = document.getElementById('open-options-btn');
        if (optionsBtn) {
            optionsBtn.addEventListener('click', () => {
                browser.runtime
                    .openOptionsPage()
                    .then(() => window.close())
                    .catch(console.error);
            });
        }

        const openSatoriLink = document.getElementById('open-satori-link');
        if (openSatoriLink) {
            openSatoriLink.addEventListener('click', (event) => {
                event.preventDefault();
                openSatoriUrl(
                    SATORI_URL_HTTPS,
                    event.ctrlKey || event.metaKey || event.button === 1,
                );
            });
        }

        const selectContestLink = document.getElementById(
            'select-contest-link',
        );
        if (selectContestLink) {
            selectContestLink.addEventListener('click', (event) => {
                event.preventDefault();
                openSatoriUrl(
                    `${SATORI_URL_HTTPS}contest/select`,
                    event.ctrlKey || event.metaKey || event.button === 1,
                );
            });
        }

        const grantBtn = document.getElementById('grant-permission-btn');
        if (grantBtn && browser.permissions) {
            grantBtn.addEventListener('click', async () => {
                try {
                    const granted =
                        await browser.permissions.request(HOST_PERMISSION);
                    renderPermissionState(
                        granted,
                        granted ? undefined : 'request dismissed',
                    );
                } catch (error) {
                    console.error('Failed to request host permission:', error);
                    renderPermissionState(false, 'request failed');
                }
            });
        }

        // Home quick theme buttons
        for (const btn of document.querySelectorAll(
            '#theme-toggle .segment-btn',
        )) {
            btn.addEventListener('click', () => {
                const mode = btn.dataset.theme;
                if (!VALID_THEMES.has(mode)) {
                    return;
                }
                applyThemeMode(mode);
                storage.set({ [THEME_MODE_KEY]: mode }).catch(console.error);
            });
        }

        // Appearance tab full theme selector
        const themeSelect = document.getElementById('popup-theme-select');
        if (themeSelect) {
            themeSelect.addEventListener('change', () => {
                const mode = VALID_THEMES.has(themeSelect.value)
                    ? themeSelect.value
                    : DEFAULT_SETTINGS[THEME_MODE_KEY];
                applyThemeMode(mode);
                storage.set({ [THEME_MODE_KEY]: mode }).catch(console.error);
            });
        }

        // Syntax highlighter style selects
        const saveStyle = (selectEl, key) => {
            if (!selectEl) {
                return;
            }
            const value = selectEl.value;
            if (value !== 'none' && !VALID_STYLES.has(value)) {
                return;
            }
            refreshSyntaxPreview();
            storage.set({ [key]: value }).catch(console.error);
        };
        if (lightSelect) {
            lightSelect.addEventListener('change', () =>
                saveStyle(lightSelect, HIGHLIGHT_JS_STYLE_KEY),
            );
        }
        if (darkSelect) {
            darkSelect.addEventListener('change', () =>
                saveStyle(darkSelect, HIGHLIGHT_JS_STYLE_DARK_KEY),
            );
        }

        // Code font size slider
        const fontSizeSlider = document.getElementById('popup-code-font-size');
        if (fontSizeSlider) {
            fontSizeSlider.addEventListener('input', () => {
                renderCodeFontSize(fontSizeSlider.value);
            });
            fontSizeSlider.addEventListener('change', () => {
                const normalized = renderCodeFontSize(fontSizeSlider.value);
                storage
                    .set({ [CODE_FONT_SIZE_KEY]: normalized })
                    .catch(console.error);
            });
        }

        // Logo choosers
        for (const input of document.querySelectorAll(
            'input[name="popup-primary-logo"]',
        )) {
            input.addEventListener('change', () => {
                if (input.checked) {
                    storage
                        .set({ [CHOSEN_LOGO_PRIMARY_KEY]: input.value })
                        .catch(console.error);
                }
            });
        }
        for (const input of document.querySelectorAll(
            'input[name="popup-secondary-logo"]',
        )) {
            input.addEventListener('change', () => {
                if (input.checked) {
                    storage
                        .set({ [CHOSEN_LOGO_SECONDARY_KEY]: input.value })
                        .catch(console.error);
                }
            });
        }

        // Editor tab: tab size toggle
        for (const btn of document.querySelectorAll(
            '#popup-tab-size-toggle .segment-btn',
        )) {
            btn.addEventListener('click', () => {
                const size =
                    Number(btn.dataset.tabSize) === 2
                        ? 2
                        : SUBMIT_TAB_SIZE_DEFAULT;
                renderTabSize(size);
                storage
                    .set({ [SUBMIT_TAB_SIZE_KEY]: size })
                    .catch(console.error);
            });
        }

        // Editor tab: problem chooser mode toggle
        for (const btn of document.querySelectorAll(
            '#popup-problem-chooser-toggle .segment-btn',
        )) {
            btn.addEventListener('click', () => {
                const mode =
                    btn.dataset.chooserMode === 'native'
                        ? 'native'
                        : SUBMIT_PROBLEM_CHOOSER_DEFAULT;
                renderProblemChooserMode(mode);
                storage
                    .set({ [SUBMIT_PROBLEM_CHOOSER_KEY]: mode })
                    .catch(console.error);
            });
        }

        // Editor tab: quick extensions input
        const extForm = document.getElementById('popup-extensions-form');
        const extInput = document.getElementById('popup-quick-extensions');
        const saveQuickExtensions = () => {
            if (!extInput) {
                return;
            }
            if (extensionsSaveTimer !== null) {
                clearTimeout(extensionsSaveTimer);
                extensionsSaveTimer = null;
            }
            storage
                .set({ [SUBMIT_QUICK_EXTENSIONS_KEY]: extInput.value.trim() })
                .catch(console.error);
        };
        if (extForm) {
            extForm.addEventListener('submit', (event) => {
                event.preventDefault();
                saveQuickExtensions();
            });
        }
        if (extInput) {
            extInput.addEventListener('change', saveQuickExtensions);
            extInput.addEventListener('input', () => {
                if (extensionsSaveTimer !== null) {
                    clearTimeout(extensionsSaveTimer);
                }
                extensionsSaveTimer = setTimeout(saveQuickExtensions, 300);
            });
        }

        // Editor tab: keep signed in with optional cookies permission request
        const keepSignedInSelect = document.getElementById(
            'popup-keep-signed-in',
        );
        if (keepSignedInSelect) {
            keepSignedInSelect.addEventListener('change', async () => {
                const value = keepSignedInSelect.value;
                if (
                    value !== 'none' &&
                    browser.permissions &&
                    typeof browser.permissions.request === 'function'
                ) {
                    try {
                        const granted =
                            await browser.permissions.request(
                                COOKIES_PERMISSION,
                            );
                        if (!granted) {
                            keepSignedInSelect.value = 'none';
                            await storage.set({
                                [KEEP_SIGNED_IN_DURATION_KEY]: 'none',
                            });
                            return;
                        }
                    } catch (error) {
                        console.error(
                            'Failed to request cookies permission:',
                            error,
                        );
                        keepSignedInSelect.value = 'none';
                        return;
                    }
                }
                storage
                    .set({ [KEEP_SIGNED_IN_DURATION_KEY]: value })
                    .catch(console.error);
            });
        }

        // Quick notifications toggle on Home
        const quickNotifToggle = document.getElementById(
            'popup-notifications-toggle',
        );
        if (quickNotifToggle) {
            quickNotifToggle.addEventListener('change', () => {
                const enabled = quickNotifToggle.checked;
                syncNotificationToggles(enabled);
                storage
                    .set({ [FEATURE_NOTIFICATIONS_KEY]: enabled })
                    .catch(console.error);
            });
        }

        // Features tab toggles
        for (const { id, key } of FEATURE_TOGGLES) {
            const input = document.getElementById(id);
            if (!input) {
                continue;
            }
            input.addEventListener('change', () => {
                if (key === FEATURE_NOTIFICATIONS_KEY) {
                    syncNotificationToggles(input.checked);
                }
                storage.set({ [key]: input.checked }).catch(console.error);
            });
        }

        if (
            darkMediaQuery &&
            typeof darkMediaQuery.addEventListener === 'function'
        ) {
            darkMediaQuery.addEventListener('change', () => {
                if (currentThemeMode === 'system') {
                    applyThemeMode('system');
                }
            });
        }

        if (browser.permissions) {
            if (browser.permissions.onAdded) {
                browser.permissions.onAdded.addListener(() => {
                    refreshPermissionState();
                });
            }
            if (browser.permissions.onRemoved) {
                browser.permissions.onRemoved.addListener(() => {
                    refreshPermissionState();
                });
            }
        }

        if (browser.storage && browser.storage.onChanged) {
            browser.storage.onChanged.addListener((changes) => {
                if (THEME_MODE_KEY in changes) {
                    applyThemeMode(changes[THEME_MODE_KEY].newValue);
                }
                if (CODE_FONT_SIZE_KEY in changes) {
                    renderCodeFontSize(changes[CODE_FONT_SIZE_KEY].newValue);
                }
                if (SUBMIT_TAB_SIZE_KEY in changes) {
                    renderTabSize(changes[SUBMIT_TAB_SIZE_KEY].newValue);
                }
                if (SUBMIT_PROBLEM_CHOOSER_KEY in changes) {
                    renderProblemChooserMode(
                        changes[SUBMIT_PROBLEM_CHOOSER_KEY].newValue,
                    );
                }
                if (FEATURE_NOTIFICATIONS_KEY in changes) {
                    syncNotificationToggles(
                        changes[FEATURE_NOTIFICATIONS_KEY].newValue !== false,
                    );
                }
                for (const { id, key } of FEATURE_TOGGLES) {
                    if (key in changes) {
                        const el = document.getElementById(id);
                        if (el) {
                            el.checked = changes[key].newValue !== false;
                        }
                    }
                }
                if ('contestList' in changes) {
                    renderContestList(changes.contestList.newValue);
                }
                if ('recentSubmissions' in changes) {
                    renderRecentSubmissions(changes.recentSubmissions.newValue);
                }
            });
        }

        refreshPermissionState();
        loadPopupData().catch(console.error);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
