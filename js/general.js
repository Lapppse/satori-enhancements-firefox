(function () {
    'use strict';

    const {
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        THEME_MODE_KEY,
        DEFAULT_SETTINGS,
    } = globalThis.SatoriConfig;

    const BANNER_URL = browser.runtime.getURL('images/satori_banner.png');
    const TCS_LOGO_URL = browser.runtime.getURL('images/tcslogo.svg');
    const ALT_TCS_LOGO_URL = browser.runtime.getURL('images/alttcslogo.png');

    const storage = browser.storage.sync || browser.storage.local;
    const darkMediaQuery =
        typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;
    let currentThemeMode = DEFAULT_SETTINGS[THEME_MODE_KEY];

    const PRIMARY_LOGO_URLS = {
        satoriPremium: BANNER_URL,
        tcs: TCS_LOGO_URL,
        alternative: ALT_TCS_LOGO_URL,
    };

    function applyThemeMode(mode) {
        currentThemeMode =
            mode === 'dark' || mode === 'light' || mode === 'system'
                ? mode
                : 'system';
        const isDark =
            currentThemeMode === 'dark' ||
            (currentThemeMode === 'system' && Boolean(darkMediaQuery?.matches));
        document.documentElement.classList.toggle('se-dark-mode', isDark);
    }

    async function modifyLogo() {
        const response = await storage.get({
            [CHOSEN_LOGO_PRIMARY_KEY]:
                DEFAULT_SETTINGS[CHOSEN_LOGO_PRIMARY_KEY],
        });
        const newLogoUrl =
            PRIMARY_LOGO_URLS[response[CHOSEN_LOGO_PRIMARY_KEY]] || BANNER_URL;
        const logos = document.querySelectorAll(
            'img[src="/files/satori_banner.png"]',
        );
        for (const img of logos) {
            img.setAttribute('src', newLogoUrl);
        }
    }

    function setTabIndex() {
        const fields = document.querySelectorAll(
            'div#content form input, div#content form select, div#content form button',
        );
        fields.forEach((field, index) => {
            field.setAttribute('tabindex', String(index + 1));
        });
    }

    async function addTCSLogo() {
        const response = await storage.get({
            [CHOSEN_LOGO_SECONDARY_KEY]:
                DEFAULT_SETTINGS[CHOSEN_LOGO_SECONDARY_KEY],
        });
        const chosenLogo = response[CHOSEN_LOGO_SECONDARY_KEY];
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

    function removeLogos() {
        for (const el of document.querySelectorAll('div.logos')) {
            el.remove();
        }
    }

    async function initTheme() {
        const response = await storage.get({
            [THEME_MODE_KEY]: DEFAULT_SETTINGS[THEME_MODE_KEY],
        });
        applyThemeMode(response[THEME_MODE_KEY]);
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
        });
    }

    initTheme().catch(console.error);
    modifyLogo().catch(console.error);
    addTCSLogo().catch(console.error);
    removeLogos();
    setTabIndex();
})();
