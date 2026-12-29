(function (root) {
    'use strict';

    if (root.SatoriConfig) {
        return;
    }

    const SATORI_URL = 'satori.tcs.uj.edu.pl/';
    const SATORI_URL_HTTP = 'http://' + SATORI_URL;
    const SATORI_URL_HTTPS = 'https://' + SATORI_URL;
    const SATORI_HOST = 'satori.tcs.uj.edu.pl';

    const CONTEST_URL_REGEX =
        /^https?:\/\/satori\.tcs\.uj\.edu\.pl\/contest\/(\d+)\//;
    const PROBLEM_URL_REGEX =
        /^https?:\/\/satori\.tcs\.uj\.edu\.pl\/contest\/(\d+)\/problems\/(\d+)/;

    const CHOSEN_LOGO_PRIMARY_KEY = 'chosenLogo_primary';
    const CHOSEN_LOGO_SECONDARY_KEY = 'chosenLogo_secondary';
    const HIGHLIGHT_JS_STYLE_KEY = 'highlightJsStyle';
    const HIGHLIGHT_JS_STYLE_DARK_KEY = 'highlightJsStyleDark';
    const KEEP_SIGNED_IN_DURATION_KEY = 'keepSignedInDuration';
    const THEME_MODE_KEY = 'themeMode';
    const FEATURE_LAST_CONTEST_REDIRECT_KEY = 'featureLastContestRedirect';
    const FEATURE_NOTIFICATIONS_KEY = 'featureNotifications';

    const DEFAULT_SETTINGS = Object.freeze({
        [CHOSEN_LOGO_PRIMARY_KEY]: 'satoriPremium',
        [CHOSEN_LOGO_SECONDARY_KEY]: 'tcs',
        [HIGHLIGHT_JS_STYLE_KEY]: 'atom-one-light',
        [HIGHLIGHT_JS_STYLE_DARK_KEY]: 'atom-one-dark',
        [KEEP_SIGNED_IN_DURATION_KEY]: 'none',
        [THEME_MODE_KEY]: 'system',
        [FEATURE_LAST_CONTEST_REDIRECT_KEY]: true,
        [FEATURE_NOTIFICATIONS_KEY]: true,
    });

    const HIGHLIGHT_JS_STYLES = Object.freeze([
        'agate',
        'atom-one-dark',
        'atom-one-light',
        'color-brewer',
        'darcula',
        'idea',
        'mono-blue',
        'monokai-sublime',
        'qtcreator_dark',
        'qtcreator_light',
        'railscasts',
        'rainbow',
        'solarized-dark',
        'solarized-light',
        'tomorrow',
        'vs',
        'vs2015',
        'zenburn',
    ]);

    const config = Object.freeze({
        SATORI_URL,
        SATORI_URL_HTTP,
        SATORI_URL_HTTPS,
        SATORI_HOST,
        CONTEST_URL_REGEX,
        PROBLEM_URL_REGEX,
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        HIGHLIGHT_JS_STYLE_KEY,
        HIGHLIGHT_JS_STYLE_DARK_KEY,
        KEEP_SIGNED_IN_DURATION_KEY,
        THEME_MODE_KEY,
        FEATURE_LAST_CONTEST_REDIRECT_KEY,
        FEATURE_NOTIFICATIONS_KEY,
        DEFAULT_SETTINGS,
        HIGHLIGHT_JS_STYLES,
    });

    root.SatoriConfig = config;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = config;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
