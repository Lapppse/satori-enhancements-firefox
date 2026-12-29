(function (root) {
    'use strict';

    if (root.SatoriCommon) {
        return;
    }

    const config =
        root.SatoriConfig ||
        (typeof require === 'function' ? require('./config.js') : null);

    function getExtBrowser() {
        if (typeof browser !== 'undefined' && browser) {
            return browser;
        }
        return root.browser || null;
    }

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

    function getContestID(url) {
        if (typeof url !== 'string') {
            return null;
        }
        const match = config.CONTEST_URL_REGEX.exec(url);
        return match ? match[1] : null;
    }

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

    function isSafeSatoriHref(href) {
        if (typeof href !== 'string') {
            return false;
        }
        const trimmed = href.trim();
        if (trimmed === '') {
            return false;
        }
        if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
            return true;
        }
        try {
            const parsed = new URL(trimmed);
            return (
                (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
                parsed.hostname === config.SATORI_HOST
            );
        } catch {
            return false;
        }
    }

    function parseHtmlDocument(htmlText) {
        const parser = new DOMParser();
        return parser.parseFromString(String(htmlText ?? ''), 'text/html');
    }

    function parseProblemListFromDocument(doc) {
        const result = {};
        if (!doc || typeof doc.querySelectorAll !== 'function') {
            return result;
        }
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
                };
            }
        }
        return result;
    }

    function parseProblemList(htmlText) {
        return parseProblemListFromDocument(parseHtmlDocument(htmlText));
    }

    const DISALLOWED_TAGS = new Set([
        'SCRIPT',
        'IFRAME',
        'OBJECT',
        'EMBED',
        'STYLE',
        'LINK',
        'BASE',
        'FORM',
        'META',
    ]);

    function sanitizeElementTree(rootElement) {
        if (!rootElement || typeof rootElement.querySelectorAll !== 'function') {
            return;
        }
        const elements = [rootElement, ...rootElement.querySelectorAll('*')];
        for (const el of elements) {
            if (DISALLOWED_TAGS.has(el.tagName)) {
                el.remove();
                continue;
            }
            if (el.attributes) {
                for (const attr of Array.from(el.attributes)) {
                    const name = attr.name.toLowerCase();
                    if (name.startsWith('on') || name === 'srcdoc') {
                        el.removeAttribute(attr.name);
                    } else if (
                        (name === 'href' || name === 'src') &&
                        !isSafeSatoriHref(attr.value)
                    ) {
                        el.removeAttribute(attr.name);
                    }
                }
            }
        }
    }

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
            const problem = problems[code];
            if (!problem) {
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
        getSettings,
        getContestID,
        getContestAndProblemID,
        isSafeSatoriHref,
        parseHtmlDocument,
        parseProblemListFromDocument,
        parseProblemList,
        
        
        sanitizeElementTree,
        insertProblemLinks,
    });

    root.SatoriCommon = common;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = common;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
