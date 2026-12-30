'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SatoriConfig = require(path.join(ROOT, 'js/config.js'));
const SatoriCommon = require(path.join(ROOT, 'js/common.js'));
const { createBackground } = require(path.join(ROOT, 'js/background.js'));

function createMockStorageArea(initial = {}, delayMs = 0) {
    const store = Object.assign({}, initial);
    const maybeDelay = () =>
        delayMs > 0
            ? new Promise((resolve) => setTimeout(resolve, delayMs))
            : Promise.resolve();

    return {
        _store: store,
        async get(keys) {
            await maybeDelay();
            if (keys == null) {
                return Object.assign({}, store);
            }
            if (typeof keys === 'string') {
                return keys in store ? { [keys]: store[keys] } : {};
            }
            if (Array.isArray(keys)) {
                const out = {};
                for (const k of keys) {
                    if (k in store) {
                        out[k] = store[k];
                    }
                }
                return out;
            }
            const out = {};
            for (const [k, defVal] of Object.entries(keys)) {
                out[k] = k in store ? store[k] : defVal;
            }
            return out;
        },
        async set(items) {
            await maybeDelay();
            Object.assign(store, items);
        },
    };
}

function createMockBrowser(options = {}) {
    const syncStorage = createMockStorageArea(
        options.syncInitial || {},
        options.storageDelayMs || 0,
    );
    const localStorage = createMockStorageArea(
        options.localInitial || {},
        options.storageDelayMs || 0,
    );
    const sessionStorage = createMockStorageArea(
        options.sessionInitial || {},
        options.storageDelayMs || 0,
    );

    const calls = {
        dnrUpdates: [],
        notificationsCreated: [],
        notificationsCleared: [],
        tabsUpdated: [],
        tabsCreated: [],
        windowsUpdated: [],
        cssInserted: [],
        cssRemoved: [],
        cookiesSet: [],
    };

    let nextNotificationId = 1;
    const listeners = {};
    const makeEvent = (name) => ({
        addListener(fn) {
            listeners[name] = fn;
        },
    });

    const extBrowser = {
        _calls: calls,
        _listeners: listeners,
        _sync: syncStorage,
        _local: localStorage,
        _session: sessionStorage,
        storage: {
            sync: syncStorage,
            local: localStorage,
            session: sessionStorage,
            onChanged: makeEvent('storage.onChanged'),
        },
        runtime: {
            id: 'test-extension-id',
            getURL: (p) => `moz-extension://test-uuid/${p}`,
            onMessage: makeEvent('runtime.onMessage'),
            onInstalled: makeEvent('runtime.onInstalled'),
            onStartup: makeEvent('runtime.onStartup'),
        },
        notifications: {
            async create(opts) {
                const id = `notif-${nextNotificationId++}`;
                calls.notificationsCreated.push({ id, opts });
                return id;
            },
            async clear(id) {
                calls.notificationsCleared.push(id);
                return true;
            },
            onClicked: makeEvent('notifications.onClicked'),
            onClosed: makeEvent('notifications.onClosed'),
        },
        tabs: {
            async query() {
                return options.satoriTabs || [];
            },
            async update(tabId, props) {
                calls.tabsUpdated.push({ tabId, props });
                if (options.failTabUpdate) {
                    throw new Error('Tab not found');
                }
                return { id: tabId, windowId: options.tabWindowId ?? 10 };
            },
            async create(props) {
                calls.tabsCreated.push(props);
                return { id: 999, ...props };
            },
            onUpdated: makeEvent('tabs.onUpdated'),
            onRemoved: makeEvent('tabs.onRemoved'),
        },
        windows: {
            async update(windowId, props) {
                calls.windowsUpdated.push({ windowId, props });
            },
        },
        declarativeNetRequest: {
            async updateSessionRules(update) {
                calls.dnrUpdates.push(update);
            },
        },
        scripting: {
            async insertCSS(details) {
                calls.cssInserted.push(details);
            },
            async removeCSS(details) {
                calls.cssRemoved.push(details);
            },
        },
        cookies: {
            async getAllCookieStores() {
                return (
                    options.cookieStores || [
                        { id: 'firefox-default' },
                        { id: 'firefox-private' },
                    ]
                );
            },
            async getAll(query) {
                return (options.cookies || []).filter(
                    (c) => !query.storeId || c.storeId === query.storeId,
                );
            },
            async set(cookie) {
                calls.cookiesSet.push(cookie);
                return cookie;
            },
            onChanged: makeEvent('cookies.onChanged'),
        },
        permissions: {
            onAdded: makeEvent('permissions.onAdded'),
        },
    };

    return extBrowser;
}

describe('SatoriConfig', () => {
    it('exports frozen settings defaults and highlight.js styles', () => {
        assert.ok(Object.isFrozen(SatoriConfig));
        assert.ok(Object.isFrozen(SatoriConfig.DEFAULT_SETTINGS));
        assert.ok(Object.isFrozen(SatoriConfig.HIGHLIGHT_JS_STYLES));
        assert.equal(SatoriConfig.SATORI_HOST, 'satori.tcs.uj.edu.pl');
        assert.equal(
            SatoriConfig.SATORI_ORIGIN_PATTERN,
            'https://satori.tcs.uj.edu.pl/*',
        );
        assert.equal(
            SatoriConfig.DEFAULT_SETTINGS[SatoriConfig.THEME_MODE_KEY],
            'system',
        );
        assert.equal(
            SatoriConfig.DEFAULT_SETTINGS[SatoriConfig.CODE_FONT_SIZE_KEY],
            13,
        );
        assert.equal(
            SatoriConfig.DEFAULT_SETTINGS[SatoriConfig.SUBMIT_TAB_SIZE_KEY],
            4,
        );
        assert.equal(
            SatoriConfig.DEFAULT_SETTINGS[
                SatoriConfig.SUBMIT_PROBLEM_CHOOSER_KEY
            ],
            'custom',
        );
        assert.equal(
            SatoriConfig.DEFAULT_SETTINGS[
                SatoriConfig.HIGHLIGHT_JS_STYLE_DARK_KEY
            ],
            'atom-one-dark',
        );
        assert.equal(
            SatoriConfig.DEFAULT_SETTINGS[
                SatoriConfig.FEATURE_LAST_CONTEST_REDIRECT_KEY
            ],
            true,
        );
        assert.equal(SatoriConfig.HIGHLIGHT_JS_STYLES.length, 20);
        assert.equal(
            SatoriConfig.HIGHLIGHT_JS_STYLES.includes('gruvbox-dark'),
            true,
        );
        assert.equal(
            SatoriConfig.HIGHLIGHT_JS_STYLES.includes('gruvbox-light'),
            true,
        );
        assert.deepEqual(SatoriConfig.THEME_MODES, [
            'system',
            'light',
            'dark',
            'gruvbox-light',
            'gruvbox-dark',
        ]);
    });
});

describe('SatoriCommon', () => {
    it('parses contest and problem IDs safely', () => {
        assert.equal(
            SatoriCommon.getContestID(
                'https://satori.tcs.uj.edu.pl/contest/42/problems',
            ),
            '42',
        );
        assert.equal(
            SatoriCommon.getContestID(
                'http://satori.tcs.uj.edu.pl/contest/7/results/100',
            ),
            '7',
        );
        assert.equal(
            SatoriCommon.getContestID('https://satori.tcs.uj.edu.pl/news'),
            null,
        );
        assert.equal(SatoriCommon.getContestID(null), null);

        assert.deepEqual(
            SatoriCommon.getContestAndProblemID(
                'https://satori.tcs.uj.edu.pl/contest/12/problems/345',
            ),
            { contestID: '12', problemID: '345' },
        );
        assert.equal(
            SatoriCommon.getContestAndProblemID(
                'https://satori.tcs.uj.edu.pl/contest/12/problems',
            ),
            null,
        );
    });

    it('validates safe Satori hrefs and rejects WHATWG URL, downgrade, port, userinfo, and scheme bypasses', () => {
        assert.equal(
            SatoriCommon.isSafeSatoriHref('/contest/1/problems/2'),
            true,
        );
        assert.equal(
            SatoriCommon.isSafeSatoriHref(
                'https://satori.tcs.uj.edu.pl/contest/1/results',
            ),
            true,
        );
        // Plaintext HTTP downgrade must be rejected
        assert.equal(
            SatoriCommon.isSafeSatoriHref('http://satori.tcs.uj.edu.pl/'),
            false,
        );
        assert.equal(
            SatoriCommon.isSafeSatoriHref(
                'http://satori.tcs.uj.edu.pl/contest/1/results',
            ),
            false,
        );
        // WHATWG backslash and control-char protocol-relative bypasses
        assert.equal(SatoriCommon.isSafeSatoriHref('/\\evil.com'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('/\t/evil.com'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('/\n/evil.com'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('/\r/evil.com'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('\u0000/contest/1'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('//evil.com'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('//evil.example/x'), false);
        assert.equal(SatoriCommon.isSafeSatoriHref('///evil.com'), false);
        // Non-default port, userinfo, lookalike host, bare relative path
        assert.equal(
            SatoriCommon.isSafeSatoriHref('https://satori.tcs.uj.edu.pl:8443/'),
            false,
        );
        assert.equal(
            SatoriCommon.isSafeSatoriHref(
                'https://evil.com@satori.tcs.uj.edu.pl/',
            ),
            false,
        );
        assert.equal(
            SatoriCommon.isSafeSatoriHref(
                'https://:pass@satori.tcs.uj.edu.pl/',
            ),
            false,
        );
        assert.equal(
            SatoriCommon.isSafeSatoriHref(
                'https://satori.tcs.uj.edu.pl.evil.com/',
            ),
            false,
        );
        assert.equal(SatoriCommon.isSafeSatoriHref('contest/1/problems'), false);
        // Unsafe schemes and empty inputs
        assert.equal(SatoriCommon.isSafeSatoriHref('javascript:alert(1)'), false);
        assert.equal(
            SatoriCommon.isSafeSatoriHref('data:text/html,<h1>x</h1>'),
            false,
        );
        assert.equal(
            SatoriCommon.isSafeSatoriHref('https://example.com/contest/1'),
            false,
        );
        assert.equal(SatoriCommon.isSafeSatoriHref(''), false);
        assert.equal(SatoriCommon.isSafeSatoriHref(undefined), false);
    });

    it('normalizes Polish and European diacritics for search', () => {
        assert.equal(
            SatoriCommon.normalizeSearchText('Łódź Żółć ĄĆĘŁŃÓŚŹŻ'),
            'lodz zolc acelnoszz',
        );
        assert.equal(
            SatoriCommon.normalizeSearchText('Straße Æther Œuvre Øresund Đ'),
            'strasse aether oeuvre oresund d',
        );
    });

    it('classifies Satori submission statuses consistently', () => {
        assert.equal(SatoriCommon.classifyStatus('QUE'), 'que');
        assert.equal(SatoriCommon.classifyStatus('OK'), 'ok');
        assert.equal(SatoriCommon.classifyStatus('ANS'), 'err');
        assert.equal(SatoriCommon.classifyStatus('100'), 'ok');
        assert.equal(SatoriCommon.classifyStatus('100 / 100'), 'ok');
        assert.equal(SatoriCommon.classifyStatus('12 / 12'), 'ok');
        assert.equal(SatoriCommon.classifyStatus('0.98'), 'ok');
        assert.equal(SatoriCommon.classifyStatus('INT'), 'int');
        assert.equal(SatoriCommon.classifyStatus('TLE'), 'err');
        assert.equal(SatoriCommon.classifyStatus('WA'), 'err');
        assert.equal(SatoriCommon.classifyStatus('EXT'), 'err');
        assert.equal(SatoriCommon.classifyStatus('4 / 10'), 'err');
        assert.equal(SatoriCommon.classifyStatus(''), 'none');
        assert.equal(SatoriCommon.classifyStatus(null), 'none');
    });

    it('resolves dark mode and Satori base URL accurately', async () => {
        assert.equal(SatoriCommon.resolveIsDarkMode('dark'), true);
        assert.equal(SatoriCommon.resolveIsDarkMode('gruvbox-dark'), true);
        assert.equal(SatoriCommon.resolveIsDarkMode('light'), false);
        assert.equal(SatoriCommon.resolveIsDarkMode('gruvbox-light'), false);
        assert.equal(SatoriCommon.resolveIsDarkMode('system'), false);

        // applyThemeClasses sets se-dark-mode and Gruvbox theme classes cleanly
        const classSet = new Set();
        const mockThemeRoot = {
            classList: {
                toggle(cls, force) {
                    if (force) {
                        classSet.add(cls);
                    } else {
                        classSet.delete(cls);
                    }
                },
            },
        };
        assert.deepEqual(
            SatoriCommon.applyThemeClasses('gruvbox-dark', mockThemeRoot),
            { mode: 'gruvbox-dark', isDark: true },
        );
        assert.equal(classSet.has('se-dark-mode'), true);
        assert.equal(classSet.has('se-theme-gruvbox-dark'), true);
        assert.equal(classSet.has('se-theme-gruvbox-light'), false);

        assert.deepEqual(
            SatoriCommon.applyThemeClasses('gruvbox-light', mockThemeRoot),
            { mode: 'gruvbox-light', isDark: false },
        );
        assert.equal(classSet.has('se-dark-mode'), false);
        assert.equal(classSet.has('se-theme-gruvbox-dark'), false);
        assert.equal(classSet.has('se-theme-gruvbox-light'), true);

        // tagStatusCells tags OK/ANS/RTE/TLE/QUE/INT cells and nested descendants for dark-mode contrast
        const makeClassList = () => {
            const set = new Set();
            return {
                _set: set,
                add: (...cls) => cls.forEach((c) => set.add(c)),
                remove: (...cls) => cls.forEach((c) => set.delete(c)),
                contains: (c) => set.has(c),
            };
        };
        const deepSpan = { classList: makeClassList() };
        const childBadge = { classList: makeClassList() };
        const okCell = {
            textContent: 'OK',
            classList: makeClassList(),
            children: [childBadge],
            querySelectorAll(sel) {
                return sel === '*' ? [childBadge, deepSpan] : [];
            },
        };
        const ansCell = {
            textContent: 'ANS',
            classList: makeClassList(),
            children: [],
        };
        const rteCell = {
            textContent: 'RTE',
            classList: makeClassList(),
            children: [],
        };
        const queCell = {
            textContent: 'QUE',
            classList: makeClassList(),
            children: [],
        };
        const mockStatusRoot = {
            querySelectorAll(sel) {
                if (sel === 'table.results td.status') {
                    return [okCell, ansCell, rteCell, queCell];
                }
                return [];
            },
        };
        assert.equal(SatoriCommon.tagStatusCells(mockStatusRoot), 4);
        assert.equal(okCell.classList.contains('se-status-ok'), true);
        assert.equal(childBadge.classList.contains('se-status-ok'), true);
        assert.equal(deepSpan.classList.contains('se-status-ok'), true);
        assert.equal(ansCell.classList.contains('se-status-err'), true);
        assert.equal(rteCell.classList.contains('se-status-err'), true);
        assert.equal(queCell.classList.contains('se-status-que'), true);

        const prevWindow = globalThis.window;
        try {
            globalThis.window = {
                matchMedia: () => ({ matches: true }),
            };
            assert.equal(SatoriCommon.resolveIsDarkMode('system'), true);
            globalThis.window = {
                matchMedia: () => ({ matches: false }),
            };
            assert.equal(SatoriCommon.resolveIsDarkMode('system'), false);
        } finally {
            if (prevWindow === undefined) {
                delete globalThis.window;
            } else {
                globalThis.window = prevWindow;
            }
        }

        assert.equal(
            SatoriCommon.getSatoriBaseUrl({ protocol: 'http:' }),
            SatoriConfig.SATORI_URL_HTTPS,
        );
        assert.equal(
            SatoriCommon.getSatoriBaseUrl({ protocol: 'https:' }),
            SatoriConfig.SATORI_URL_HTTPS,
        );
        assert.equal(
            SatoriCommon.getSatoriBaseUrl(null),
            SatoriConfig.SATORI_URL_HTTPS,
        );

        // Code font size normalization, clamping, and incognito-safe persistence
        assert.equal(SatoriCommon.normalizeCodeFontSize(16), 16);
        assert.equal(SatoriCommon.normalizeCodeFontSize('18'), 18);
        assert.equal(SatoriCommon.normalizeCodeFontSize(4), 10);
        assert.equal(SatoriCommon.normalizeCodeFontSize(99), 24);
        assert.equal(SatoriCommon.normalizeCodeFontSize('bad'), 13);
        assert.equal(SatoriCommon.normalizeCodeFontSize(null), 13);

        const cssProps = {};
        const mockRootEl = {
            style: {
                setProperty(k, v) {
                    cssProps[k] = v;
                },
                getPropertyValue(k) {
                    return cssProps[k] || '';
                },
            },
        };
        assert.equal(SatoriCommon.applyCodeFontSize(15, mockRootEl), 15);
        assert.equal(cssProps['--se-code-font-size'], '15px');

        const mockSync = createMockStorageArea();
        const prevBrowser = globalThis.browser;
        globalThis.browser = { storage: { sync: mockSync } };
        try {
            assert.equal(await SatoriCommon.adjustCodeFontSize(2, mockRootEl), 17);
            assert.equal(cssProps['--se-code-font-size'], '17px');
            assert.equal(mockSync._store[SatoriConfig.CODE_FONT_SIZE_KEY], 17);

            // Private browsing updates live CSS but does not persist to sync storage
            globalThis.browser = {
                extension: { inIncognitoContext: true },
                storage: { sync: mockSync },
            };
            assert.equal(await SatoriCommon.adjustCodeFontSize(2, mockRootEl), 19);
            assert.equal(cssProps['--se-code-font-size'], '19px');
            assert.equal(mockSync._store[SatoriConfig.CODE_FONT_SIZE_KEY], 17);
        } finally {
            if (prevBrowser === undefined) {
                delete globalThis.browser;
            } else {
                globalThis.browser = prevBrowser;
            }
        }
    });

    it('records, deduplicates, and caps recentSubmissions in local storage', async () => {
        const mockLocal = createMockStorageArea();
        const prevBrowser = globalThis.browser;
        globalThis.browser = { storage: { local: mockLocal } };

        try {
            for (let i = 1; i <= 12; i++) {
                await SatoriCommon.recordRecentSubmission({
                    submitID: String(i),
                    contestID: '5',
                    problemCode: `P${i}`,
                    status: 'QUE',
                    url: `https://satori.tcs.uj.edu.pl/contest/5/results/${i}`,
                    timestamp: 1000 + i,
                });
            }

            // Update existing submitID 12 from QUE to OK and reject unsafe URL
            const updated = await SatoriCommon.recordRecentSubmission({
                submitID: '12',
                contestID: '5',
                problemCode: 'P12',
                status: 'OK',
                url: 'javascript:alert(1)',
                timestamp: 2000,
            });

            assert.equal(updated.length, 10);
            assert.equal(updated[0].submitID, '12');
            assert.equal(updated[0].status, 'OK');
            // Retains previous safe URL when new URL is unsafe
            assert.equal(
                updated[0].url,
                'https://satori.tcs.uj.edu.pl/contest/5/results/12',
            );
            assert.equal(updated[updated.length - 1].submitID, '3');

            // In Private Browsing (inIncognitoContext), recordRecentSubmission must not write
            globalThis.browser = {
                extension: { inIncognitoContext: true },
                storage: { local: mockLocal },
            };
            const incognitoResult = await SatoriCommon.recordRecentSubmission({
                submitID: '999',
                contestID: '5',
                problemCode: 'SECRET',
                status: 'OK',
                url: 'https://satori.tcs.uj.edu.pl/contest/5/results/999',
                timestamp: 3000,
            });
            assert.deepEqual(incognitoResult, []);
            assert.equal(
                mockLocal._store.recentSubmissions.some(
                    (s) => s.submitID === '999',
                ),
                false,
            );
        } finally {
            if (prevBrowser === undefined) {
                delete globalThis.browser;
            } else {
                globalThis.browser = prevBrowser;
            }
        }
    });

    it('extracts logged-in username from Satori header DOM patterns', () => {
        const makeMockDoc = ({ textContent, childNodes, profileLinks }) => ({
            querySelector(sel) {
                if (sel !== '#header') {
                    return null;
                }
                return {
                    textContent: textContent || '',
                    childNodes: childNodes || [],
                    querySelectorAll() {
                        return profileLinks || [];
                    },
                };
            },
        });

        // Inline text match (English)
        assert.equal(
            SatoriCommon.getLoggedInUsername(
                makeMockDoc({
                    childNodes: [
                        {
                            nodeType: 3,
                            nodeValue: 'Logged in as Jan Kowalski | Logout',
                        },
                    ],
                }),
            ),
            'Jan Kowalski',
        );

        // Polish label followed by element sibling
        const siblingEl = { nodeType: 1, textContent: 'Anna Nowak' };
        assert.equal(
            SatoriCommon.getLoggedInUsername(
                makeMockDoc({
                    childNodes: [
                        {
                            nodeType: 3,
                            nodeValue: 'Zalogowany jako: ',
                            nextSibling: siblingEl,
                        },
                        siblingEl,
                    ],
                }),
            ),
            'Anna Nowak',
        );

        // Profile link fallback skipping generic labels
        assert.equal(
            SatoriCommon.getLoggedInUsername(
                makeMockDoc({
                    profileLinks: [
                        { textContent: 'Profile' },
                        { textContent: 'pkaczmarek' },
                    ],
                }),
            ),
            'pkaczmarek',
        );

        // Missing header
        assert.equal(
            SatoriCommon.getLoggedInUsername({ querySelector: () => null }),
            null,
        );
    });

    it('sanitizes HTML trees with a strict HTML-only tag and attribute allowlist', () => {
        function createMockElement(tagName, attrs = {}, opts = {}) {
            const attrMap = new Map(Object.entries(attrs));
            const el = {
                tagName: opts.namespaceURI ? tagName : tagName.toUpperCase(),
                localName: tagName.toLowerCase(),
                namespaceURI:
                    opts.namespaceURI ?? 'http://www.w3.org/1999/xhtml',
                parentNode: null,
                children: [],
                removed: false,
                get attributes() {
                    return Array.from(attrMap.entries(), ([name, value]) => ({
                        name,
                        value,
                    }));
                },
                getAttribute(name) {
                    return attrMap.has(name) ? attrMap.get(name) : null;
                },
                removeAttribute(name) {
                    attrMap.delete(name);
                },
                appendChild(child) {
                    child.parentNode = el;
                    el.children.push(child);
                    return child;
                },
                remove() {
                    el.removed = true;
                    if (el.parentNode) {
                        const idx = el.parentNode.children.indexOf(el);
                        if (idx !== -1) {
                            el.parentNode.children.splice(idx, 1);
                        }
                        el.parentNode = null;
                    }
                },
                querySelectorAll(sel) {
                    assert.equal(sel, '*');
                    const out = [];
                    const walk = (node) => {
                        for (const child of node.children) {
                            out.push(child);
                            walk(child);
                        }
                    };
                    walk(el);
                    return out;
                },
            };
            return el;
        }

        const SVG_NS = 'http://www.w3.org/2000/svg';
        const table = createMockElement('table', {
            class: 'results',
            onclick: 'alert(1)',
            style: 'background:url(https://evil.com/leak)',
        });
        const tbody = createMockElement('tbody');
        const tr = createMockElement('tr');
        const td = createMockElement('td', {
            class: 'status',
            colspan: '2',
            rowspan: 'bad',
            style: 'background-image:url(https://evil.com/x)',
            'data-se-raw-code': 'evil',
        });

        // Safe link
        const goodLink = createMockElement('a', {
            class: 'stdlink',
            href: '/contest/1/results/42',
            onclick: 'evil()',
            ping: 'https://evil.com/ping',
        });
        // Unsafe backslash bypass link
        const badHrefLink = createMockElement('a', {
            href: '/\\evil.com',
            'xlink:href': 'javascript:alert(1)',
        });
        // SVG with lowercase style, script, xlink:href, and SMIL set
        const svg = createMockElement('svg', {}, { namespaceURI: SVG_NS });
        const svgStyle = createMockElement('style', {}, { namespaceURI: SVG_NS });
        const svgScript = createMockElement('script', {}, { namespaceURI: SVG_NS });
        const svgA = createMockElement(
            'a',
            { 'xlink:href': 'javascript:alert(1)' },
            { namespaceURI: SVG_NS },
        );
        const smilSet = createMockElement(
            'set',
            { attributeName: 'href', to: 'javascript:alert(1)' },
            { namespaceURI: SVG_NS },
        );
        svgA.appendChild(smilSet);
        svg.appendChild(svgStyle);
        svg.appendChild(svgScript);
        svg.appendChild(svgA);

        // Disallowed HTML tags: button formaction, template, img, iframe
        const button = createMockElement('button', {
            form: 'f',
            formaction: 'javascript:alert(1)',
        });
        const template = createMockElement('template');
        const img = createMockElement('img', {
            src: '/\\evil.com/pixel.png',
            onerror: 'alert(1)',
        });
        const iframe = createMockElement('iframe', {
            srcdoc: '<script>alert(1)</script>',
        });

        td.appendChild(goodLink);
        td.appendChild(badHrefLink);
        td.appendChild(svg);
        td.appendChild(button);
        td.appendChild(template);
        td.appendChild(img);
        td.appendChild(iframe);
        tr.appendChild(td);
        tbody.appendChild(tr);
        table.appendChild(tbody);

        SatoriCommon.sanitizeElementTree(table);

        // Table keeps class only
        assert.equal(table.getAttribute('class'), 'results');
        assert.equal(table.getAttribute('onclick'), null);
        assert.equal(table.getAttribute('style'), null);

        // td keeps class and numeric colspan, strips non-numeric rowspan, style, data-*
        assert.equal(td.getAttribute('class'), 'status');
        assert.equal(td.getAttribute('colspan'), '2');
        assert.equal(td.getAttribute('rowspan'), null);
        assert.equal(td.getAttribute('style'), null);
        assert.equal(td.getAttribute('data-se-raw-code'), null);

        // Safe link keeps class + safe href, strips onclick & ping
        assert.equal(goodLink.getAttribute('class'), 'stdlink');
        assert.equal(goodLink.getAttribute('href'), '/contest/1/results/42');
        assert.equal(goodLink.getAttribute('onclick'), null);
        assert.equal(goodLink.getAttribute('ping'), null);

        // Unsafe link has href and xlink:href stripped
        assert.equal(badHrefLink.getAttribute('href'), null);
        assert.equal(badHrefLink.getAttribute('xlink:href'), null);

        // All dangerous/foreign elements removed
        assert.equal(svg.removed, true);
        assert.equal(svgStyle.removed, true);
        assert.equal(svgScript.removed, true);
        assert.equal(smilSet.removed, true);
        assert.equal(button.removed, true);
        assert.equal(template.removed, true);
        assert.equal(img.removed, true);
        assert.equal(iframe.removed, true);
        assert.deepEqual(td.children, [goodLink, badHrefLink]);
    });

    it('stores raw code in a private WeakMap and ignores forged data-se-raw-code attributes', async () => {
        const copiedValues = [];
        const prevNavigator = Object.getOwnPropertyDescriptor(
            globalThis,
            'navigator',
        );
        Object.defineProperty(globalThis, 'navigator', {
            configurable: true,
            value: {
                clipboard: {
                    async writeText(val) {
                        copiedValues.push(val);
                    },
                },
            },
        });

        try {
            let clickHandler = null;
            const createdElements = [];
            const makeEl = (tag) => {
                const el = {
                    tagName: tag.toUpperCase(),
                    type: '',
                    className: '',
                    textContent: '',
                    classList: {
                        contains: (c) => el.className.split(/\s+/).includes(c),
                        add() {},
                        remove() {},
                    },
                    style: {},
                    children: [],
                    attrs: {},
                    setAttribute(k, v) {
                        el.attrs[k] = v;
                    },
                    appendChild(c) {
                        el.children.push(c);
                        return c;
                    },
                    insertBefore(c) {
                        el.children.unshift(c);
                        return c;
                    },
                    addEventListener(ev, fn) {
                        if (ev === 'click' && tag === 'button') {
                            clickHandler = fn;
                        }
                    },
                };
                createdElements.push(el);
                return el;
            };
            const block = {
                textContent: '1 2 3\n',
                dataset: {
                    seRawCode: 'POISONED_CLIPBOARD_PAYLOAD',
                    seCopyAttached: '1',
                },
                parentElement: null,
                parentNode: {
                    insertBefore() {},
                },
                previousElementSibling: {
                    tagName: 'H4',
                    localName: 'h4',
                    textContent: 'Sample Input:',
                },
            };
            const mockRoot = {
                querySelectorAll: () => [block],
                createElement: makeEl,
            };

            // Forged data-se-raw-code must not be returned by getRawCode
            assert.equal(SatoriCommon.getRawCode(block), undefined);

            // Copy button attaches inside Codeforces-style header bar despite forged data-se-copy-attached
            const buttons = SatoriCommon.addCopyButtonsToCodeBlocks(
                mockRoot,
                '#content pre',
                { defaultLabel: 'Sample' },
            );
            assert.equal(buttons.length, 1);
            const titleEl = createdElements.find(
                (el) => el.className === 'se-code-block-title',
            );
            assert.equal(titleEl?.textContent, 'Sample Input');
            assert.ok(clickHandler);
            clickHandler();
            await new Promise((r) => setTimeout(r, 10));
            assert.deepEqual(copiedValues, ['1 2 3\n']);

            // Table column header detection ("Input" / "Output" / Polish "Wejście")
            const tdCell = { parentElement: null, closest: null };
            const trData = { children: [{}, tdCell] };
            const trHead = {
                children: [{ textContent: 'Wejście' }, { textContent: 'Wyjście:' }],
            };
            const mockTable = {
                querySelector: (sel) => (sel === 'thead tr' ? trHead : null),
            };
            tdCell.parentElement = trData;
            tdCell.closest = (sel) => (sel === 'table' ? mockTable : null);
            const tableBlock = {
                closest: (sel) => (sel === 'td, th' ? tdCell : null),
            };
            assert.equal(
                SatoriCommon.detectCodeBlockLabel(tableBlock, {
                    defaultLabel: 'Sample',
                }),
                'Wyjście',
            );

            // Explicit setRawCode overrides mutated highlighted textContent
            SatoriCommon.setRawCode(block, 'int main() { return 0; }');
            block.textContent = '1 int main() { return 0; }';
            assert.equal(
                SatoriCommon.getRawCode(block),
                'int main() { return 0; }',
            );
            clickHandler();
            await new Promise((r) => setTimeout(r, 10));
            assert.deepEqual(copiedValues, [
                '1 2 3\n',
                'int main() { return 0; }',
            ]);
        } finally {
            if (prevNavigator) {
                Object.defineProperty(globalThis, 'navigator', prevNavigator);
            } else {
                delete globalThis.navigator;
            }
        }
    });

    it('uses prototype-free lookups in parseProblemListFromDocument and insertProblemLinks', async () => {
        const makeRow = (code, title, href) => ({
            querySelectorAll(sel) {
                assert.equal(sel, 'td');
                return [
                    { textContent: code },
                    {
                        textContent: title,
                        querySelector: () => ({
                            getAttribute: () => href,
                        }),
                    },
                    { querySelector: () => null },
                    { querySelector: () => null },
                    { querySelector: () => null },
                ];
            },
        });

        const mockDoc = {
            querySelectorAll(sel) {
                assert.equal(sel, '#content table.results');
                return [
                    {
                        querySelectorAll(rowSel) {
                            assert.equal(rowSel, 'tr');
                            return [
                                { querySelectorAll: () => [] },
                                makeRow('__proto__', 'Proto Problem', '/contest/1/problems/1'),
                                makeRow('constructor', 'Ctor Problem', '/contest/1/problems/2'),
                                makeRow('A', 'Alpha', '/contest/1/problems/3'),
                            ];
                        },
                    },
                ];
            },
        };

        const problems = SatoriCommon.parseProblemListFromDocument(mockDoc);
        assert.equal(Object.getPrototypeOf(problems), null);
        assert.equal(problems.A.title, 'Alpha');
        assert.equal(problems['__proto__'].title, 'Proto Problem');
        assert.equal(problems.constructor.title, 'Ctor Problem');
        assert.equal(problems.toString, undefined);
        assert.equal(({}).title, undefined);

        // insertProblemLinks must not match Object.prototype methods like toString
        const prevDoc = globalThis.document;
        const prevBrowser = globalThis.browser;
        const untouchedCell = {
            textContent: 'toString',
            replaceChildren() {
                throw new Error('Should not overwrite prototype-name cell');
            },
        };
        globalThis.document = {
            location: { href: 'https://satori.tcs.uj.edu.pl/contest/1/results' },
            querySelectorAll: () => [untouchedCell],
            createElement: () => ({ setAttribute() {} }),
        };
        globalThis.browser = {
            runtime: {
                sendMessage: async () => ({ A: { title: 'Alpha', href: '/contest/1/problems/3' } }),
            },
        };
        try {
            await SatoriCommon.insertProblemLinks(true);
            assert.equal(untouchedCell.textContent, 'toString');
        } finally {
            if (prevDoc === undefined) {
                delete globalThis.document;
            } else {
                globalThis.document = prevDoc;
            }
            if (prevBrowser === undefined) {
                delete globalThis.browser;
            } else {
                globalThis.browser = prevBrowser;
            }
        }
    });

    it('preserves problem ordering for numeric+alpha codes and finds Prev/Next/statement by problemID', () => {
        // Numeric code "10" placed after "A" must NOT jump ahead in getOrderedProblems
        const problemMap = Object.create(null);
        problemMap.A = {
            title: 'Alpha',
            href: '/contest/5/problems/101',
            submitHref: '/contest/5/submit?select=101',
            order: 0,
        };
        problemMap['10'] = {
            title: 'Ten',
            href: '/contest/5/problems/202',
            submitHref: '/contest/5/submit?select=202',
            order: 1,
        };
        problemMap.B = {
            title: 'Beta',
            pdfHref: '/view/ProblemMapping/303/statement.pdf',
            submitHref: '/contest/5/submit?select=303',
            order: 2,
        };

        const ordered = SatoriCommon.getOrderedProblems(problemMap);
        assert.deepEqual(
            ordered.map((p) => p.code),
            ['A', '10', 'B'],
        );

        const first = SatoriCommon.findProblemById(problemMap, '101');
        assert.equal(first.entry?.code, 'A');
        assert.equal(first.prev, null);
        assert.equal(first.next?.code, '10');

        const mid = SatoriCommon.findProblemById(problemMap, '202');
        assert.equal(mid.entry?.code, '10');
        assert.equal(mid.prev?.code, 'A');
        assert.equal(mid.next?.code, 'B');

        const last = SatoriCommon.findProblemById(problemMap, '303');
        assert.equal(last.entry?.code, 'B');
        assert.equal(last.prev?.code, '10');
        assert.equal(last.next, null);
        assert.equal(last.entry?.pdfHref, '/view/ProblemMapping/303/statement.pdf');

        assert.equal(SatoriCommon.findProblemById(problemMap, 'bad').entry, null);
    });
});

describe('background.js controller', () => {
    it('handles unpartitioned host-only, partitioned domain, and private cookies safely', async () => {
        const extBrowser = createMockBrowser({
            syncInitial: { [SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY]: '7' },
        });
        const bg = createBackground(extBrowser);

        // Unpartitioned host-only cookie: omit partitionKey, firstPartyDomain, and domain
        await bg.updateCookie({
            name: 'satori_token',
            value: 'tok1',
            domain: 'satori.tcs.uj.edu.pl',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
            hostOnly: true,
            storeId: 'firefox-default',
            firstPartyDomain: '',
            partitionKey: null,
        });
        assert.equal(extBrowser._calls.cookiesSet.length, 1);
        const set1 = extBrowser._calls.cookiesSet[0];
        assert.equal('partitionKey' in set1, false);
        assert.equal('firstPartyDomain' in set1, false);
        assert.equal('domain' in set1, false);
        assert.equal(set1.url, SatoriConfig.SATORI_URL_HTTPS);

        // Non-host-only cookie with FPI + partitionKey object: preserve all three
        await bg.updateCookie({
            name: 'satori_token',
            value: 'tok2',
            domain: '.satori.tcs.uj.edu.pl',
            path: '/',
            secure: true,
            httpOnly: true,
            sameSite: 'lax',
            hostOnly: false,
            storeId: 'firefox-default',
            firstPartyDomain: 'satori.tcs.uj.edu.pl',
            partitionKey: { topLevelSite: 'https://satori.tcs.uj.edu.pl' },
        });
        assert.equal(extBrowser._calls.cookiesSet.length, 2);
        const set2 = extBrowser._calls.cookiesSet[1];
        assert.equal(set2.domain, '.satori.tcs.uj.edu.pl');
        assert.equal(set2.firstPartyDomain, 'satori.tcs.uj.edu.pl');
        assert.deepEqual(set2.partitionKey, {
            topLevelSite: 'https://satori.tcs.uj.edu.pl',
        });

        // Private browsing cookie must be skipped
        await bg.updateCookie({
            name: 'satori_token',
            value: 'secret',
            domain: 'satori.tcs.uj.edu.pl',
            path: '/',
            secure: true,
            storeId: 'firefox-private',
        });
        assert.equal(extBrowser._calls.cookiesSet.length, 2);

        // Non-Secure cookie must NEVER be extended
        await bg.updateCookie({
            name: 'satori_token',
            value: 'plaintext-tok',
            domain: 'satori.tcs.uj.edu.pl',
            path: '/',
            secure: false,
            httpOnly: true,
            hostOnly: true,
            storeId: 'firefox-default',
        });
        assert.equal(extBrowser._calls.cookiesSet.length, 2);

        // Parent-domain cookie must NEVER be extended
        await bg.updateCookie({
            name: 'satori_token',
            value: 'parent-tok',
            domain: '.tcs.uj.edu.pl',
            path: '/',
            secure: true,
            httpOnly: true,
            hostOnly: false,
            storeId: 'firefox-default',
        });
        assert.equal(extBrowser._calls.cookiesSet.length, 2);
    });

    it('rejects non-Secure and parent-domain cookies in updateAllExistingCookies and handleCookieChanged', async () => {
        const extBrowser = createMockBrowser({
            syncInitial: { [SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY]: '30' },
            cookies: [
                {
                    name: 'satori_token',
                    value: 'good-host-secure',
                    domain: 'satori.tcs.uj.edu.pl',
                    path: '/',
                    secure: true,
                    httpOnly: true,
                    hostOnly: true,
                    storeId: 'firefox-default',
                },
                {
                    name: 'satori_token',
                    value: 'bad-non-secure',
                    domain: 'satori.tcs.uj.edu.pl',
                    path: '/',
                    secure: false,
                    httpOnly: true,
                    hostOnly: true,
                    storeId: 'firefox-default',
                },
                {
                    name: 'satori_token',
                    value: 'bad-parent-domain',
                    domain: '.tcs.uj.edu.pl',
                    path: '/',
                    secure: true,
                    httpOnly: true,
                    hostOnly: false,
                    storeId: 'firefox-default',
                },
                {
                    name: 'satori_token',
                    value: 'bad-subdomain-wildcard',
                    domain: '.satori.tcs.uj.edu.pl',
                    path: '/',
                    secure: true,
                    httpOnly: true,
                    hostOnly: false,
                    storeId: 'firefox-default',
                },
            ],
        });
        const bg = createBackground(extBrowser);

        await bg.updateAllExistingCookies();
        assert.equal(extBrowser._calls.cookiesSet.length, 1);
        assert.equal(extBrowser._calls.cookiesSet[0].value, 'good-host-secure');
        assert.equal(extBrowser._calls.cookiesSet[0].secure, true);
        assert.equal(
            extBrowser._calls.cookiesSet[0].url,
            SatoriConfig.SATORI_URL_HTTPS,
        );

        // handleCookieChanged must also reject non-Secure and non-hostOnly cookies
        bg.handleCookieChanged({
            removed: false,
            cookie: {
                name: 'satori_token',
                value: 'non-secure-event',
                domain: 'satori.tcs.uj.edu.pl',
                path: '/',
                secure: false,
                hostOnly: true,
                storeId: 'firefox-default',
            },
        });
        bg.handleCookieChanged({
            removed: false,
            cookie: {
                name: 'satori_token',
                value: 'parent-event',
                domain: '.tcs.uj.edu.pl',
                path: '/',
                secure: true,
                hostOnly: false,
                storeId: 'firefox-default',
            },
        });
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(extBrowser._calls.cookiesSet.length, 1);

        // handleTabUpdated should ignore http:// tabs and track https:// tabs only
        bg.handleTabUpdated(101, {}, { url: 'http://satori.tcs.uj.edu.pl/' });
        assert.equal(bg._satoriTabs.has(101), false);
        bg.handleTabUpdated(102, {}, { url: 'https://satori.tcs.uj.edu.pl/' });
        assert.equal(bg._satoriTabs.has(102), true);
    });

    it('re-runs redirect rules and cookie updates on permissions.onAdded for Satori only', async () => {
        const extBrowser = createMockBrowser({
            syncInitial: {
                lastContestID: '99',
                [SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY]: '30',
            },
            cookies: [
                {
                    name: 'satori_token',
                    value: 'abc',
                    domain: 'satori.tcs.uj.edu.pl',
                    path: '/',
                    secure: true,
                    hostOnly: true,
                    storeId: 'firefox-default',
                    partitionKey: null,
                },
            ],
        });
        const bg = createBackground(extBrowser);

        // Unrelated origin: should do nothing
        bg.handlePermissionsAdded({ origins: ['*://example.com/*'] });
        await new Promise((r) => setTimeout(r, 10));
        assert.equal(extBrowser._calls.dnrUpdates.length, 0);
        assert.equal(extBrowser._calls.cookiesSet.length, 0);

        // Satori origin granted: should update DNR rules and cookies
        bg.handlePermissionsAdded({
            origins: ['https://satori.tcs.uj.edu.pl/*'],
        });
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(extBrowser._calls.dnrUpdates.length, 1);
        assert.equal(extBrowser._calls.dnrUpdates[0].addRules.length, 2);
        assert.equal(extBrowser._calls.cookiesSet.length, 1);
    });

    it('handles clickable notifications, FEATURE_NOTIFICATIONS_KEY, and closed-tab fallback', async () => {
        // Disabled notifications
        const disabledBrowser = createMockBrowser({
            syncInitial: { [SatoriConfig.FEATURE_NOTIFICATIONS_KEY]: false },
        });
        const disabledBg = createBackground(disabledBrowser);
        const skippedId = await disabledBg.displayStatusNotification(
            '10',
            'A',
            'OK',
            { tab: { id: 5, windowId: 2 }, url: 'https://satori.tcs.uj.edu.pl/contest/1/results/10' },
        );
        assert.equal(skippedId, null);
        assert.equal(disabledBrowser._calls.notificationsCreated.length, 0);

        // Enabled notifications: click focuses existing tab + window
        const openBrowser = createMockBrowser({ tabWindowId: 77 });
        const openBg = createBackground(openBrowser);
        const notifId = await openBg.displayStatusNotification('11', 'B', 'OK', {
            tab: { id: 42, windowId: 77 },
            url: 'https://satori.tcs.uj.edu.pl/contest/1/results/11',
        });
        assert.ok(notifId);
        assert.ok(openBrowser._session._store.notificationTabs[notifId]);

        await openBg.handleNotificationClicked(notifId);
        assert.deepEqual(openBrowser._calls.tabsUpdated, [
            { tabId: 42, props: { active: true } },
        ]);
        assert.deepEqual(openBrowser._calls.windowsUpdated, [
            { windowId: 77, props: { focused: true } },
        ]);
        assert.deepEqual(openBrowser._calls.notificationsCleared, [notifId]);
        assert.equal(
            openBrowser._session._store.notificationTabs[notifId],
            undefined,
        );

        // Closed tab fallback: creates new tab with recorded safe URL
        const closedBrowser = createMockBrowser({ failTabUpdate: true });
        const closedBg = createBackground(closedBrowser);
        const notifId2 = await closedBg.displayStatusNotification(
            '12',
            'C',
            'TLE',
            {
                tab: { id: 88, windowId: 1 },
                url: 'https://satori.tcs.uj.edu.pl/contest/1/results/12',
            },
        );
        await closedBg.handleNotificationClicked(notifId2);
        assert.deepEqual(closedBrowser._calls.tabsCreated, [
            { url: 'https://satori.tcs.uj.edu.pl/contest/1/results/12' },
        ]);
    });

    it('injects and swaps light/dark syntax CSS and handles "none" cleanly', async () => {
        const extBrowser = createMockBrowser({
            syncInitial: {
                [SatoriConfig.HIGHLIGHT_JS_STYLE_KEY]: 'idea',
                [SatoriConfig.HIGHLIGHT_JS_STYLE_DARK_KEY]: 'monokai-sublime',
            },
        });
        const bg = createBackground(extBrowser);
        const tab = { id: 55 };

        // Light mode
        const lightRes = await bg.injectHighlightJsCss(tab, false);
        assert.deepEqual(lightRes, { enabled: true, style: 'idea' });
        assert.deepEqual(extBrowser._calls.cssInserted[0], {
            files: ['css/hjsstyles/idea.css'],
            target: { tabId: 55 },
        });

        // Switch to dark mode: inserts dark CSS and removes previous light CSS
        const darkRes = await bg.injectHighlightJsCss(tab, true);
        assert.deepEqual(darkRes, { enabled: true, style: 'monokai-sublime' });
        assert.deepEqual(extBrowser._calls.cssInserted[1], {
            files: ['css/hjsstyles/monokai-sublime.css'],
            target: { tabId: 55 },
        });
        assert.deepEqual(extBrowser._calls.cssRemoved[0], {
            files: ['css/hjsstyles/idea.css'],
            target: { tabId: 55 },
        });

        // Disable highlighter in dark mode: removes previous CSS
        await extBrowser._sync.set({
            [SatoriConfig.HIGHLIGHT_JS_STYLE_DARK_KEY]: 'none',
        });
        const noneRes = await bg.injectHighlightJsCss(tab, true);
        assert.deepEqual(noneRes, { enabled: false, style: 'none' });
        assert.deepEqual(extBrowser._calls.cssRemoved[1], {
            files: ['css/hjsstyles/monokai-sublime.css'],
            target: { tabId: 55 },
        });
    });

    it('respects FEATURE_LAST_CONTEST_REDIRECT_KEY and omits empty excludedTabIds', async () => {
        const extBrowser = createMockBrowser({
            syncInitial: {
                lastContestID: '123',
                [SatoriConfig.FEATURE_LAST_CONTEST_REDIRECT_KEY]: true,
            },
            satoriTabs: [],
        });
        const bg = createBackground(extBrowser);

        await bg.updateLastContestRedirectRules();
        const firstUpdate = extBrowser._calls.dnrUpdates[0];
        assert.deepEqual(firstUpdate.removeRuleIds, [1, 2]);
        assert.equal(firstUpdate.addRules.length, 2);
        assert.equal('excludedTabIds' in firstUpdate.addRules[0].condition, false);

        // Disable feature toggle via storage change
        await extBrowser._sync.set({
            [SatoriConfig.FEATURE_LAST_CONTEST_REDIRECT_KEY]: false,
        });
        bg.handleStorageChanged({
            [SatoriConfig.FEATURE_LAST_CONTEST_REDIRECT_KEY]: {
                oldValue: true,
                newValue: false,
            },
        });
        await bg.updateLastContestRedirectRules();
        const lastUpdate =
            extBrowser._calls.dnrUpdates[extBrowser._calls.dnrUpdates.length - 1];
        assert.deepEqual(lastUpdate.removeRuleIds, [1, 2]);
        assert.deepEqual(lastUpdate.addRules, []);
    });

    it('serializes concurrent modifyContestItemList calls without losing writes', async () => {
        const extBrowser = createMockBrowser({ storageDelayMs: 5 });
        const bg = createBackground(extBrowser);

        const codes = Array.from({ length: 10 }, (_, i) => `P${i}`);
        await Promise.all(
            codes.map((code) =>
                bg.modifyContestItemList('hiddenProblems', '42', code, true),
            ),
        );

        const saved = await bg.getContestItemList('hiddenProblems', '42');
        assert.deepEqual(saved.sort(), [...codes].sort());

        // Concurrent removals + addition
        await Promise.all([
            bg.modifyContestItemList('hiddenProblems', '42', 'P0', false),
            bg.modifyContestItemList('hiddenProblems', '42', 'P1', false),
            bg.modifyContestItemList('hiddenProblems', '42', 'P10', true),
        ]);
        const after = await bg.getContestItemList('hiddenProblems', '42');
        assert.equal(after.includes('P0'), false);
        assert.equal(after.includes('P1'), false);
        assert.equal(after.includes('P10'), true);
        assert.equal(after.length, 9);
    });

    it('isolates submit drafts and resubmit payloads in browser.storage.session and cleans up on tab close', async () => {
        const extBrowser = createMockBrowser();
        const bg = createBackground(extBrowser);
        const sender = {
            id: extBrowser.runtime.id,
            tab: { id: 77 },
            url: 'https://satori.tcs.uj.edu.pl/contest/42/submit',
        };

        // Save, read, and clear submit draft scoped by tab/contest/problem
        await bg.handleMessage(
            {
                action: 'saveSubmitDraft',
                contestID: '42',
                problemID: '101',
                code: 'int main() { return 0; }',
            },
            sender,
        );
        assert.equal(
            await bg.handleMessage(
                { action: 'getSubmitDraft', contestID: '42', problemID: '101' },
                sender,
            ),
            'int main() { return 0; }',
        );
        // Different tab cannot read tab 77's draft
        assert.equal(
            await bg.handleMessage(
                { action: 'getSubmitDraft', contestID: '42', problemID: '101' },
                {
                    id: extBrowser.runtime.id,
                    tab: { id: 88 },
                    url: sender.url,
                },
            ),
            '',
        );

        // Resubmit payload set -> single-consume -> null on second consume
        await bg.handleMessage(
            {
                action: 'setResubmitPayload',
                contestID: '42',
                problemID: '101',
                code: 'print(42)',
                filename: 'sol.py',
            },
            sender,
        );
        // Wrong contest returns null without consuming
        assert.equal(
            await bg.handleMessage(
                { action: 'consumeResubmitPayload', contestID: '99' },
                sender,
            ),
            null,
        );
        const consumed = await bg.handleMessage(
            { action: 'consumeResubmitPayload', contestID: '42' },
            sender,
        );
        assert.deepEqual(consumed, {
            contestID: '42',
            problemID: '101',
            code: 'print(42)',
            filename: 'sol.py',
        });
        assert.equal(
            await bg.handleMessage(
                { action: 'consumeResubmitPayload', contestID: '42' },
                sender,
            ),
            null,
        );

        // Re-save payload & draft, then close tab -> both must be cleaned up
        await bg.handleMessage(
            {
                action: 'setResubmitPayload',
                contestID: '42',
                problemID: '101',
                code: 'secret()',
                filename: 'a.py',
            },
            sender,
        );
        bg.handleTabRemoved(77);
        assert.equal(
            await bg.handleMessage(
                { action: 'getSubmitDraft', contestID: '42', problemID: '101' },
                sender,
            ),
            '',
        );
        assert.equal(
            await bg.handleMessage(
                { action: 'consumeResubmitPayload', contestID: '42' },
                sender,
            ),
            null,
        );
    });

    it('suppresses persistent sync/session writes when sender tab is incognito', async () => {
        const extBrowser = createMockBrowser();
        const bg = createBackground(extBrowser);
        const incognitoSender = {
            id: extBrowser.runtime.id,
            tab: { id: 303, windowId: 9, incognito: true },
            url: 'https://satori.tcs.uj.edu.pl/contest/55/problems',
        };

        await bg.handleMessage(
            { action: 'saveLastContestID', contestID: '55' },
            incognitoSender,
        );
        await bg.handleMessage(
            {
                action: 'modifyContestItemList',
                listName: 'hiddenProblems',
                value: 'P1',
                add: true,
            },
            incognitoSender,
        );
        await bg.handleMessage(
            {
                action: 'setJoinedContestList',
                contestList: [{ href: '/contest/55/', name: 'Private Course' }],
            },
            incognitoSender,
        );
        await bg.handleMessage(
            {
                action: 'saveContestProblemList',
                contestID: '55',
                problems: { A: { title: 'Secret' } },
            },
            incognitoSender,
        );

        assert.equal('lastContestID' in extBrowser._sync._store, false);
        assert.equal('hiddenProblems' in extBrowser._sync._store, false);
        assert.equal('contestList' in extBrowser._sync._store, false);
        assert.equal('problemList:55' in extBrowser._session._store, false);

        // Notification from incognito tab must not persist its URL into shared session storage
        const notifId = await bg.displayStatusNotification(
            '77',
            'A',
            'OK',
            incognitoSender,
        );
        assert.ok(notifId);
        assert.equal(
            extBrowser._session._store.notificationTabs[notifId].url,
            null,
        );
    });

    it('enforces runtime sender checks, listName allowlist, and payload sanitization', async () => {
        const extBrowser = createMockBrowser({
            syncInitial: {
                [SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY]: '30',
            },
        });
        const bg = createBackground(extBrowser);
        const validSender = {
            id: extBrowser.runtime.id,
            tab: { id: 10 },
            url: 'https://satori.tcs.uj.edu.pl/contest/42/problems',
        };

        // Untrusted sender.id rejected
        assert.equal(
            bg.handleMessage(
                { action: 'saveLastContestID', contestID: '42' },
                {
                    id: 'other-extension-id',
                    tab: { id: 10 },
                    url: validSender.url,
                },
            ),
            undefined,
        );
        assert.equal('lastContestID' in extBrowser._sync._store, false);

        // Non-Satori or plaintext HTTP sender.url rejected
        assert.equal(
            bg.handleMessage(
                { action: 'saveLastContestID', contestID: '42' },
                {
                    id: extBrowser.runtime.id,
                    tab: { id: 10 },
                    url: 'http://satori.tcs.uj.edu.pl/contest/42/problems',
                },
            ),
            undefined,
        );
        assert.equal(
            bg.handleMessage(
                { action: 'saveLastContestID', contestID: '42' },
                {
                    id: extBrowser.runtime.id,
                    tab: { id: 10 },
                    url: 'https://evil.example/contest/42/problems',
                },
            ),
            undefined,
        );
        assert.equal('lastContestID' in extBrowser._sync._store, false);

        // Arbitrary listName cannot overwrite unrelated storage.sync keys
        await bg.handleMessage(
            {
                action: 'modifyContestItemList',
                listName: SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY,
                value: '365',
                add: true,
            },
            validSender,
        );
        assert.equal(
            extBrowser._sync._store[SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY],
            '30',
        );
        assert.deepEqual(
            await bg.handleMessage(
                {
                    action: 'getContestItemList',
                    listName: SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY,
                },
                validSender,
            ),
            [],
        );

        // setJoinedContestList strips unsafe hrefs, normalizes fields, and writes to storage.local
        await bg.handleMessage(
            {
                action: 'setJoinedContestList',
                contestList: [
                    { href: '/contest/42/', name: 'Algo', description: 'CS' },
                    { href: '/\\evil.com', name: 'Bad1' },
                    { href: 'http://satori.tcs.uj.edu.pl/contest/1/', name: 'Bad2' },
                    { href: 'javascript:alert(1)', name: 'Bad3' },
                ],
            },
            validSender,
        );
        assert.deepEqual(extBrowser._local._store.contestList, [
            { href: '/contest/42/', name: 'Algo', description: 'CS' },
        ]);
        assert.equal('contestList' in extBrowser._sync._store, false);

        // saveContestProblemList strips unsafe hrefs and prototype keys
        await bg.handleMessage(
            {
                action: 'saveContestProblemList',
                contestID: '42',
                problems: {
                    A: {
                        title: 'Valid',
                        href: '/contest/42/problems/1',
                        pdfHref: '/\\evil.com/p.pdf',
                        submitHref: 'javascript:alert(1)',
                    },
                    constructor: { title: 'Evil' },
                },
            },
            validSender,
        );
        const savedProblems = extBrowser._session._store['problemList:42'];
        assert.deepEqual(savedProblems.A, {
            title: 'Valid',
            href: '/contest/42/problems/1',
            pdfHref: undefined,
            submitHref: undefined,
            order: 0,
        });
        assert.equal(Object.hasOwn(savedProblems, 'constructor'), false);
    });

    it('stores contestList in storage.local with legacy sync fallback and lazily registers optional cookies API', async () => {
        // Legacy sync fallback when local contestList is empty
        const legacyBrowser = createMockBrowser({
            syncInitial: {
                contestList: [
                    { href: '/contest/7/', name: 'Legacy Sync Course' },
                ],
            },
        });
        const legacyBg = createBackground(legacyBrowser);
        assert.deepEqual(await legacyBg.getJoinedContestList(), [
            { href: '/contest/7/', name: 'Legacy Sync Course' },
        ]);
        await legacyBg.saveJoinedContestList([
            { href: '/contest/8/', name: 'Local Course', description: '2026' },
        ]);
        assert.deepEqual(await legacyBg.getJoinedContestList(), [
            { href: '/contest/8/', name: 'Local Course', description: '2026' },
        ]);
        assert.deepEqual(legacyBrowser._local._store.contestList, [
            { href: '/contest/8/', name: 'Local Course', description: '2026' },
        ]);

        // Optional cookies permission: init() must work when browser.cookies is undefined
        const noCookiesBrowser = createMockBrowser({
            syncInitial: { [SatoriConfig.KEEP_SIGNED_IN_DURATION_KEY]: '7' },
        });
        delete noCookiesBrowser.cookies;
        const lazyBg = createBackground(noCookiesBrowser);
        assert.doesNotThrow(() => lazyBg.init());
        await lazyBg.updateAllExistingCookies();

        // Once optional 'cookies' permission is granted, listener registers once and updates cookies
        let onChangedRegistrations = 0;
        const setCookies = [];
        noCookiesBrowser.cookies = {
            async getAllCookieStores() {
                return [{ id: 'firefox-default' }];
            },
            async getAll() {
                return [
                    {
                        name: 'satori_token',
                        value: 'tok-opt',
                        domain: 'satori.tcs.uj.edu.pl',
                        path: '/',
                        secure: true,
                        httpOnly: true,
                        hostOnly: true,
                        storeId: 'firefox-default',
                    },
                ];
            },
            async set(c) {
                setCookies.push(c);
                return c;
            },
            onChanged: {
                addListener() {
                    onChangedRegistrations++;
                },
            },
        };

        lazyBg.handlePermissionsAdded({ permissions: ['cookies'] });
        lazyBg.handlePermissionsAdded({ permissions: ['cookies'] });
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(onChangedRegistrations, 1);
        assert.equal(setCookies.length, 2);
        assert.equal(setCookies[0].value, 'tok-opt');
    });
});
