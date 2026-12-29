(function () {
    'use strict';

    const {
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        DEFAULT_SETTINGS,
    } = globalThis.SatoriConfig;

    const BANNER_URL = browser.runtime.getURL('images/satori_banner.png');
    const TCS_LOGO_URL = browser.runtime.getURL('images/tcslogo.svg');
    const ALT_TCS_LOGO_URL = browser.runtime.getURL('images/alttcslogo.png');

    const storage = browser.storage.sync || browser.storage.local;

    const PRIMARY_LOGO_URLS = {
        satoriPremium: BANNER_URL,
        tcs: TCS_LOGO_URL,
        alternative: ALT_TCS_LOGO_URL,
    };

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

    modifyLogo().catch(console.error);
    addTCSLogo().catch(console.error);
    removeLogos();
    setTabIndex();
})();
