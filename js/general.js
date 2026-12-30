(function () {
    'use strict';

    const {
        CONTEST_URL_REGEX,
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        THEME_MODE_KEY,
        CODE_FONT_SIZE_KEY,
        FEATURE_REMOVE_EU_LOGOS_KEY,
        FEATURE_KEYBOARD_SHORTCUTS_KEY,
        DEFAULT_SETTINGS: SETTINGS_DEFAULTS,
    } = globalThis.SatoriConfig;

    const {
        getSettings,
        applyThemeClasses,
        tagStatusCells,
        applyCodeFontSize,
    } = globalThis.SatoriCommon;

    const BANNER_URL = browser.runtime.getURL('images/satori_banner.png');
    const TCS_LOGO_URL = browser.runtime.getURL('images/tcslogo.svg');
    const ALT_TCS_LOGO_URL = browser.runtime.getURL('images/alttcslogo.png');

    const PRIMARY_LOGO_URLS = Object.assign(Object.create(null), {
        satoriPremium: BANNER_URL,
        tcs: TCS_LOGO_URL,
        alternative: ALT_TCS_LOGO_URL,
    });

    const G_SHORTCUT_TARGETS = Object.assign(Object.create(null), {
        p: 'problems',
        s: 'submit',
        r: 'results',
    });

    const darkMediaQuery =
        typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;

    let currentThemeMode = SETTINGS_DEFAULTS[THEME_MODE_KEY];
    let keyboardShortcutsEnabled =
        SETTINGS_DEFAULTS[FEATURE_KEYBOARD_SHORTCUTS_KEY] !== false;
    let pendingG = false;
    let pendingGTimer = null;
    /** @type {HTMLDialogElement | null} */
    let shortcutsDialogEl = null;

    function applyThemeMode(mode) {
        const applied = applyThemeClasses(mode);
        currentThemeMode = applied.mode;
    }

    /** Change the website logo to our custom version. */
    function modifyLogo(chosenPrimary) {
        const isMonochrome =
            chosenPrimary === 'tcs' || chosenPrimary === 'alternative';
        const newLogoUrl = Object.hasOwn(PRIMARY_LOGO_URLS, chosenPrimary)
            ? PRIMARY_LOGO_URLS[chosenPrimary]
            : BANNER_URL;
        const logos = document.querySelectorAll(
            'img[src="/files/satori_banner.png"], img.se-primary-logo',
        );
        for (const img of logos) {
            img.classList.add('se-primary-logo');
            img.setAttribute('src', newLogoUrl);
            img.classList.toggle('se-primary-logo-monochrome', isMonochrome);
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
        const existing = document.getElementById('satoriEnhancementsTCSLogo');
        if (chosenLogo === 'none') {
            if (existing) {
                existing.remove();
            }
            return;
        }
        const url =
            chosenLogo === 'alternative' ? ALT_TCS_LOGO_URL : TCS_LOGO_URL;
        if (existing) {
            const img = existing.querySelector('img');
            if (img) {
                img.setAttribute('src', url);
            }
            return;
        }
        const navigationPanel = document.getElementById('navigationPanel');
        if (!navigationPanel) {
            return;
        }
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
        if (
            shortcutsDialogEl &&
            shortcutsDialogEl.isConnected &&
            (typeof HTMLDialogElement === 'undefined' ||
                shortcutsDialogEl instanceof HTMLDialogElement)
        ) {
            return shortcutsDialogEl;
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
        shortcutsDialogEl = dialog;
        return dialog;
    }

    function toggleShortcutsDialog() {
        const dialog = getOrCreateShortcutsDialog();
        if (
            typeof HTMLDialogElement !== 'undefined' &&
            !(dialog instanceof HTMLDialogElement)
        ) {
            return;
        }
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
            const targetPage = Object.hasOwn(G_SHORTCUT_TARGETS, key)
                ? G_SHORTCUT_TARGETS[key]
                : undefined;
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
        tagStatusCells(document);

        const settings = await getSettings({
            [CHOSEN_LOGO_PRIMARY_KEY]:
                SETTINGS_DEFAULTS[CHOSEN_LOGO_PRIMARY_KEY],
            [CHOSEN_LOGO_SECONDARY_KEY]:
                SETTINGS_DEFAULTS[CHOSEN_LOGO_SECONDARY_KEY],
            [THEME_MODE_KEY]: SETTINGS_DEFAULTS[THEME_MODE_KEY],
            [CODE_FONT_SIZE_KEY]: SETTINGS_DEFAULTS[CODE_FONT_SIZE_KEY],
            [FEATURE_REMOVE_EU_LOGOS_KEY]:
                SETTINGS_DEFAULTS[FEATURE_REMOVE_EU_LOGOS_KEY],
            [FEATURE_KEYBOARD_SHORTCUTS_KEY]:
                SETTINGS_DEFAULTS[FEATURE_KEYBOARD_SHORTCUTS_KEY],
        });

        applyThemeMode(settings[THEME_MODE_KEY]);
        applyCodeFontSize(settings[CODE_FONT_SIZE_KEY]);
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
            if (CODE_FONT_SIZE_KEY in changes) {
                applyCodeFontSize(changes[CODE_FONT_SIZE_KEY].newValue);
            }
            if (CHOSEN_LOGO_PRIMARY_KEY in changes) {
                modifyLogo(changes[CHOSEN_LOGO_PRIMARY_KEY].newValue);
            }
            if (CHOSEN_LOGO_SECONDARY_KEY in changes) {
                addTCSLogo(changes[CHOSEN_LOGO_SECONDARY_KEY].newValue);
            }
            if (FEATURE_KEYBOARD_SHORTCUTS_KEY in changes) {
                keyboardShortcutsEnabled =
                    changes[FEATURE_KEYBOARD_SHORTCUTS_KEY].newValue !== false;
                if (!keyboardShortcutsEnabled) {
                    clearPendingG();
                    if (
                        shortcutsDialogEl &&
                        shortcutsDialogEl.open &&
                        (typeof HTMLDialogElement === 'undefined' ||
                            shortcutsDialogEl instanceof HTMLDialogElement)
                    ) {
                        shortcutsDialogEl.close();
                    }
                }
            }
        });
    }

    document.addEventListener('keydown', handleKeydown);
    init().catch(console.error);
})();
