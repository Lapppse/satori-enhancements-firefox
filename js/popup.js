(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const {
        SATORI_HOST,
        SATORI_ORIGIN_PATTERN,
        SATORI_URL_HTTPS,
        THEME_MODE_KEY,
        THEME_MODES,
        FEATURE_NOTIFICATIONS_KEY,
        DEFAULT_SETTINGS,
    } = config;
    const {
        getSettings,
        isSafeSatoriHref,
        classifyStatus,
        applyThemeClasses,
    } = common;

    const storage = browser.storage.sync || browser.storage.local;
    const localStorage = browser.storage.local;
    const HOST_PERMISSION = { origins: [SATORI_ORIGIN_PATTERN] };
    const VALID_THEMES = new Set(THEME_MODES);

    const darkMediaQuery =
        typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;

    let currentThemeMode = DEFAULT_SETTINGS[THEME_MODE_KEY];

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

    async function loadPopupData() {
        const [settings, localContestsData, recentData] = await Promise.all([
            getSettings({
                [THEME_MODE_KEY]: DEFAULT_SETTINGS[THEME_MODE_KEY],
                [FEATURE_NOTIFICATIONS_KEY]:
                    DEFAULT_SETTINGS[FEATURE_NOTIFICATIONS_KEY],
            }),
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

        applyThemeMode(settings[THEME_MODE_KEY]);
        const notifToggle = document.getElementById(
            'popup-notifications-toggle',
        );
        if (notifToggle) {
            notifToggle.checked = settings[FEATURE_NOTIFICATIONS_KEY] !== false;
        }
        renderContestList(contestList);
        renderRecentSubmissions(recentData?.recentSubmissions);
    }

    function init() {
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

        const themeButtons = document.querySelectorAll(
            '#theme-toggle .segment-btn',
        );
        for (const btn of themeButtons) {
            btn.addEventListener('click', () => {
                const mode = btn.dataset.theme;
                if (!VALID_THEMES.has(mode)) {
                    return;
                }
                applyThemeMode(mode);
                storage.set({ [THEME_MODE_KEY]: mode }).catch(console.error);
            });
        }

        const notifToggle = document.getElementById(
            'popup-notifications-toggle',
        );
        if (notifToggle) {
            notifToggle.addEventListener('change', () => {
                storage
                    .set({ [FEATURE_NOTIFICATIONS_KEY]: notifToggle.checked })
                    .catch(console.error);
            });
        }

        if (darkMediaQuery && typeof darkMediaQuery.addEventListener === 'function') {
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
                if (FEATURE_NOTIFICATIONS_KEY in changes) {
                    const toggle = document.getElementById(
                        'popup-notifications-toggle',
                    );
                    if (toggle) {
                        toggle.checked =
                            changes[FEATURE_NOTIFICATIONS_KEY].newValue !==
                            false;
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
