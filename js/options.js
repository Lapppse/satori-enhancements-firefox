(function () {
    'use strict';

    const {
        SATORI_HOST,
        SATORI_ORIGIN_PATTERN,
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        HIGHLIGHT_JS_STYLE_KEY,
        HIGHLIGHT_JS_STYLE_DARK_KEY,
        KEEP_SIGNED_IN_DURATION_KEY,
        THEME_MODE_KEY,
        CODE_FONT_SIZE_KEY,
        SUBMIT_QUICK_EXTENSIONS_KEY,
        SUBMIT_TAB_SIZE_KEY,
        SUBMIT_TAB_SIZE_DEFAULT,
        SUBMIT_PROBLEM_CHOOSER_KEY,
        SUBMIT_PROBLEM_CHOOSER_DEFAULT,
        FEATURE_REMOVE_EU_LOGOS_KEY,
        FEATURE_LAST_CONTEST_REDIRECT_KEY,
        FEATURE_NOTIFICATIONS_KEY,
        FEATURE_RANKING_ENHANCER_KEY,
        FEATURE_PROBLEM_SIDEBAR_KEY,
        FEATURE_KEYBOARD_SHORTCUTS_KEY,
        DEFAULT_SETTINGS: SETTINGS_DEFAULTS,
        THEME_MODES,
        HIGHLIGHT_JS_STYLES,
    } = globalThis.SatoriConfig;

    const {
        getSettings,
        resolveIsDarkMode,
        applyThemeClasses,
        normalizeCodeFontSize,
        applyCodeFontSize,
    } = globalThis.SatoriCommon;

    const highlighter = globalThis.SatoriHighlighter;
    const storage = browser.storage.sync || browser.storage.local;
    const VALID_STYLES = new Set(HIGHLIGHT_JS_STYLES);
    const VALID_THEME_MODES = new Set(THEME_MODES);
    const HOST_PERMISSION = { origins: [SATORI_ORIGIN_PATTERN] };
    const COOKIES_PERMISSION = { permissions: ['cookies'] };

    const LOGO_KEYS = {
        primary: CHOSEN_LOGO_PRIMARY_KEY,
        secondary: CHOSEN_LOGO_SECONDARY_KEY,
    };

    const FEATURE_TOGGLES = [
        { id: 'featureRemoveEuLogos', key: FEATURE_REMOVE_EU_LOGOS_KEY },
        {
            id: 'featureLastContestRedirect',
            key: FEATURE_LAST_CONTEST_REDIRECT_KEY,
        },
        { id: 'featureNotifications', key: FEATURE_NOTIFICATIONS_KEY },
        { id: 'featureRankingEnhancer', key: FEATURE_RANKING_ENHANCER_KEY },
        { id: 'featureProblemSidebar', key: FEATURE_PROBLEM_SIDEBAR_KEY },
        { id: 'featureKeyboardShortcuts', key: FEATURE_KEYBOARD_SHORTCUTS_KEY },
    ];

    function init() {
        const themeModeSelect = document.getElementById('themeMode');
        const logoChoosers = {
            primary: Array.from(
                document.querySelectorAll('input[name="primary-logo-chooser"]'),
            ),
            secondary: Array.from(
                document.querySelectorAll(
                    'input[name="secondary-logo-chooser"]',
                ),
            ),
        };
        const styleSelect = document.getElementById('hjsstyle');
        const darkStyleSelect = document.getElementById('hjsstyle-dark');
        const codeFontSizeInput = document.getElementById('codeFontSize');
        const codeFontSizeValue = document.getElementById('codeFontSizeValue');
        const previewModeLabel = document.getElementById('syntax-preview-mode');
        const sampleBlock = document.getElementById(
            'syntax-highlighter-example',
        );
        const submitQuickExtensionsInput = document.getElementById(
            'submitQuickExtensions',
        );
        const submitTabSizeSelect = document.getElementById('submitTabSize');
        const submitProblemChooserSelect = document.getElementById(
            'submitProblemChooser',
        );
        const signedInDurationSelect = document.getElementById(
            'keepSignedInDuration',
        );
        const permissionBox = document.getElementById('host-permission-box');
        const permissionStatus = document.getElementById(
            'host-permission-status',
        );
        const grantPermissionButton = document.getElementById(
            'grant-host-permission',
        );
        const featureInputs = FEATURE_TOGGLES.map(({ id, key }) => ({
            key,
            input: document.getElementById(id),
        })).filter(({ input }) => input !== null);

        const originalSampleCode = sampleBlock ? sampleBlock.textContent : '';
        const darkMediaQuery =
            typeof window.matchMedia === 'function'
                ? window.matchMedia('(prefers-color-scheme: dark)')
                : null;

        let extensionsSaveTimer = null;

        function isDarkModeActive() {
            const mode = themeModeSelect ? themeModeSelect.value : 'system';
            return resolveIsDarkMode(mode);
        }

        function populateStyleSelect(selectEl) {
            if (!selectEl) {
                return;
            }
            const fragment = document.createDocumentFragment();
            for (const style of HIGHLIGHT_JS_STYLES) {
                const option = document.createElement('option');
                option.value = style;
                option.textContent = style;
                fragment.appendChild(option);
            }
            selectEl.appendChild(fragment);
        }

        function refreshHighlighterPreview() {
            if (!sampleBlock) {
                return;
            }
            const darkActive = isDarkModeActive();
            const activeSelect = darkActive ? darkStyleSelect : styleSelect;
            if (!activeSelect) {
                return;
            }

            const selectedStyle = activeSelect.value;
            const prevLinks = Array.from(
                document.head.querySelectorAll(
                    'link[data-hljs-preview="true"]',
                ),
            );

            if (previewModeLabel) {
                const modeText = darkActive ? 'dark' : 'light';
                const styleText =
                    selectedStyle === 'none' ? 'disabled' : selectedStyle;
                previewModeLabel.textContent = `Previewing ${modeText} theme style (${styleText}).`;
            }

            if (selectedStyle === 'none') {
                for (const link of prevLinks) {
                    link.remove();
                }
                sampleBlock.classList.remove('hljs');
                sampleBlock.textContent = originalSampleCode;
                return;
            }

            const fallbackStyle = darkActive
                ? SETTINGS_DEFAULTS[HIGHLIGHT_JS_STYLE_DARK_KEY]
                : SETTINGS_DEFAULTS[HIGHLIGHT_JS_STYLE_KEY];
            const style = VALID_STYLES.has(selectedStyle)
                ? selectedStyle
                : fallbackStyle;

            if (!sampleBlock.classList.contains('hljs') && highlighter) {
                sampleBlock.textContent = originalSampleCode;
                highlighter.highlightElement(sampleBlock, 'cpp');
            }

            const targetHref = `css/hjsstyles/${style}.css`;
            if (
                prevLinks.length === 1 &&
                prevLinks[0].getAttribute('href') === targetHref
            ) {
                return;
            }

            const newLink = document.createElement('link');
            newLink.rel = 'stylesheet';
            newLink.href = targetHref;
            newLink.dataset.hljsPreview = 'true';

            const cleanupOld = () => {
                for (const link of prevLinks) {
                    link.remove();
                }
            };
            newLink.addEventListener('load', cleanupOld, { once: true });
            newLink.addEventListener('error', cleanupOld, { once: true });
            document.head.appendChild(newLink);
        }

        function applyTheme() {
            const mode = themeModeSelect ? themeModeSelect.value : 'system';
            applyThemeClasses(mode);
            refreshHighlighterPreview();
        }

        function saveThemeMode() {
            if (!themeModeSelect) {
                return;
            }
            const value = VALID_THEME_MODES.has(themeModeSelect.value)
                ? themeModeSelect.value
                : SETTINGS_DEFAULTS[THEME_MODE_KEY];
            storage
                .set({
                    [THEME_MODE_KEY]: value,
                })
                .catch(console.error);
        }

        function saveLogo(chooserName) {
            const checked = logoChoosers[chooserName].find(
                (input) => input.checked,
            );
            if (!checked) {
                return;
            }
            storage
                .set({
                    [LOGO_KEYS[chooserName]]: checked.value,
                })
                .catch(console.error);
        }

        function saveStyle(selectEl, storageKey) {
            if (!selectEl) {
                return;
            }
            const value = selectEl.value;
            if (value !== 'none' && !VALID_STYLES.has(value)) {
                return;
            }
            storage
                .set({
                    [storageKey]: value,
                })
                .catch(console.error);
        }

        function renderCodeFontSize(size) {
            const normalized = applyCodeFontSize(size);
            if (codeFontSizeInput) {
                codeFontSizeInput.value = String(normalized);
            }
            if (codeFontSizeValue) {
                codeFontSizeValue.textContent = `${normalized} px`;
            }
            return normalized;
        }

        function saveCodeFontSize() {
            if (!codeFontSizeInput) {
                return;
            }
            const normalized = renderCodeFontSize(codeFontSizeInput.value);
            storage
                .set({
                    [CODE_FONT_SIZE_KEY]: normalized,
                })
                .catch(console.error);
        }

        function saveSubmitQuickExtensions() {
            if (!submitQuickExtensionsInput) {
                return;
            }
            storage
                .set({
                    [SUBMIT_QUICK_EXTENSIONS_KEY]:
                        submitQuickExtensionsInput.value.trim(),
                })
                .catch(console.error);
        }

        function saveSubmitTabSize() {
            if (!submitTabSizeSelect) {
                return;
            }
            const size =
                Number(submitTabSizeSelect.value) === 2
                    ? 2
                    : SUBMIT_TAB_SIZE_DEFAULT;
            storage
                .set({
                    [SUBMIT_TAB_SIZE_KEY]: size,
                })
                .catch(console.error);
        }

        function saveSubmitProblemChooser() {
            if (!submitProblemChooserSelect) {
                return;
            }
            const mode =
                submitProblemChooserSelect.value === 'native'
                    ? 'native'
                    : SUBMIT_PROBLEM_CHOOSER_DEFAULT;
            storage
                .set({
                    [SUBMIT_PROBLEM_CHOOSER_KEY]: mode,
                })
                .catch(console.error);
        }

        async function saveKeepSignedInDuration() {
            if (!signedInDurationSelect) {
                return;
            }
            const value = signedInDurationSelect.value;
            if (
                value !== 'none' &&
                browser.permissions &&
                typeof browser.permissions.request === 'function'
            ) {
                try {
                    const granted =
                        await browser.permissions.request(COOKIES_PERMISSION);
                    if (!granted) {
                        signedInDurationSelect.value = 'none';
                        await storage.set({
                            [KEEP_SIGNED_IN_DURATION_KEY]: 'none',
                        });
                        return;
                    }
                } catch (error) {
                    console.error(
                        'Failed to request cookies permission:',
                        error,
                    );
                    signedInDurationSelect.value = 'none';
                    return;
                }
            }
            storage
                .set({
                    [KEEP_SIGNED_IN_DURATION_KEY]: value,
                })
                .catch(console.error);
        }

        async function restoreOptions() {
            const items = await getSettings(SETTINGS_DEFAULTS);

            if (themeModeSelect) {
                const savedTheme = items[THEME_MODE_KEY];
                themeModeSelect.value = VALID_THEME_MODES.has(savedTheme)
                    ? savedTheme
                    : SETTINGS_DEFAULTS[THEME_MODE_KEY];
            }

            for (const chooserName of Object.keys(logoChoosers)) {
                const savedValue = items[LOGO_KEYS[chooserName]];
                for (const input of logoChoosers[chooserName]) {
                    input.checked = input.value === savedValue;
                }
            }

            if (styleSelect) {
                const savedStyle = items[HIGHLIGHT_JS_STYLE_KEY];
                styleSelect.value =
                    savedStyle === 'none' || VALID_STYLES.has(savedStyle)
                        ? savedStyle
                        : SETTINGS_DEFAULTS[HIGHLIGHT_JS_STYLE_KEY];
            }

            if (darkStyleSelect) {
                const savedDarkStyle = items[HIGHLIGHT_JS_STYLE_DARK_KEY];
                darkStyleSelect.value =
                    savedDarkStyle === 'none' ||
                    VALID_STYLES.has(savedDarkStyle)
                        ? savedDarkStyle
                        : SETTINGS_DEFAULTS[HIGHLIGHT_JS_STYLE_DARK_KEY];
            }

            renderCodeFontSize(
                normalizeCodeFontSize(items[CODE_FONT_SIZE_KEY]),
            );

            if (submitQuickExtensionsInput) {
                const savedExts = items[SUBMIT_QUICK_EXTENSIONS_KEY];
                submitQuickExtensionsInput.value =
                    typeof savedExts === 'string'
                        ? savedExts
                        : SETTINGS_DEFAULTS[SUBMIT_QUICK_EXTENSIONS_KEY];
            }

            if (submitTabSizeSelect) {
                const savedTab =
                    Number(items[SUBMIT_TAB_SIZE_KEY]) === 2
                        ? 2
                        : SUBMIT_TAB_SIZE_DEFAULT;
                submitTabSizeSelect.value = String(savedTab);
            }

            if (submitProblemChooserSelect) {
                const savedChooser =
                    items[SUBMIT_PROBLEM_CHOOSER_KEY] === 'native'
                        ? 'native'
                        : SUBMIT_PROBLEM_CHOOSER_DEFAULT;
                submitProblemChooserSelect.value = savedChooser;
            }

            for (const { key, input } of featureInputs) {
                input.checked = items[key] !== false;
            }

            if (signedInDurationSelect) {
                signedInDurationSelect.value =
                    items[KEEP_SIGNED_IN_DURATION_KEY] ??
                    SETTINGS_DEFAULTS[KEEP_SIGNED_IN_DURATION_KEY];
            }

            applyTheme();
        }

        function renderPermissionState(granted, extraNote) {
            if (!permissionBox || !permissionStatus || !grantPermissionButton) {
                return;
            }
            permissionBox.classList.toggle('permission-granted', granted);
            permissionBox.classList.toggle('permission-missing', !granted);
            if (granted) {
                permissionStatus.textContent = `Access to ${SATORI_HOST} is granted.`;
                grantPermissionButton.hidden = true;
            } else {
                permissionStatus.textContent = extraNote
                    ? `Access to ${SATORI_HOST} is not granted (${extraNote}). Grant permission so Satori Enhancements can run on Satori.`
                    : `Access to ${SATORI_HOST} is not granted. Grant permission so Satori Enhancements can run on Satori.`;
                grantPermissionButton.hidden = false;
            }
        }

        async function refreshPermissionState() {
            if (!browser.permissions || !browser.permissions.contains) {
                return;
            }
            try {
                const granted =
                    await browser.permissions.contains(HOST_PERMISSION);
                renderPermissionState(granted);
            } catch (error) {
                console.error('Failed to check host permissions:', error);
                renderPermissionState(false, 'could not verify status');
            }
        }

        if (grantPermissionButton && browser.permissions) {
            grantPermissionButton.addEventListener('click', async () => {
                try {
                    const granted =
                        await browser.permissions.request(HOST_PERMISSION);
                    renderPermissionState(
                        granted,
                        granted ? undefined : 'request dismissed',
                    );
                } catch (error) {
                    console.error('Failed to request host permission:', error);
                    renderPermissionState(false, 'permission request failed');
                }
            });
        }

        if (browser.permissions) {
            if (browser.permissions.onAdded) {
                browser.permissions.onAdded.addListener(() => {
                    refreshPermissionState();
                });
            }
            if (browser.permissions.onRemoved) {
                browser.permissions.onRemoved.addListener(() => {
                    refreshPermissionState();
                });
            }
        }

        if (themeModeSelect) {
            themeModeSelect.addEventListener('change', () => {
                applyTheme();
                saveThemeMode();
            });
        }

        if (darkMediaQuery) {
            darkMediaQuery.addEventListener('change', () => {
                if (!themeModeSelect || themeModeSelect.value === 'system') {
                    applyTheme();
                }
            });
        }

        if (browser.storage && browser.storage.onChanged) {
            browser.storage.onChanged.addListener((changes) => {
                if (THEME_MODE_KEY in changes && themeModeSelect) {
                    const nextTheme = changes[THEME_MODE_KEY].newValue;
                    if (
                        VALID_THEME_MODES.has(nextTheme) &&
                        themeModeSelect.value !== nextTheme
                    ) {
                        themeModeSelect.value = nextTheme;
                        applyTheme();
                    }
                }
                if (CODE_FONT_SIZE_KEY in changes) {
                    renderCodeFontSize(changes[CODE_FONT_SIZE_KEY].newValue);
                }
                if (SUBMIT_TAB_SIZE_KEY in changes && submitTabSizeSelect) {
                    const nextTab =
                        Number(changes[SUBMIT_TAB_SIZE_KEY].newValue) === 2
                            ? 2
                            : SUBMIT_TAB_SIZE_DEFAULT;
                    submitTabSizeSelect.value = String(nextTab);
                }
                if (
                    SUBMIT_PROBLEM_CHOOSER_KEY in changes &&
                    submitProblemChooserSelect
                ) {
                    submitProblemChooserSelect.value =
                        changes[SUBMIT_PROBLEM_CHOOSER_KEY].newValue ===
                        'native'
                            ? 'native'
                            : SUBMIT_PROBLEM_CHOOSER_DEFAULT;
                }
            });
        }

        for (const chooserName of Object.keys(logoChoosers)) {
            for (const input of logoChoosers[chooserName]) {
                input.addEventListener('change', () => saveLogo(chooserName));
            }
        }

        if (styleSelect) {
            styleSelect.addEventListener('change', () => {
                refreshHighlighterPreview();
                saveStyle(styleSelect, HIGHLIGHT_JS_STYLE_KEY);
            });
        }

        if (darkStyleSelect) {
            darkStyleSelect.addEventListener('change', () => {
                refreshHighlighterPreview();
                saveStyle(darkStyleSelect, HIGHLIGHT_JS_STYLE_DARK_KEY);
            });
        }

        if (codeFontSizeInput) {
            codeFontSizeInput.addEventListener('input', () => {
                renderCodeFontSize(codeFontSizeInput.value);
            });
            codeFontSizeInput.addEventListener('change', saveCodeFontSize);
        }

        function flushSubmitQuickExtensionsSave() {
            if (extensionsSaveTimer !== null) {
                clearTimeout(extensionsSaveTimer);
                extensionsSaveTimer = null;
            }
            saveSubmitQuickExtensions();
        }

        for (const form of document.querySelectorAll('form')) {
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                if (
                    extensionsSaveTimer !== null ||
                    (submitQuickExtensionsInput &&
                        form.contains(submitQuickExtensionsInput))
                ) {
                    flushSubmitQuickExtensionsSave();
                }
            });
        }

        if (submitQuickExtensionsInput) {
            submitQuickExtensionsInput.addEventListener(
                'change',
                flushSubmitQuickExtensionsSave,
            );
            submitQuickExtensionsInput.addEventListener('input', () => {
                if (extensionsSaveTimer !== null) {
                    clearTimeout(extensionsSaveTimer);
                }
                extensionsSaveTimer = setTimeout(() => {
                    extensionsSaveTimer = null;
                    saveSubmitQuickExtensions();
                }, 300);
            });
        }

        if (submitTabSizeSelect) {
            submitTabSizeSelect.addEventListener('change', saveSubmitTabSize);
        }

        if (submitProblemChooserSelect) {
            submitProblemChooserSelect.addEventListener(
                'change',
                saveSubmitProblemChooser,
            );
        }

        for (const { key, input } of featureInputs) {
            input.addEventListener('change', () => {
                storage
                    .set({
                        [key]: input.checked,
                    })
                    .catch(console.error);
            });
        }

        if (signedInDurationSelect) {
            signedInDurationSelect.addEventListener(
                'change',
                saveKeepSignedInDuration,
            );
        }

        populateStyleSelect(styleSelect);
        populateStyleSelect(darkStyleSelect);
        restoreOptions().catch(console.error);
        refreshPermissionState();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
