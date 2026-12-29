'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');

function walkFiles(dir, extFilter) {
    const results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...walkFiles(fullPath, extFilter));
        } else if (!extFilter || extFilter.includes(path.extname(entry.name))) {
            results.push(fullPath);
        }
    }
    return results.sort();
}

function globMatches(pattern) {
    const dir = path.dirname(pattern);
    const base = path.basename(pattern);
    const regex = new RegExp(
        '^' + base.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$',
    );
    const absDir = path.join(ROOT, dir);
    if (!fs.existsSync(absDir)) {
        return [];
    }
    return fs
        .readdirSync(absDir)
        .filter((name) => regex.test(name))
        .map((name) => path.join(dir, name));
}

describe('manifest.json and extension assets', () => {
    const manifestPath = path.join(ROOT, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    it('declares valid Firefox MV3 metadata and privacy settings', () => {
        assert.equal(manifest.manifest_version, 3);
        assert.match(manifest.version, /^\d+\.\d+\.\d+$/);

        const gecko = manifest.browser_specific_settings?.gecko;
        assert.ok(gecko, 'gecko settings must be defined');
        assert.equal(gecko.strict_min_version, '128.0');
        assert.deepEqual(gecko.data_collection_permissions, {
            required: ['none'],
        });

        assert.equal(manifest.options_ui?.page, 'options.html');
        assert.equal(manifest.action?.default_popup, 'popup.html');
        assert.equal(
            (manifest.permissions || []).includes('cookies'),
            false,
            'cookies must be an optional permission, not required at install',
        );
        assert.deepEqual(manifest.optional_permissions, ['cookies']);
        assert.deepEqual(manifest.host_permissions, [
            'https://satori.tcs.uj.edu.pl/*',
        ]);
        for (const war of manifest.web_accessible_resources || []) {
            for (const pattern of war.matches || []) {
                assert.ok(
                    pattern.startsWith('https://satori.tcs.uj.edu.pl/'),
                    `web_accessible_resources match must be HTTPS-only: ${pattern}`,
                );
            }
        }
        for (const cs of manifest.content_scripts || []) {
            for (const pattern of [
                ...(cs.matches || []),
                ...(cs.exclude_matches || []),
            ]) {
                assert.ok(
                    pattern.startsWith('https://satori.tcs.uj.edu.pl/'),
                    `content_scripts pattern must be HTTPS-only: ${pattern}`,
                );
            }
        }
        assert.ok(
            Array.isArray(manifest.background?.scripts) &&
                manifest.background.scripts.includes('js/background.js'),
            'background.scripts must include js/background.js',
        );
    });

    it('references only files that exist on disk', () => {
        const referenced = new Set();

        for (const p of Object.values(manifest.icons || {})) {
            referenced.add(p);
        }
        for (const p of Object.values(manifest.action?.default_icon || {})) {
            referenced.add(p);
        }
        if (manifest.action?.default_popup) {
            referenced.add(manifest.action.default_popup);
        }
        if (manifest.options_ui?.page) {
            referenced.add(manifest.options_ui.page);
        }
        for (const p of manifest.background?.scripts || []) {
            referenced.add(p);
        }
        for (const cs of manifest.content_scripts || []) {
            for (const p of cs.js || []) {
                referenced.add(p);
            }
            for (const p of cs.css || []) {
                referenced.add(p);
            }
        }

        for (const relPath of referenced) {
            const fullPath = path.join(ROOT, relPath);
            assert.ok(
                fs.existsSync(fullPath),
                `Manifest referenced file is missing: ${relPath}`,
            );
        }

        for (const war of manifest.web_accessible_resources || []) {
            for (const pattern of war.resources || []) {
                const matched = globMatches(pattern);
                assert.ok(
                    matched.length > 0,
                    `web_accessible_resources pattern matched no files: ${pattern}`,
                );
            }
        }
    });

    it('bundles CSS files for every highlight.js theme listed in SatoriConfig', () => {
        const config = require(path.join(ROOT, 'js/config.js'));
        for (const style of config.HIGHLIGHT_JS_STYLES) {
            const cssPath = path.join(ROOT, 'css/hjsstyles', `${style}.css`);
            assert.ok(
                fs.existsSync(cssPath),
                `Missing highlight theme stylesheet: css/hjsstyles/${style}.css`,
            );
        }
    });

    it('HTML pages reference only existing local assets and contain no inline scripts or handlers', () => {
        for (const htmlFile of ['options.html', 'popup.html']) {
            const html = fs.readFileSync(path.join(ROOT, htmlFile), 'utf8');

            // Local src / href attributes (excluding https://satori.tcs.uj.edu.pl links)
            const attrRegex = /\b(?:src|href)="([^"]+)"/g;
            let match;
            while ((match = attrRegex.exec(html)) !== null) {
                const target = match[1];
                if (/^https?:\/\//i.test(target)) {
                    const parsed = new URL(target);
                    assert.equal(
                        parsed.hostname,
                        'satori.tcs.uj.edu.pl',
                        `Unexpected external URL in ${htmlFile}: ${target}`,
                    );
                    continue;
                }
                const absPath = path.join(ROOT, target);
                assert.ok(
                    fs.existsSync(absPath),
                    `Missing asset referenced in ${htmlFile}: ${target}`,
                );
            }

            // No inline <script> blocks without src
            const scriptTagRegex = /<script\b([^>]*)>/gi;
            while ((match = scriptTagRegex.exec(html)) !== null) {
                assert.match(
                    match[1],
                    /\bsrc="/,
                    `Inline <script> found in ${htmlFile}`,
                );
            }

            // No inline on* event handler attributes
            assert.doesNotMatch(
                html,
                /\son[a-z]+\s*=/i,
                `Inline event handler found in ${htmlFile}`,
            );
        }
    });
});

describe('extension security and runtime hygiene', () => {
    const jsFiles = walkFiles(path.join(ROOT, 'js'), ['.js']);
    const cssFiles = walkFiles(path.join(ROOT, 'css'), ['.css']);
    const htmlFiles = ['options.html', 'popup.html'].map((f) =>
        path.join(ROOT, f),
    );

    it('contains zero forbidden APIs or legacy Chrome/jQuery calls across js/ and HTML', () => {
        const forbidden = [
            { name: 'chrome.* API', regex: /\bchrome\./ },
            { name: 'innerHTML', regex: /\.innerHTML\b/ },
            { name: 'outerHTML', regex: /\.outerHTML\b/ },
            { name: 'insertAdjacentHTML', regex: /\.insertAdjacentHTML\s*\(/ },
            { name: 'document.write', regex: /\bdocument\.write\b/ },
            { name: 'eval()', regex: /\beval\s*\(/ },
            { name: 'new Function', regex: /\bnew\s+Function\b/ },
            { name: 'jQuery', regex: /\bjQuery\b|\$\s*\(/ },
            { name: 'browser-polyfill', regex: /browser-polyfill/ },
        ];

        for (const filePath of [...jsFiles, ...htmlFiles]) {
            const rel = path.relative(ROOT, filePath);
            const content = fs.readFileSync(filePath, 'utf8');
            for (const rule of forbidden) {
                assert.doesNotMatch(
                    content,
                    rule.regex,
                    `Forbidden pattern (${rule.name}) found in ${rel}`,
                );
            }
        }
    });

    it('contains zero third-party URLs across extension JS, CSS, and HTML', () => {
        const urlRegex = /https?:\/\/([a-zA-Z0-9.-]+)/g;
        const allowedHosts = new Set(['satori.tcs.uj.edu.pl']);
        const allowedNamespacePrefix = 'http://www.w3.org/1999/xhtml';

        for (const filePath of [...jsFiles, ...cssFiles, ...htmlFiles]) {
            const rel = path.relative(ROOT, filePath);
            const content = fs.readFileSync(filePath, 'utf8');
            let match;
            while ((match = urlRegex.exec(content)) !== null) {
                if (
                    content
                        .slice(match.index)
                        .startsWith(allowedNamespacePrefix)
                ) {
                    continue;
                }
                const host = match[1].toLowerCase();
                assert.ok(
                    allowedHosts.has(host),
                    `Unexpected third-party URL host "${host}" in ${rel}`,
                );
            }
        }
    });

    it('supports repeated execution of config.js, common.js, and highlighter.js in one VM realm', () => {
        const context = vm.createContext({
            console,
            URL,
            Set,
            WeakMap,
            Object,
            Array,
            Number,
            String,
            Boolean,
            Math,
            Date,
            RegExp,
            setTimeout,
            clearTimeout,
        });
        context.globalThis = context;

        const scripts = ['js/config.js', 'js/common.js', 'js/highlighter.js'];
        const sources = scripts.map((rel) => ({
            rel,
            code: fs.readFileSync(path.join(ROOT, rel), 'utf8'),
        }));

        // Run three times sequentially to simulate overlapping content_scripts
        for (let pass = 0; pass < 3; pass++) {
            for (const { rel, code } of sources) {
                assert.doesNotThrow(
                    () => vm.runInContext(code, context, { filename: rel }),
                    `${rel} threw on execution pass ${pass + 1}`,
                );
            }
        }

        assert.ok(context.SatoriConfig, 'SatoriConfig should be exposed');
        assert.ok(context.SatoriCommon, 'SatoriCommon should be exposed');
        assert.ok(
            context.SatoriHighlighter,
            'SatoriHighlighter should be exposed',
        );
    });

    it('never looks up extension dialogs by global DOM ID (prevents DOM clobbering)', () => {
        for (const rel of ['js/general.js', 'js/contest.js', 'js/results-list.js']) {
            const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            assert.doesNotMatch(
                content,
                /getElementById\s*\(\s*['"](?:se-shortcuts-dialog|contest-select-dialog|se-diff-dialog)['"]\s*\)/,
                `Global dialog ID lookup found in ${rel}`,
            );
        }
    });
});
