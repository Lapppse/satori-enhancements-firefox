(function (root) {
    'use strict';

    const config =
        root.SatoriConfig ||
        (typeof require === 'function' ? require('./config.js') : null);
    const common =
        root.SatoriCommon ||
        (typeof require === 'function' ? require('./common.js') : null);

    const SATORI_URL_CONTEST = config.SATORI_URL_HTTPS + 'contest/';
    const SATORI_TAB_QUERY_PATTERN = '*://satori.tcs.uj.edu.pl/*';
    const CONTEST_ID_REGEX = /^\d+$/;
    const VALID_STYLES = new Set(config.HIGHLIGHT_JS_STYLES);
    const REDIRECT_RULE_IDS = [1, 2];

    function createBackground(extBrowser) {
        const storage = extBrowser.storage.sync || extBrowser.storage.local;
        const sessionStorage = extBrowser.storage.session || null;

        const satoriTabs = new Set();
        let satoriTabsInitialized = false;
        const memoryProblemCache = new Map();
        let ruleUpdateQueue = Promise.resolve();

        function isSatoriUrl(url) {
            return (
                typeof url === 'string' &&
                (url.startsWith(config.SATORI_URL_HTTP) ||
                    url.startsWith(config.SATORI_URL_HTTPS))
            );
        }

        function displayStatusNotification(submitID, problemCode, status) {
            return extBrowser.notifications.create({
                type: 'basic',
                title: `Submit ${submitID} (${problemCode}) status`,
                message: `New problem status: ${status}`,
                iconUrl: extBrowser.runtime.getURL('icons/icon48.png'),
            });
        }

        async function getLastContestID() {
            const response = await storage.get('lastContestID');
            const id = response?.lastContestID;
            if (typeof id === 'string' && CONTEST_ID_REGEX.test(id)) {
                return id;
            }
            return null;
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

        function buildRedirectRules(contestID, excludedIds) {
            if (!contestID || !CONTEST_ID_REGEX.test(contestID)) {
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

        function scheduleRedirectRulesUpdate() {
            ruleUpdateQueue = ruleUpdateQueue
                .then(async () => {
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

        async function saveLastContestID(contestID) {
            if (!contestID || !CONTEST_ID_REGEX.test(contestID)) {
                return;
            }
            await storage.set({ lastContestID: contestID });
            await scheduleRedirectRulesUpdate();
        }

        async function modifyContestItemList(listName, contestID, value, add) {
            if (!contestID || typeof listName !== 'string') {
                return;
            }
            const items = await storage.get({ [listName]: {} });
            const list = items[listName] || {};
            const current = Array.isArray(list[contestID])
                ? list[contestID]
                : [];
            const set = new Set(current);
            if (add) {
                set.add(value);
            } else {
                set.delete(value);
            }
            list[contestID] = [...set];
            await storage.set({ [listName]: list });
        }

        async function getContestItemList(listName, contestID) {
            if (!contestID || typeof listName !== 'string') {
                return [];
            }
            const items = await storage.get({ [listName]: {} });
            const list = items[listName] || {};
            return Array.isArray(list[contestID]) ? list[contestID] : [];
        }

        async function injectHighlightJsCss(tab, isDark = false) {
            const styleKey = isDark
                ? config.HIGHLIGHT_JS_STYLE_DARK_KEY
                : config.HIGHLIGHT_JS_STYLE_KEY;
            const defaultStyle = config.DEFAULT_SETTINGS[styleKey];
            const response = await storage.get({ [styleKey]: defaultStyle });
            let style = response[styleKey];
            if (style === 'none') {
                return { enabled: false, style: 'none' };
            }
            if (!VALID_STYLES.has(style)) {
                style = defaultStyle;
            }
            if (tab && typeof tab.id === 'number') {
                await extBrowser.scripting.insertCSS({
                    files: [`css/hjsstyles/${style}.css`],
                    target: { tabId: tab.id },
                });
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
                !cookie ||
                cookie.expirationDate !== undefined ||
                !cookie.value ||
                cookie.storeId === 'firefox-private'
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
                secure: cookie.secure,
                storeId: cookie.storeId,
                value: cookie.value,
                url: cookie.secure
                    ? config.SATORI_URL_HTTPS
                    : config.SATORI_URL_HTTP,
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
                        cookie.expirationDate === undefined &&
                        cookie.value !== ''
                    ) {
                        await updateCookie(cookie);
                    }
                }
            }
        }

        async function saveContestProblemList(contestID, problems) {
            if (!contestID || !CONTEST_ID_REGEX.test(contestID)) {
                return;
            }
            if (!problems || typeof problems !== 'object') {
                return;
            }
            memoryProblemCache.set(contestID, problems);
            if (sessionStorage) {
                await sessionStorage.set({
                    [`problemList:${contestID}`]: problems,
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

        async function getProblemList(contestID) {
            if (!contestID || !CONTEST_ID_REGEX.test(contestID)) {
                return {};
            }
            const cached = await getCachedProblemList(contestID);
            if (cached) {
                return cached;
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
                if (Object.keys(parsed).length > 0) {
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
            await storage.set({ contestList });
        }

        async function getJoinedContestList() {
            const response = await storage.get('contestList');
            return Array.isArray(response?.contestList)
                ? response.contestList
                : [];
        }

        function handleTabUpdated(tabId, _changeInfo, tab) {
            const onSatori = Boolean(tab && isSatoriUrl(tab.url));
            const wasOnSatori = satoriTabs.has(tabId);
            if (onSatori && !wasOnSatori) {
                satoriTabs.add(tabId);
                scheduleRedirectRulesUpdate();
            } else if (!onSatori && wasOnSatori) {
                satoriTabs.delete(tabId);
                scheduleRedirectRulesUpdate();
            }
        }

        function handleTabRemoved(tabId) {
            if (satoriTabs.delete(tabId) || !satoriTabsInitialized) {
                scheduleRedirectRulesUpdate();
            }
        }

        function handleCookieChanged({ removed, cookie }) {
            if (
                !removed &&
                cookie &&
                cookie.domain === config.SATORI_HOST &&
                cookie.name === 'satori_token' &&
                cookie.path === '/' &&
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
            if ('lastContestID' in changes) {
                scheduleRedirectRulesUpdate();
            }
        }

        function handlePermissionsAdded(permissions) {
            const origins = permissions?.origins;
            if (
                !Array.isArray(origins) ||
                origins.some(
                    (origin) =>
                        typeof origin === 'string' &&
                        (origin.includes(config.SATORI_HOST) ||
                            origin === '<all_urls>' ||
                            origin === '*://*/*'),
                )
            ) {
                scheduleRedirectRulesUpdate();
                updateAllExistingCookies().catch(console.error);
            }
        }

        function handleMessage(request, sender) {
            if (!request || typeof request.action !== 'string') {
                return undefined;
            }
            switch (request.action) {
                case 'saveLastContestID': {
                    const contestID =
                        request.contestID || common.getContestID(sender?.url);
                    return saveLastContestID(contestID).then(() => null);
                }
                case 'displayStatusNotification':
                    return displayStatusNotification(
                        request.submitID,
                        request.problemCode,
                        request.problemStatus,
                    ).then(() => null);
                case 'modifyContestItemList':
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
                    return injectHighlightJsCss(sender?.tab, Boolean(request.isDark));
                case 'saveContestProblemList':
                    return saveContestProblemList(
                        request.contestID,
                        request.problems,
                    ).then(() => null);
                case 'getContestProblemList':
                    return getProblemList(request.contestID);
                case 'setJoinedContestList':
                    return saveJoinedContestList(request.contestList).then(
                        () => null,
                    );
                case 'getJoinedContestList':
                    return getJoinedContestList();
                default:
                    console.warn(
                        `Unexpected message action received: '${request.action}'.`,
                    );
                    return undefined;
            }
        }

        function init() {
            extBrowser.action.onClicked.addListener(() => {
                extBrowser.runtime.openOptionsPage();
            });
            extBrowser.tabs.onUpdated.addListener(handleTabUpdated);
            extBrowser.tabs.onRemoved.addListener(handleTabRemoved);
            extBrowser.cookies.onChanged.addListener(handleCookieChanged);
            extBrowser.storage.onChanged.addListener(handleStorageChanged);
            extBrowser.runtime.onMessage.addListener(handleMessage);
            if (extBrowser.permissions && extBrowser.permissions.onAdded) {
                extBrowser.permissions.onAdded.addListener(
                    handlePermissionsAdded,
                );
            }
            if (extBrowser.runtime.onInstalled) {
                extBrowser.runtime.onInstalled.addListener(() => {
                    scheduleRedirectRulesUpdate();
                    updateAllExistingCookies().catch(console.error);
                });
            }
            if (extBrowser.runtime.onStartup) {
                extBrowser.runtime.onStartup.addListener(() => {
                    scheduleRedirectRulesUpdate();
                    updateAllExistingCookies().catch(console.error);
                });
            }
            scheduleRedirectRulesUpdate();
            updateAllExistingCookies().catch(console.error);
        }

        return {
            init,
            buildRedirectRules,
            scheduleRedirectRulesUpdate,
            saveLastContestID,
            modifyContestItemList,
            getContestItemList,
            injectHighlightJsCss,
            updateCookie,
            updateAllExistingCookies,
            saveContestProblemList,
            getProblemList,
            saveJoinedContestList,
            getJoinedContestList,
            handleTabUpdated,
            handleTabRemoved,
            handleCookieChanged,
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
