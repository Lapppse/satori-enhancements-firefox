(function (root) {
    'use strict';

    const config =
        root.SatoriConfig ||
        (typeof require === 'function' ? require('./config.js') : null);
    const common =
        root.SatoriCommon ||
        (typeof require === 'function' ? require('./common.js') : null);

    const SATORI_URL_CONTEST = config.SATORI_URL_HTTPS + 'contest/';
    const SATORI_TAB_QUERY_PATTERN = config.SATORI_ORIGIN_PATTERN;
    const CONTEST_ID_REGEX = /^\d+$/;
    const VALID_STYLES = new Set(config.HIGHLIGHT_JS_STYLES);
    const VALID_ITEM_LISTS = new Set(['hiddenProblems', 'hiddenGroups']);
    const REDIRECT_RULE_IDS = [1, 2];
    const NOTIFICATION_TABS_KEY = 'notificationTabs';
    const INJECTED_CSS_KEY = 'injectedHighlightCss';
    const SUBMIT_DRAFTS_KEY = 'submitDrafts';
    const RESUBMIT_PAYLOADS_KEY = 'resubmitPayloads';
    const MAX_NOTIFICATION_ENTRIES = 50;
    const MAX_DRAFT_CHARS = 512 * 1024;
    const MAX_ITEM_LIST_ENTRIES = 1000;
    const MAX_CONTEST_LIST_ENTRIES = 200;
    const MAX_PROBLEM_LIST_ENTRIES = 500;
    const DISALLOWED_OBJECT_KEYS = new Set([
        '__proto__',
        'constructor',
        'prototype',
    ]);
    const PROBLEM_ID_REGEX = /^\d*$/;

    /**
     * Create background controller bound to a WebExtension `browser` object.
     * Exported for deterministic unit testing as well as immediate execution
     * in Firefox's MV3 event page.
     * @param {typeof browser} extBrowser
     */
    function createBackground(extBrowser) {
        const storage = extBrowser.storage.sync || extBrowser.storage.local;
        const localStorage = extBrowser.storage.local || storage;
        const sessionStorage = extBrowser.storage.session || null;

        /** @type {Set<number>} */
        const satoriTabs = new Set();
        let satoriTabsInitialized = false;
        let cookieListenerRegistered = false;

        /** @type {Map<string, object>} */
        const memoryProblemCache = new Map();

        /** @type {Map<string, { tabId: number|null, windowId: number|null, url: string|null }>} */
        const memoryNotificationTabs = new Map();

        /** @type {Map<number, string>} */
        const memoryInjectedCss = new Map();

        /** @type {Map<string, string>} */
        const memorySubmitDrafts = new Map();

        /** @type {Map<string, { contestID: string, problemID: string, code: string, filename: string }>} */
        const memoryResubmitPayloads = new Map();

        let ruleUpdateQueue = Promise.resolve();
        let itemListQueue = Promise.resolve();
        let notificationTabsQueue = Promise.resolve();
        let submitStateQueue = Promise.resolve();

        function enqueueItemListOp(task) {
            const next = itemListQueue.then(task, task);
            itemListQueue = next.catch(() => {});
            return next;
        }

        function enqueueNotificationTabsOp(task) {
            const next = notificationTabsQueue.then(task, task);
            notificationTabsQueue = next.catch(() => {});
            return next;
        }

        function enqueueSubmitStateOp(task) {
            const next = submitStateQueue.then(task, task);
            submitStateQueue = next.catch(() => {});
            return next;
        }

        function isSatoriUrl(url) {
            return (
                typeof url === 'string' &&
                url.startsWith(config.SATORI_URL_HTTPS)
            );
        }

        function isExtensionPageUrl(url) {
            if (
                typeof url !== 'string' ||
                !extBrowser.runtime ||
                typeof extBrowser.runtime.getURL !== 'function'
            ) {
                return false;
            }
            const prefix = extBrowser.runtime.getURL('');
            return typeof prefix === 'string' && prefix !== '' && url.startsWith(prefix);
        }

        function isTrustedSender(sender) {
            if (!sender || typeof sender !== 'object') {
                return false;
            }
            const expectedId = extBrowser.runtime?.id;
            if (expectedId !== undefined && sender.id !== expectedId) {
                return false;
            }
            return true;
        }

        async function readNotificationTabsMap() {
            if (sessionStorage && typeof sessionStorage.get === 'function') {
                try {
                    const stored = await sessionStorage.get({
                        [NOTIFICATION_TABS_KEY]: {},
                    });
                    const mapObj = stored?.[NOTIFICATION_TABS_KEY];
                    if (mapObj && typeof mapObj === 'object') {
                        return Object.assign({}, mapObj);
                    }
                } catch (error) {
                    console.error('Failed to read notification tabs:', error);
                }
            }
            return Object.fromEntries(memoryNotificationTabs.entries());
        }

        async function writeNotificationTabsMap(mapObj) {
            const entries = Object.entries(mapObj);
            const trimmed =
                entries.length > MAX_NOTIFICATION_ENTRIES
                    ? Object.fromEntries(
                          entries.slice(
                              entries.length - MAX_NOTIFICATION_ENTRIES,
                          ),
                      )
                    : mapObj;

            memoryNotificationTabs.clear();
            for (const [key, value] of Object.entries(trimmed)) {
                memoryNotificationTabs.set(key, value);
            }

            if (sessionStorage && typeof sessionStorage.set === 'function') {
                try {
                    await sessionStorage.set({
                        [NOTIFICATION_TABS_KEY]: trimmed,
                    });
                } catch (error) {
                    console.error('Failed to persist notification tabs:', error);
                }
            }
        }

        async function displayStatusNotification(
            submitID,
            problemCode,
            status,
            sender,
        ) {
            const settings = await storage.get({
                [config.FEATURE_NOTIFICATIONS_KEY]:
                    config.DEFAULT_SETTINGS[config.FEATURE_NOTIFICATIONS_KEY],
            });
            if (settings[config.FEATURE_NOTIFICATIONS_KEY] === false) {
                return null;
            }

            const safeSubmitID = String(submitID ?? '').trim().slice(0, 64);
            const safeProblemCode = String(problemCode ?? '')
                .trim()
                .slice(0, 64);
            const safeStatus = String(status ?? '').trim().slice(0, 64);

            const notificationId = await extBrowser.notifications.create({
                type: 'basic',
                title: `Submit ${safeSubmitID} (${safeProblemCode}) status`,
                message: `New problem status: ${safeStatus}`,
                iconUrl: extBrowser.runtime.getURL('icons/icon48.png'),
            });

            if (typeof notificationId === 'string' && notificationId !== '') {
                const isIncognito = Boolean(sender?.tab?.incognito);
                const rawUrl =
                    !isIncognito &&
                    typeof sender?.url === 'string' &&
                    common.isSafeSatoriHref(sender.url)
                        ? sender.url
                        : null;
                const entry = {
                    tabId:
                        typeof sender?.tab?.id === 'number'
                            ? sender.tab.id
                            : null,
                    windowId:
                        typeof sender?.tab?.windowId === 'number'
                            ? sender.tab.windowId
                            : null,
                    url: rawUrl,
                };
                await enqueueNotificationTabsOp(async () => {
                    const mapObj = await readNotificationTabsMap();
                    mapObj[notificationId] = entry;
                    await writeNotificationTabsMap(mapObj);
                });
            }

            return notificationId;
        }

        function removeNotificationTabEntry(notificationId) {
            if (!notificationId) {
                return Promise.resolve(null);
            }
            return enqueueNotificationTabsOp(async () => {
                const mapObj = await readNotificationTabsMap();
                const entry = mapObj[notificationId] || null;
                if (notificationId in mapObj) {
                    delete mapObj[notificationId];
                    await writeNotificationTabsMap(mapObj);
                }
                return entry;
            });
        }

        async function handleNotificationClicked(notificationId) {
            try {
                const entry = await removeNotificationTabEntry(notificationId);

                if (
                    extBrowser.notifications &&
                    typeof extBrowser.notifications.clear === 'function'
                ) {
                    await extBrowser.notifications
                        .clear(notificationId)
                        .catch(() => {});
                }

                if (!entry) {
                    return;
                }

                let focusedExistingTab = false;
                if (typeof entry.tabId === 'number') {
                    try {
                        const updatedTab = await extBrowser.tabs.update(
                            entry.tabId,
                            { active: true },
                        );
                        const targetWindowId =
                            typeof updatedTab?.windowId === 'number'
                                ? updatedTab.windowId
                                : entry.windowId;
                        if (
                            typeof targetWindowId === 'number' &&
                            extBrowser.windows &&
                            typeof extBrowser.windows.update === 'function'
                        ) {
                            await extBrowser.windows
                                .update(targetWindowId, { focused: true })
                                .catch(() => {});
                        }
                        focusedExistingTab = true;
                    } catch {
                        focusedExistingTab = false;
                    }
                }

                if (
                    !focusedExistingTab &&
                    entry.url &&
                    common.isSafeSatoriHref(entry.url) &&
                    typeof extBrowser.tabs.create === 'function'
                ) {
                    const targetUrl = new URL(
                        entry.url.trim(),
                        config.SATORI_URL_HTTPS,
                    ).href;
                    await extBrowser.tabs.create({ url: targetUrl });
                }
            } catch (error) {
                console.error('Failed to handle notification click:', error);
            }
        }

        function handleNotificationClosed(notificationId) {
            removeNotificationTabEntry(notificationId).catch(console.error);
        }

        async function getLastContestID() {
            const response = await storage.get('lastContestID');
            const id = response?.lastContestID;
            if (typeof id === 'string' && CONTEST_ID_REGEX.test(id)) {
                return id;
            }
            return null;
        }

        async function isLastContestRedirectEnabled() {
            const response = await storage.get({
                [config.FEATURE_LAST_CONTEST_REDIRECT_KEY]:
                    config.DEFAULT_SETTINGS[
                        config.FEATURE_LAST_CONTEST_REDIRECT_KEY
                    ],
            });
            return (
                response[config.FEATURE_LAST_CONTEST_REDIRECT_KEY] !== false
            );
        }

        async function refreshSatoriTabs() {
            satoriTabsInitialized = true;
            try {
                const tabs = await extBrowser.tabs.query({
                    url: SATORI_TAB_QUERY_PATTERN,
                });
                satoriTabs.clear();
                for (const tab of tabs) {
                    if (typeof tab.id === 'number') {
                        satoriTabs.add(tab.id);
                    }
                }
            } catch (error) {
                console.error('Failed to query Satori tabs:', error);
            }
        }

        /**
         * Build declarativeNetRequest session rules for auto-redirecting to
         * the last visited contest. Omits `excludedTabIds` when empty because
         * Firefox rejects empty `excludedTabIds` arrays.
         * @param {string|null} contestID
         * @param {number[]} excludedIds
         */
        function buildRedirectRules(contestID, excludedIds) {
            if (
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return [];
            }
            const redirectUrl = `${SATORI_URL_CONTEST}${contestID}/`;
            return [
                { id: 1, urlFilter: '||satori.tcs.uj.edu.pl/|' },
                { id: 2, urlFilter: '||satori.tcs.uj.edu.pl/news' },
            ].map(({ id, urlFilter }) => {
                const condition = {
                    urlFilter,
                    resourceTypes: ['main_frame'],
                };
                if (excludedIds.length > 0) {
                    condition.excludedTabIds = excludedIds;
                }
                return {
                    id,
                    condition,
                    action: {
                        type: 'redirect',
                        redirect: { url: redirectUrl },
                    },
                };
            });
        }

        function updateLastContestRedirectRules() {
            ruleUpdateQueue = ruleUpdateQueue
                .then(async () => {
                    const enabled = await isLastContestRedirectEnabled();
                    if (!enabled) {
                        await extBrowser.declarativeNetRequest.updateSessionRules(
                            {
                                removeRuleIds: REDIRECT_RULE_IDS,
                                addRules: [],
                            },
                        );
                        return;
                    }
                    await refreshSatoriTabs();
                    const contestID = await getLastContestID();
                    const addRules = buildRedirectRules(contestID, [
                        ...satoriTabs,
                    ]);
                    await extBrowser.declarativeNetRequest.updateSessionRules({
                        removeRuleIds: REDIRECT_RULE_IDS,
                        addRules,
                    });
                })
                .catch((error) => {
                    console.error(
                        'Failed to update last-contest redirect rules:',
                        error,
                    );
                });
            return ruleUpdateQueue;
        }

        const scheduleRedirectRulesUpdate = updateLastContestRedirectRules;

        async function saveLastContestID(contestID) {
            if (
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return;
            }
            await storage.set({ lastContestID: contestID });
            await updateLastContestRedirectRules();
        }

        function modifyContestItemList(listName, contestID, value, add) {
            if (
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID) ||
                typeof listName !== 'string' ||
                !VALID_ITEM_LISTS.has(listName) ||
                typeof value !== 'string'
            ) {
                return Promise.resolve();
            }
            const cleanValue = value.trim().slice(0, 200);
            if (!cleanValue) {
                return Promise.resolve();
            }
            return enqueueItemListOp(async () => {
                const items = await storage.get({ [listName]: {} });
                const list = Object.assign({}, items[listName] || {});
                const current = Array.isArray(list[contestID])
                    ? list[contestID]
                    : [];
                const set = new Set(current);
                if (add) {
                    if (set.size < MAX_ITEM_LIST_ENTRIES) {
                        set.add(cleanValue);
                    }
                } else {
                    set.delete(cleanValue);
                }
                list[contestID] = [...set];
                await storage.set({ [listName]: list });
            });
        }

        async function getContestItemList(listName, contestID) {
            if (
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID) ||
                typeof listName !== 'string' ||
                !VALID_ITEM_LISTS.has(listName)
            ) {
                return [];
            }
            const items = await storage.get({ [listName]: {} });
            const list = items[listName] || {};
            return Array.isArray(list[contestID]) ? list[contestID] : [];
        }

        async function getPreviousInjectedCss(tabId) {
            if (memoryInjectedCss.has(tabId)) {
                return memoryInjectedCss.get(tabId);
            }
            if (sessionStorage && typeof sessionStorage.get === 'function') {
                try {
                    const stored = await sessionStorage.get({
                        [INJECTED_CSS_KEY]: {},
                    });
                    const mapObj = stored?.[INJECTED_CSS_KEY];
                    if (mapObj && typeof mapObj[String(tabId)] === 'string') {
                        memoryInjectedCss.set(tabId, mapObj[String(tabId)]);
                        return mapObj[String(tabId)];
                    }
                } catch {
                    // Ignore session storage errors
                }
            }
            return null;
        }

        async function setPreviousInjectedCss(tabId, cssFile) {
            if (cssFile) {
                memoryInjectedCss.set(tabId, cssFile);
            } else {
                memoryInjectedCss.delete(tabId);
            }
            if (
                sessionStorage &&
                typeof sessionStorage.get === 'function' &&
                typeof sessionStorage.set === 'function'
            ) {
                try {
                    const stored = await sessionStorage.get({
                        [INJECTED_CSS_KEY]: {},
                    });
                    const mapObj = Object.assign(
                        {},
                        stored?.[INJECTED_CSS_KEY] || {},
                    );
                    if (cssFile) {
                        mapObj[String(tabId)] = cssFile;
                    } else {
                        delete mapObj[String(tabId)];
                    }
                    await sessionStorage.set({ [INJECTED_CSS_KEY]: mapObj });
                } catch {
                    // Ignore session storage errors
                }
            }
        }

        async function injectHighlightJsCss(tab, isDark = false) {
            const styleKey = isDark
                ? config.HIGHLIGHT_JS_STYLE_DARK_KEY
                : config.HIGHLIGHT_JS_STYLE_KEY;
            const defaultStyle = config.DEFAULT_SETTINGS[styleKey];
            const response = await storage.get({
                [styleKey]: defaultStyle,
            });
            let style = response[styleKey];
            const hasTabId = Boolean(tab && typeof tab.id === 'number');
            const previousFile = hasTabId
                ? await getPreviousInjectedCss(tab.id)
                : null;

            if (style === 'none') {
                if (
                    hasTabId &&
                    previousFile &&
                    extBrowser.scripting &&
                    typeof extBrowser.scripting.removeCSS === 'function'
                ) {
                    await extBrowser.scripting
                        .removeCSS({
                            files: [previousFile],
                            target: { tabId: tab.id },
                        })
                        .catch(() => {});
                    await setPreviousInjectedCss(tab.id, null);
                }
                return { enabled: false, style: 'none' };
            }

            if (!VALID_STYLES.has(style)) {
                style = defaultStyle;
            }

            const cssFile = `css/hjsstyles/${style}.css`;
            if (hasTabId) {
                await extBrowser.scripting.insertCSS({
                    files: [cssFile],
                    target: { tabId: tab.id },
                });
                if (
                    previousFile &&
                    previousFile !== cssFile &&
                    extBrowser.scripting &&
                    typeof extBrowser.scripting.removeCSS === 'function'
                ) {
                    await extBrowser.scripting
                        .removeCSS({
                            files: [previousFile],
                            target: { tabId: tab.id },
                        })
                        .catch(() => {});
                }
                await setPreviousInjectedCss(tab.id, cssFile);
            }
            return { enabled: true, style };
        }

        async function getKeepSignedInDuration() {
            const response = await storage.get({
                [config.KEEP_SIGNED_IN_DURATION_KEY]:
                    config.DEFAULT_SETTINGS[config.KEEP_SIGNED_IN_DURATION_KEY],
            });
            const duration = response[config.KEEP_SIGNED_IN_DURATION_KEY];
            if (duration === 'none') {
                return null;
            }
            const days = parseInt(duration, 10);
            if (!Number.isFinite(days) || days <= 0) {
                return null;
            }
            return days;
        }

        async function updateCookie(cookie) {
            if (
                !extBrowser.cookies ||
                typeof extBrowser.cookies.set !== 'function'
            ) {
                return;
            }
            if (
                !cookie ||
                cookie.expirationDate !== undefined ||
                !cookie.value ||
                cookie.secure !== true ||
                cookie.storeId === 'firefox-private'
            ) {
                return;
            }
            if (
                cookie.domain &&
                cookie.domain !== config.SATORI_HOST &&
                cookie.domain !== `.${config.SATORI_HOST}`
            ) {
                return;
            }
            const durationDays = await getKeepSignedInDuration();
            if (durationDays === null) {
                return;
            }
            const newCookie = {
                expirationDate:
                    Math.round(Date.now() / 1000) +
                    durationDays * 24 * 60 * 60,
                httpOnly: cookie.httpOnly,
                name: cookie.name,
                path: cookie.path,
                sameSite: cookie.sameSite,
                secure: true,
                storeId: cookie.storeId,
                value: cookie.value,
                url: config.SATORI_URL_HTTPS,
            };
            if (cookie.hostOnly === false && cookie.domain) {
                newCookie.domain = cookie.domain;
            }
            if (cookie.firstPartyDomain) {
                newCookie.firstPartyDomain = cookie.firstPartyDomain;
            }
            if (cookie.partitionKey && typeof cookie.partitionKey === 'object') {
                newCookie.partitionKey = cookie.partitionKey;
            }
            await extBrowser.cookies.set(newCookie);
        }

        async function updateAllExistingCookies() {
            if (
                !extBrowser.cookies ||
                typeof extBrowser.cookies.getAll !== 'function'
            ) {
                return;
            }
            const durationDays = await getKeepSignedInDuration();
            if (durationDays === null) {
                return;
            }

            let storeIds = [undefined];
            if (typeof extBrowser.cookies.getAllCookieStores === 'function') {
                const stores = await extBrowser.cookies.getAllCookieStores();
                if (Array.isArray(stores) && stores.length > 0) {
                    storeIds = stores
                        .map((s) => s.id)
                        .filter((id) => id !== 'firefox-private');
                }
            }

            for (const storeId of storeIds) {
                const query = {
                    domain: config.SATORI_HOST,
                    name: 'satori_token',
                    path: '/',
                };
                if (storeId !== undefined) {
                    query.storeId = storeId;
                }
                const cookies = await extBrowser.cookies.getAll(query);
                for (const cookie of cookies) {
                    if (
                        cookie.hostOnly === true &&
                        cookie.domain === config.SATORI_HOST &&
                        cookie.secure === true &&
                        cookie.expirationDate === undefined &&
                        cookie.value !== ''
                    ) {
                        await updateCookie(cookie);
                    }
                }
            }
        }

        function sanitizeProblemListPayload(problems) {
            if (
                !problems ||
                typeof problems !== 'object' ||
                Array.isArray(problems)
            ) {
                return null;
            }
            const sanitized = {};
            let count = 0;
            for (const [rawCode, entry] of Object.entries(problems)) {
                if (count >= MAX_PROBLEM_LIST_ENTRIES) {
                    break;
                }
                const code = String(rawCode).trim().slice(0, 128);
                if (!code || DISALLOWED_OBJECT_KEYS.has(code)) {
                    continue;
                }
                if (!entry || typeof entry !== 'object') {
                    continue;
                }
                sanitized[code] = {
                    title: String(entry.title ?? '').trim().slice(0, 300),
                    href: common.isSafeSatoriHref(entry.href)
                        ? entry.href.trim().slice(0, 512)
                        : undefined,
                    pdfHref: common.isSafeSatoriHref(entry.pdfHref)
                        ? entry.pdfHref.trim().slice(0, 512)
                        : undefined,
                    submitHref: common.isSafeSatoriHref(entry.submitHref)
                        ? entry.submitHref.trim().slice(0, 512)
                        : undefined,
                    order:
                        typeof entry.order === 'number' &&
                        Number.isInteger(entry.order) &&
                        entry.order >= 0
                            ? entry.order
                            : count,
                };
                count++;
            }
            return sanitized;
        }

        async function saveContestProblemList(contestID, problems) {
            if (
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return;
            }
            const sanitized = sanitizeProblemListPayload(problems);
            if (!sanitized) {
                return;
            }
            memoryProblemCache.set(contestID, sanitized);
            if (sessionStorage) {
                await sessionStorage.set({
                    [`problemList:${contestID}`]: sanitized,
                });
            }
        }

        async function getCachedProblemList(contestID) {
            if (memoryProblemCache.has(contestID)) {
                return memoryProblemCache.get(contestID);
            }
            if (sessionStorage) {
                const key = `problemList:${contestID}`;
                const stored = await sessionStorage.get(key);
                if (stored && stored[key]) {
                    memoryProblemCache.set(contestID, stored[key]);
                    return stored[key];
                }
            }
            return null;
        }

        async function getProblemList(contestID, options = {}) {
            if (
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return {};
            }
            const skipCache = Boolean(options && options.skipCache);
            if (!skipCache) {
                const cached = await getCachedProblemList(contestID);
                if (cached) {
                    return cached;
                }
            }
            try {
                const response = await fetch(
                    `${SATORI_URL_CONTEST}${contestID}/problems`,
                    { credentials: 'include' },
                );
                if (!response.ok) {
                    throw new Error(`HTTP Status ${response.status}`);
                }
                const responseText = await response.text();
                const parsed = common.parseProblemList(responseText);
                if (!skipCache && Object.keys(parsed).length > 0) {
                    await saveContestProblemList(contestID, parsed);
                }
                return parsed;
            } catch (error) {
                console.error('Failed to fetch problem list:', error);
                return {};
            }
        }

        async function saveJoinedContestList(contestList) {
            if (!Array.isArray(contestList)) {
                return;
            }
            const sanitized = [];
            for (const item of contestList) {
                if (sanitized.length >= MAX_CONTEST_LIST_ENTRIES) {
                    break;
                }
                if (
                    !item ||
                    typeof item !== 'object' ||
                    !common.isSafeSatoriHref(item.href)
                ) {
                    continue;
                }
                sanitized.push({
                    href: item.href.trim().slice(0, 512),
                    name: String(item.name ?? '').trim().slice(0, 200),
                    description: String(item.description ?? '')
                        .trim()
                        .slice(0, 500),
                });
            }
            await localStorage.set({ contestList: sanitized });
        }

        async function getJoinedContestList() {
            const localResponse = await localStorage.get('contestList');
            if (
                Array.isArray(localResponse?.contestList) &&
                localResponse.contestList.length > 0
            ) {
                return localResponse.contestList;
            }
            if (storage !== localStorage) {
                const syncResponse = await storage.get('contestList');
                if (
                    Array.isArray(syncResponse?.contestList) &&
                    syncResponse.contestList.length > 0
                ) {
                    return syncResponse.contestList;
                }
            }
            return [];
        }

        function handleTabUpdated(tabId, _changeInfo, tab) {
            const onSatori = Boolean(tab && isSatoriUrl(tab.url));
            const wasOnSatori = satoriTabs.has(tabId);
            if (onSatori && !wasOnSatori) {
                satoriTabs.add(tabId);
                updateLastContestRedirectRules();
            } else if (!onSatori && wasOnSatori) {
                satoriTabs.delete(tabId);
                updateLastContestRedirectRules();
            }
        }

        async function readSessionMap(storageKey, memoryMap) {
            if (sessionStorage && typeof sessionStorage.get === 'function') {
                try {
                    const stored = await sessionStorage.get({
                        [storageKey]: {},
                    });
                    const mapObj = stored?.[storageKey];
                    if (mapObj && typeof mapObj === 'object') {
                        return Object.assign({}, mapObj);
                    }
                } catch (error) {
                    console.error(`Failed to read ${storageKey}:`, error);
                }
            }
            return Object.fromEntries(memoryMap.entries());
        }

        async function writeSessionMap(storageKey, memoryMap, mapObj) {
            memoryMap.clear();
            for (const [key, value] of Object.entries(mapObj)) {
                memoryMap.set(key, value);
            }
            if (sessionStorage && typeof sessionStorage.set === 'function') {
                try {
                    await sessionStorage.set({ [storageKey]: mapObj });
                } catch (error) {
                    console.error(`Failed to persist ${storageKey}:`, error);
                }
            }
        }

        function buildDraftKey(tabId, contestID, problemID) {
            const pid =
                typeof problemID === 'string' &&
                PROBLEM_ID_REGEX.test(problemID.trim())
                    ? problemID.trim()
                    : '';
            return `${tabId}:${contestID}:${pid}`;
        }

        function saveSubmitDraft(tabId, contestID, problemID, code) {
            if (
                typeof tabId !== 'number' ||
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return Promise.resolve();
            }
            const key = buildDraftKey(tabId, contestID, problemID);
            return enqueueSubmitStateOp(async () => {
                const mapObj = await readSessionMap(
                    SUBMIT_DRAFTS_KEY,
                    memorySubmitDrafts,
                );
                if (typeof code !== 'string' || code === '') {
                    delete mapObj[key];
                } else {
                    mapObj[key] = code.slice(0, MAX_DRAFT_CHARS);
                }
                await writeSessionMap(
                    SUBMIT_DRAFTS_KEY,
                    memorySubmitDrafts,
                    mapObj,
                );
            });
        }

        function getSubmitDraft(tabId, contestID, problemID) {
            if (
                typeof tabId !== 'number' ||
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return Promise.resolve('');
            }
            const key = buildDraftKey(tabId, contestID, problemID);
            return enqueueSubmitStateOp(async () => {
                const mapObj = await readSessionMap(
                    SUBMIT_DRAFTS_KEY,
                    memorySubmitDrafts,
                );
                return typeof mapObj[key] === 'string' ? mapObj[key] : '';
            });
        }

        function clearSubmitDraft(tabId, contestID, problemID) {
            if (
                typeof tabId !== 'number' ||
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return Promise.resolve();
            }
            const key = buildDraftKey(tabId, contestID, problemID);
            const fallbackKey = buildDraftKey(tabId, contestID, '');
            return enqueueSubmitStateOp(async () => {
                const mapObj = await readSessionMap(
                    SUBMIT_DRAFTS_KEY,
                    memorySubmitDrafts,
                );
                let changed = false;
                if (key in mapObj) {
                    delete mapObj[key];
                    changed = true;
                }
                if (fallbackKey in mapObj) {
                    delete mapObj[fallbackKey];
                    changed = true;
                }
                if (changed) {
                    await writeSessionMap(
                        SUBMIT_DRAFTS_KEY,
                        memorySubmitDrafts,
                        mapObj,
                    );
                }
            });
        }

        function setResubmitPayload(tabId, payload) {
            if (
                typeof tabId !== 'number' ||
                !payload ||
                typeof payload !== 'object'
            ) {
                return Promise.resolve();
            }
            const contestID = String(payload.contestID ?? '').trim();
            if (!CONTEST_ID_REGEX.test(contestID)) {
                return Promise.resolve();
            }
            if (typeof payload.code !== 'string') {
                return Promise.resolve();
            }
            const rawProblemID = String(payload.problemID ?? '').trim();
            const problemID = PROBLEM_ID_REGEX.test(rawProblemID)
                ? rawProblemID
                : '';
            const filename =
                typeof payload.filename === 'string'
                    ? payload.filename.trim().slice(0, 255)
                    : '';
            const entry = {
                contestID,
                problemID,
                code: payload.code.slice(0, MAX_DRAFT_CHARS),
                filename,
            };
            return enqueueSubmitStateOp(async () => {
                const mapObj = await readSessionMap(
                    RESUBMIT_PAYLOADS_KEY,
                    memoryResubmitPayloads,
                );
                mapObj[String(tabId)] = entry;
                await writeSessionMap(
                    RESUBMIT_PAYLOADS_KEY,
                    memoryResubmitPayloads,
                    mapObj,
                );
            });
        }

        function consumeResubmitPayload(tabId, contestID) {
            if (
                typeof tabId !== 'number' ||
                typeof contestID !== 'string' ||
                !CONTEST_ID_REGEX.test(contestID)
            ) {
                return Promise.resolve(null);
            }
            const key = String(tabId);
            return enqueueSubmitStateOp(async () => {
                const mapObj = await readSessionMap(
                    RESUBMIT_PAYLOADS_KEY,
                    memoryResubmitPayloads,
                );
                const entry = mapObj[key];
                if (!entry || String(entry.contestID) !== contestID) {
                    return null;
                }
                delete mapObj[key];
                await writeSessionMap(
                    RESUBMIT_PAYLOADS_KEY,
                    memoryResubmitPayloads,
                    mapObj,
                );
                return entry;
            });
        }

        function cleanupSubmitStateForTab(tabId) {
            if (typeof tabId !== 'number') {
                return Promise.resolve();
            }
            const draftPrefix = `${tabId}:`;
            const resubmitKey = String(tabId);
            return enqueueSubmitStateOp(async () => {
                const drafts = await readSessionMap(
                    SUBMIT_DRAFTS_KEY,
                    memorySubmitDrafts,
                );
                let draftsChanged = false;
                for (const key of Object.keys(drafts)) {
                    if (key.startsWith(draftPrefix)) {
                        delete drafts[key];
                        draftsChanged = true;
                    }
                }
                if (draftsChanged) {
                    await writeSessionMap(
                        SUBMIT_DRAFTS_KEY,
                        memorySubmitDrafts,
                        drafts,
                    );
                }

                const payloads = await readSessionMap(
                    RESUBMIT_PAYLOADS_KEY,
                    memoryResubmitPayloads,
                );
                if (resubmitKey in payloads) {
                    delete payloads[resubmitKey];
                    await writeSessionMap(
                        RESUBMIT_PAYLOADS_KEY,
                        memoryResubmitPayloads,
                        payloads,
                    );
                }
            });
        }

        function handleTabRemoved(tabId) {
            if (memoryInjectedCss.has(tabId)) {
                setPreviousInjectedCss(tabId, null).catch(() => {});
            }
            cleanupSubmitStateForTab(tabId).catch(() => {});
            if (satoriTabs.delete(tabId) || !satoriTabsInitialized) {
                updateLastContestRedirectRules();
            }
        }

        function handleCookieChanged({ removed, cookie }) {
            if (
                !removed &&
                cookie &&
                cookie.hostOnly === true &&
                cookie.domain === config.SATORI_HOST &&
                cookie.name === 'satori_token' &&
                cookie.path === '/' &&
                cookie.secure === true &&
                cookie.storeId !== 'firefox-private' &&
                cookie.expirationDate === undefined &&
                cookie.value !== ''
            ) {
                updateCookie(cookie).catch(console.error);
            }
        }

        function handleStorageChanged(changes) {
            if (config.KEEP_SIGNED_IN_DURATION_KEY in changes) {
                updateAllExistingCookies().catch(console.error);
            }
            if (
                'lastContestID' in changes ||
                config.FEATURE_LAST_CONTEST_REDIRECT_KEY in changes
            ) {
                updateLastContestRedirectRules();
            }
        }

        function registerCookieListener() {
            if (
                cookieListenerRegistered ||
                !extBrowser.cookies ||
                !extBrowser.cookies.onChanged ||
                typeof extBrowser.cookies.onChanged.addListener !== 'function'
            ) {
                return false;
            }
            extBrowser.cookies.onChanged.addListener(handleCookieChanged);
            cookieListenerRegistered = true;
            return true;
        }

        function handlePermissionsAdded(permissions) {
            const origins = permissions?.origins;
            const perms = permissions?.permissions;
            const satoriOriginAdded =
                Array.isArray(origins) &&
                origins.some(
                    (origin) =>
                        typeof origin === 'string' &&
                        (origin.includes(config.SATORI_HOST) ||
                            origin === '<all_urls>' ||
                            origin === '*://*/*'),
                );
            const cookiesGranted =
                Array.isArray(perms) && perms.includes('cookies');

            if (cookiesGranted) {
                registerCookieListener();
                updateAllExistingCookies().catch(console.error);
            }
            if (
                satoriOriginAdded ||
                (!Array.isArray(origins) && !Array.isArray(perms))
            ) {
                registerCookieListener();
                updateLastContestRedirectRules();
                updateAllExistingCookies().catch(console.error);
            }
        }

        function handleMessage(request, sender) {
            if (
                !request ||
                typeof request.action !== 'string' ||
                !isTrustedSender(sender)
            ) {
                return undefined;
            }
            const senderFromSatori = isSatoriUrl(sender?.url);
            const senderFromExtPage = isExtensionPageUrl(sender?.url);
            if (
                request.action === 'getJoinedContestList'
                    ? !senderFromSatori && !senderFromExtPage
                    : !senderFromSatori
            ) {
                return undefined;
            }
            const isIncognito = Boolean(sender?.tab?.incognito);
            switch (request.action) {
                case 'saveLastContestID': {
                    if (isIncognito) {
                        return Promise.resolve(null);
                    }
                    const contestID =
                        request.contestID || common.getContestID(sender?.url);
                    return saveLastContestID(contestID).then(() => null);
                }
                case 'displayStatusNotification':
                    return displayStatusNotification(
                        request.submitID,
                        request.problemCode,
                        request.problemStatus,
                        sender,
                    ).then(() => null);
                case 'modifyContestItemList':
                    if (isIncognito) {
                        return Promise.resolve(null);
                    }
                    return modifyContestItemList(
                        request.listName,
                        common.getContestID(sender?.url),
                        request.value,
                        Boolean(request.add),
                    ).then(() => null);
                case 'getContestItemList':
                    return getContestItemList(
                        request.listName,
                        common.getContestID(sender?.url),
                    );
                case 'injectHighlightJsCss':
                    return injectHighlightJsCss(
                        sender?.tab,
                        Boolean(request.isDark),
                    );
                case 'saveContestProblemList':
                    if (isIncognito) {
                        return Promise.resolve(null);
                    }
                    return saveContestProblemList(
                        request.contestID,
                        request.problems,
                    ).then(() => null);
                case 'getContestProblemList':
                    return getProblemList(request.contestID, {
                        skipCache: isIncognito,
                    });
                case 'setJoinedContestList':
                    if (isIncognito) {
                        return Promise.resolve(null);
                    }
                    return saveJoinedContestList(request.contestList).then(
                        () => null,
                    );
                case 'getJoinedContestList':
                    return getJoinedContestList();
                case 'saveSubmitDraft':
                    return saveSubmitDraft(
                        sender?.tab?.id,
                        request.contestID || common.getContestID(sender?.url),
                        request.problemID,
                        request.code,
                    ).then(() => null);
                case 'getSubmitDraft':
                    return getSubmitDraft(
                        sender?.tab?.id,
                        request.contestID || common.getContestID(sender?.url),
                        request.problemID,
                    );
                case 'clearSubmitDraft':
                    return clearSubmitDraft(
                        sender?.tab?.id,
                        request.contestID || common.getContestID(sender?.url),
                        request.problemID,
                    ).then(() => null);
                case 'setResubmitPayload':
                    return setResubmitPayload(sender?.tab?.id, {
                        contestID:
                            request.contestID ||
                            common.getContestID(sender?.url),
                        problemID: request.problemID,
                        code: request.code,
                        filename: request.filename,
                    }).then(() => null);
                case 'consumeResubmitPayload':
                    return consumeResubmitPayload(
                        sender?.tab?.id,
                        request.contestID || common.getContestID(sender?.url),
                    );
                default:
                    console.warn(
                        `Unexpected message action received: '${request.action}'.`,
                    );
                    return undefined;
            }
        }

        function init() {
            if (
                extBrowser.notifications &&
                extBrowser.notifications.onClicked
            ) {
                extBrowser.notifications.onClicked.addListener(
                    handleNotificationClicked,
                );
            }
            if (
                extBrowser.notifications &&
                extBrowser.notifications.onClosed
            ) {
                extBrowser.notifications.onClosed.addListener(
                    handleNotificationClosed,
                );
            }
            extBrowser.tabs.onUpdated.addListener(handleTabUpdated);
            extBrowser.tabs.onRemoved.addListener(handleTabRemoved);
            registerCookieListener();
            extBrowser.storage.onChanged.addListener(handleStorageChanged);
            extBrowser.runtime.onMessage.addListener(handleMessage);

            if (extBrowser.permissions && extBrowser.permissions.onAdded) {
                extBrowser.permissions.onAdded.addListener(
                    handlePermissionsAdded,
                );
            }

            if (extBrowser.runtime.onInstalled) {
                extBrowser.runtime.onInstalled.addListener(() => {
                    updateLastContestRedirectRules();
                    updateAllExistingCookies().catch(console.error);
                });
            }
            if (extBrowser.runtime.onStartup) {
                extBrowser.runtime.onStartup.addListener(() => {
                    updateLastContestRedirectRules();
                    updateAllExistingCookies().catch(console.error);
                });
            }

            updateLastContestRedirectRules();
            updateAllExistingCookies().catch(console.error);
        }

        return {
            init,
            buildRedirectRules,
            updateLastContestRedirectRules,
            scheduleRedirectRulesUpdate,
            saveLastContestID,
            displayStatusNotification,
            handleNotificationClicked,
            handleNotificationClosed,
            modifyContestItemList,
            getContestItemList,
            injectHighlightJsCss,
            updateCookie,
            updateAllExistingCookies,
            saveContestProblemList,
            getProblemList,
            saveJoinedContestList,
            getJoinedContestList,
            saveSubmitDraft,
            getSubmitDraft,
            clearSubmitDraft,
            setResubmitPayload,
            consumeResubmitPayload,
            cleanupSubmitStateForTab,
            handleTabUpdated,
            handleTabRemoved,
            handleCookieChanged,
            registerCookieListener,
            handleStorageChanged,
            handlePermissionsAdded,
            handleMessage,
            _satoriTabs: satoriTabs,
        };
    }

    if (typeof browser !== 'undefined' && browser.runtime) {
        const bg = createBackground(browser);
        bg.init();
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { createBackground };
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
