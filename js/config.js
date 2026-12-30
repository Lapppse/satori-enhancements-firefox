(function (root) {
    'use strict';

    if (root.SatoriConfig) {
        return;
    }

    const SATORI_URL = 'satori.tcs.uj.edu.pl/';
    const SATORI_URL_HTTP = 'http://' + SATORI_URL;
    const SATORI_URL_HTTPS = 'https://' + SATORI_URL;
    const SATORI_HOST = 'satori.tcs.uj.edu.pl';
    const SATORI_ORIGIN_PATTERN = 'https://satori.tcs.uj.edu.pl/*';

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
    const CODE_FONT_SIZE_KEY = 'codeFontSize';
    const CODE_FONT_SIZE_DEFAULT = 13;
    const CODE_FONT_SIZE_MIN = 10;
    const CODE_FONT_SIZE_MAX = 24;
    const SUBMIT_QUICK_EXTENSIONS_KEY = 'submitQuickExtensions';
    const SUBMIT_TAB_SIZE_KEY = 'submitTabSize';
    const SUBMIT_TAB_SIZE_DEFAULT = 4;
    const VALID_SUBMIT_TAB_SIZES = Object.freeze([2, 4]);
    const SUBMIT_PROBLEM_CHOOSER_KEY = 'submitProblemChooser';
    const SUBMIT_PROBLEM_CHOOSER_DEFAULT = 'custom';
    const VALID_SUBMIT_PROBLEM_CHOOSERS = Object.freeze(['custom', 'native']);

    const FEATURE_REMOVE_EU_LOGOS_KEY = 'featureRemoveEuLogos';
    const FEATURE_LAST_CONTEST_REDIRECT_KEY = 'featureLastContestRedirect';
    const FEATURE_NOTIFICATIONS_KEY = 'featureNotifications';
    const FEATURE_RANKING_ENHANCER_KEY = 'featureRankingEnhancer';
    const FEATURE_PROBLEM_SIDEBAR_KEY = 'featureProblemSidebar';
    const FEATURE_KEYBOARD_SHORTCUTS_KEY = 'featureKeyboardShortcuts';

    const DEFAULT_SETTINGS = Object.freeze({
        [CHOSEN_LOGO_PRIMARY_KEY]: 'satoriPremium',
        [CHOSEN_LOGO_SECONDARY_KEY]: 'tcs',
        [HIGHLIGHT_JS_STYLE_KEY]: 'atom-one-light',
        [HIGHLIGHT_JS_STYLE_DARK_KEY]: 'atom-one-dark',
        [KEEP_SIGNED_IN_DURATION_KEY]: 'none',
        [THEME_MODE_KEY]: 'system',
        [CODE_FONT_SIZE_KEY]: CODE_FONT_SIZE_DEFAULT,
        [SUBMIT_QUICK_EXTENSIONS_KEY]: 'c, cpp, py, asm, sql, java, rs, go',
        [SUBMIT_TAB_SIZE_KEY]: SUBMIT_TAB_SIZE_DEFAULT,
        [SUBMIT_PROBLEM_CHOOSER_KEY]: SUBMIT_PROBLEM_CHOOSER_DEFAULT,
        [FEATURE_REMOVE_EU_LOGOS_KEY]: true,
        [FEATURE_LAST_CONTEST_REDIRECT_KEY]: true,
        [FEATURE_NOTIFICATIONS_KEY]: true,
        [FEATURE_RANKING_ENHANCER_KEY]: true,
        [FEATURE_PROBLEM_SIDEBAR_KEY]: true,
        [FEATURE_KEYBOARD_SHORTCUTS_KEY]: true,
    });

    const THEME_MODES = Object.freeze([
        'system',
        'light',
        'dark',
        'gruvbox-light',
        'gruvbox-dark',
    ]);

    const HIGHLIGHT_JS_STYLES = Object.freeze([
        'agate',
        'atom-one-dark',
        'atom-one-light',
        'color-brewer',
        'darcula',
        'gruvbox-dark',
        'gruvbox-light',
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
        SATORI_ORIGIN_PATTERN,
        CONTEST_URL_REGEX,
        PROBLEM_URL_REGEX,
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        HIGHLIGHT_JS_STYLE_KEY,
        HIGHLIGHT_JS_STYLE_DARK_KEY,
        KEEP_SIGNED_IN_DURATION_KEY,
        THEME_MODE_KEY,
        CODE_FONT_SIZE_KEY,
        CODE_FONT_SIZE_DEFAULT,
        CODE_FONT_SIZE_MIN,
        CODE_FONT_SIZE_MAX,
        SUBMIT_QUICK_EXTENSIONS_KEY,
        SUBMIT_TAB_SIZE_KEY,
        SUBMIT_TAB_SIZE_DEFAULT,
        VALID_SUBMIT_TAB_SIZES,
        SUBMIT_PROBLEM_CHOOSER_KEY,
        SUBMIT_PROBLEM_CHOOSER_DEFAULT,
        VALID_SUBMIT_PROBLEM_CHOOSERS,
        FEATURE_REMOVE_EU_LOGOS_KEY,
        FEATURE_LAST_CONTEST_REDIRECT_KEY,
        FEATURE_NOTIFICATIONS_KEY,
        FEATURE_RANKING_ENHANCER_KEY,
        FEATURE_PROBLEM_SIDEBAR_KEY,
        FEATURE_KEYBOARD_SHORTCUTS_KEY,
        DEFAULT_SETTINGS,
        THEME_MODES,
        HIGHLIGHT_JS_STYLES,
    });

    root.SatoriConfig = config;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = config;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
