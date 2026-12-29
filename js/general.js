(function () {
    'use strict';

    const cfg = globalThis.SatoriConfig || {};
    const CONTEST_URL_REGEX =
        cfg.CONTEST_URL_REGEX ||
        /^https?:\/\/satori\.tcs\.uj\.edu\.pl\/contest\/(\d+)\//;
    const CHOSEN_LOGO_PRIMARY_KEY =
        cfg.CHOSEN_LOGO_PRIMARY_KEY || 'chosenLogo_primary';
    const CHOSEN_LOGO_SECONDARY_KEY =
        cfg.CHOSEN_LOGO_SECONDARY_KEY || 'chosenLogo_secondary';
    const THEME_MODE_KEY = cfg.THEME_MODE_KEY || 'themeMode';
    const FEATURE_REMOVE_EU_LOGOS_KEY =
        cfg.FEATURE_REMOVE_EU_LOGOS_KEY || 'featureRemoveEuLogos';
    const FEATURE_KEYBOARD_SHORTCUTS_KEY =
        cfg.FEATURE_KEYBOARD_SHORTCUTS_KEY || 'featureKeyboardShortcuts';

    const SETTINGS_DEFAULTS = {
        [CHOSEN_LOGO_PRIMARY_KEY]: 'satoriPremium',
        [CHOSEN_LOGO_SECONDARY_KEY]: 'tcs',
        [THEME_MODE_KEY]: 'system',
        [FEATURE_REMOVE_EU_LOGOS_KEY]: true,
        [FEATURE_KEYBOARD_SHORTCUTS_KEY]: true,
        ...(cfg.DEFAULT_SETTINGS || {}),
    };

    const BANNER_URL = browser.runtime.getURL('images/satori_banner.png');
    const TCS_LOGO_URL = browser.runtime.getURL('images/tcslogo.svg');
    const ALT_TCS_LOGO_URL = browser.runtime.getURL('images/alttcslogo.png');

    const storage = browser.storage.sync || browser.storage.local;

    const PRIMARY_LOGO_URLS = {
        satoriPremium: BANNER_URL,
        tcs: TCS_LOGO_URL,
        alternative: ALT_TCS_LOGO_URL,
    };

    const darkMediaQuery =
        typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;

    let currentThemeMode = SETTINGS_DEFAULTS[THEME_MODE_KEY];
    let keyboardShortcutsEnabled =
        SETTINGS_DEFAULTS[FEATURE_KEYBOARD_SHORTCUTS_KEY] !== false;
    let pendingG = false;
    let pendingGTimer = null;

    function resolveIsDark(mode) {
        if (mode === 'dark') {
            return true;
        }
        if (mode === 'light') {
            return false;
        }
        return Boolean(darkMediaQuery && darkMediaQuery.matches);
    }

    function applyThemeMode(mode) {
        currentThemeMode =
            mode === 'dark' || mode === 'light' || mode === 'system'
                ? mode
                : 'system';
        document.documentElement.classList.toggle(
            'se-dark-mode',
            resolveIsDark(currentThemeMode),
        );
    }

    /** Change the website logo to our custom version. */
    function modifyLogo(chosenPrimary) {
        const newLogoUrl = PRIMARY_LOGO_URLS[chosenPrimary] || BANNER_URL;
        const logos = document.querySelectorAll(
            'img[src="/files/satori_banner.png"]',
        );
        for (const img of logos) {
            img.setAttribute('src', newLogoUrl);
        }
    }

    /** Set the tab order for the form fields (if present on current page). */
    function setTabIndex() {
        const fields = document.querySelectorAll(
            'div#content form input, div#content form select, div#content form button',
        );
        fields.forEach((field, index) => {
            field.setAttribute('tabindex', String(index + 1));
        });
    }

    /** Add our custom SVG TCS logo to the bottom of the sidebar. */
    function addTCSLogo(chosenLogo) {
        if (chosenLogo === 'none') {
            return;
        }
        const navigationPanel = document.getElementById('navigationPanel');
        if (
            !navigationPanel ||
            document.getElementById('satoriEnhancementsTCSLogo')
        ) {
            return;
        }
        const url =
            chosenLogo === 'alternative' ? ALT_TCS_LOGO_URL : TCS_LOGO_URL;
        const logo = document.createElement('img');
        logo.setAttribute('src', url);
        logo.setAttribute('alt', 'TCS logo');

        const container = document.createElement('div');
        container.id = 'satoriEnhancementsTCSLogo';
        container.appendChild(logo);

        navigationPanel.after(container);
    }

    /** Remove EU logos. */
    function removeLogos() {
        for (const el of document.querySelectorAll('div.logos')) {
            el.remove();
        }
    }

    function isEditableTarget(target) {
        const el =
            target instanceof Element
                ? target
                : target && target.parentElement
                  ? target.parentElement
                  : null;
        if (!el) {
            return false;
        }
        if (el.isContentEditable) {
            return true;
        }
        return Boolean(
            el.closest(
                'input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
            ),
        );
    }

    function clearPendingG() {
        pendingG = false;
        if (pendingGTimer !== null) {
            clearTimeout(pendingGTimer);
            pendingGTimer = null;
        }
    }

    function openContestSwitcher() {
        const ev = new CustomEvent('se:open-contest-dialog', {
            cancelable: true,
        });
        const notHandled = document.dispatchEvent(ev);
        if (notHandled) {
            document.location.assign('/contest/select');
        }
    }

    function buildKeyComboCell(keys) {
        const td = document.createElement('td');
        keys.forEach((part, idx) => {
            if (idx > 0) {
                td.appendChild(document.createTextNode(part.sep || ' '));
            }
            const kbd = document.createElement('kbd');
            kbd.textContent = part.key;
            td.appendChild(kbd);
        });
        return td;
    }

    function getOrCreateShortcutsDialog() {
        const existing = document.getElementById('se-shortcuts-dialog');
        if (existing) {
            return existing;
        }

        const dialog = document.createElement('dialog');
        dialog.id = 'se-shortcuts-dialog';
        dialog.setAttribute('aria-labelledby', 'se-shortcuts-title');

        const header = document.createElement('div');
        header.className = 'se-shortcuts-header';

        const title = document.createElement('h3');
        title.id = 'se-shortcuts-title';
        title.textContent = 'Keyboard shortcuts';

        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'se-shortcuts-close';
        closeBtn.setAttribute('aria-label', 'Close');
        closeBtn.textContent = '×';
        closeBtn.addEventListener('click', () => dialog.close());

        header.appendChild(title);
        header.appendChild(closeBtn);

        const table = document.createElement('table');
        table.className = 'se-shortcuts-table';
        const tbody = document.createElement('tbody');

        const shortcuts = [
            {
                keys: [
                    { key: 'Alt' },
                    { sep: ' + ', key: 'Shift' },
                    { sep: ' + ', key: 'C' },
                ],
                desc: 'Open contest switcher (or go to Contest Select)',
            },
            {
                keys: [{ key: 'g' }, { sep: ' then ', key: 'c' }],
                desc: 'Open contest switcher (or go to Contest Select)',
            },
            {
                keys: [{ key: 'g' }, { sep: ' then ', key: 'p' }],
                desc: 'Go to Problems (in current contest)',
            },
            {
                keys: [{ key: 'g' }, { sep: ' then ', key: 's' }],
                desc: 'Go to Submit (in current contest)',
            },
            {
                keys: [{ key: 'g' }, { sep: ' then ', key: 'r' }],
                desc: 'Go to Results (in current contest)',
            },
            {
                keys: [{ key: '?' }],
                desc: 'Show / hide this keyboard shortcuts dialog',
            },
            {
                keys: [{ key: 'Esc' }],
                desc: 'Close open dialog',
            },
        ];

        for (const item of shortcuts) {
            const tr = document.createElement('tr');
            const keyTd = buildKeyComboCell(item.keys);
            const descTd = document.createElement('td');
            descTd.textContent = item.desc;
            tr.appendChild(keyTd);
            tr.appendChild(descTd);
            tbody.appendChild(tr);
        }

        table.appendChild(tbody);
        dialog.appendChild(header);
        dialog.appendChild(table);

        dialog.addEventListener('click', (event) => {
            if (event.target === dialog) {
                dialog.close();
            }
        });

        document.body.appendChild(dialog);
        return dialog;
    }

    function toggleShortcutsDialog() {
        const dialog = getOrCreateShortcutsDialog();
        if (dialog.open) {
            dialog.close();
        } else if (typeof dialog.showModal === 'function') {
            dialog.showModal();
        } else {
            dialog.show();
        }
    }

    function handleKeydown(event) {
        if (!keyboardShortcutsEnabled) {
            return;
        }
        if (event.ctrlKey || event.metaKey) {
            clearPendingG();
            return;
        }
        if (isEditableTarget(event.target)) {
            clearPendingG();
            return;
        }

        // Alt+Shift+C -> open contest dialog / contest select
        if (
            event.altKey &&
            event.shiftKey &&
            (event.code === 'KeyC' || event.key.toLowerCase() === 'c')
        ) {
            clearPendingG();
            event.preventDefault();
            openContestSwitcher();
            return;
        }

        if (event.altKey) {
            clearPendingG();
            return;
        }

        // '?' -> toggle shortcuts help dialog
        if (event.key === '?') {
            clearPendingG();
            event.preventDefault();
            toggleShortcutsDialog();
            return;
        }

        const key = event.key.toLowerCase();

        if (pendingG) {
            clearPendingG();
            if (event.shiftKey) {
                return;
            }
            if (key === 'c') {
                event.preventDefault();
                openContestSwitcher();
                return;
            }
            const targetMap = {
                p: 'problems',
                s: 'submit',
                r: 'results',
            };
            const targetPage = targetMap[key];
            if (targetPage) {
                const match = CONTEST_URL_REGEX.exec(document.location.href);
                if (match) {
                    event.preventDefault();
                    document.location.assign(
                        `/contest/${match[1]}/${targetPage}`,
                    );
                }
            }
            return;
        }

        if (!event.shiftKey && key === 'g') {
            pendingG = true;
            pendingGTimer = setTimeout(clearPendingG, 1000);
        }
    }

    async function init() {
        setTabIndex();

        let settings = SETTINGS_DEFAULTS;
        try {
            settings = await storage.get({
                [CHOSEN_LOGO_PRIMARY_KEY]:
                    SETTINGS_DEFAULTS[CHOSEN_LOGO_PRIMARY_KEY],
                [CHOSEN_LOGO_SECONDARY_KEY]:
                    SETTINGS_DEFAULTS[CHOSEN_LOGO_SECONDARY_KEY],
                [THEME_MODE_KEY]: SETTINGS_DEFAULTS[THEME_MODE_KEY],
                [FEATURE_REMOVE_EU_LOGOS_KEY]:
                    SETTINGS_DEFAULTS[FEATURE_REMOVE_EU_LOGOS_KEY],
                [FEATURE_KEYBOARD_SHORTCUTS_KEY]:
                    SETTINGS_DEFAULTS[FEATURE_KEYBOARD_SHORTCUTS_KEY],
            });
        } catch (error) {
            console.error('Failed to load settings:', error);
        }

        applyThemeMode(settings[THEME_MODE_KEY]);
        modifyLogo(settings[CHOSEN_LOGO_PRIMARY_KEY]);
        addTCSLogo(settings[CHOSEN_LOGO_SECONDARY_KEY]);

        if (settings[FEATURE_REMOVE_EU_LOGOS_KEY] !== false) {
            removeLogos();
        }

        keyboardShortcutsEnabled =
            settings[FEATURE_KEYBOARD_SHORTCUTS_KEY] !== false;
    }

    if (darkMediaQuery) {
        darkMediaQuery.addEventListener('change', () => {
            if (currentThemeMode === 'system') {
                applyThemeMode('system');
            }
        });
    }

    if (browser.storage && browser.storage.onChanged) {
        browser.storage.onChanged.addListener((changes) => {
            if (THEME_MODE_KEY in changes) {
                applyThemeMode(changes[THEME_MODE_KEY].newValue);
            }
            if (FEATURE_KEYBOARD_SHORTCUTS_KEY in changes) {
                keyboardShortcutsEnabled =
                    changes[FEATURE_KEYBOARD_SHORTCUTS_KEY].newValue !== false;
                if (!keyboardShortcutsEnabled) {
                    clearPendingG();
                    const dialog = document.getElementById(
                        'se-shortcuts-dialog',
                    );
                    if (dialog && dialog.open) {
                        dialog.close();
                    }
                }
            }
        });
    }

    document.addEventListener('keydown', handleKeydown);
    init().catch(console.error);
})();
