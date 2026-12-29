(function () {
    'use strict';

    const {
        SATORI_HOST,
        CHOSEN_LOGO_PRIMARY_KEY,
        CHOSEN_LOGO_SECONDARY_KEY,
        HIGHLIGHT_JS_STYLE_KEY,
        KEEP_SIGNED_IN_DURATION_KEY,
        DEFAULT_SETTINGS,
        HIGHLIGHT_JS_STYLES,
    } = globalThis.SatoriConfig;

    const highlighter = globalThis.SatoriHighlighter;
    const storage = browser.storage.sync || browser.storage.local;
    const VALID_STYLES = new Set(HIGHLIGHT_JS_STYLES);
    const HOST_PERMISSION = { origins: [`*://${SATORI_HOST}/*`] };

    const LOGO_KEYS = {
        primary: CHOSEN_LOGO_PRIMARY_KEY,
        secondary: CHOSEN_LOGO_SECONDARY_KEY,
    };

    function init() {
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
        const sampleBlock = document.getElementById(
            'syntax-highlighter-example',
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

        const originalSampleCode = sampleBlock ? sampleBlock.textContent : '';

        function populateHighlightJsStyles() {
            if (!styleSelect) {
                return;
            }
            const fragment = document.createDocumentFragment();
            for (const style of HIGHLIGHT_JS_STYLES) {
                const option = document.createElement('option');
                option.value = style;
                option.textContent = style;
                fragment.appendChild(option);
            }
            styleSelect.appendChild(fragment);
        }

        function refreshHighlighterPreview() {
            if (!styleSelect || !sampleBlock) {
                return;
            }
            const selectedStyle = styleSelect.value;
            const prevLinks = Array.from(
                document.head.querySelectorAll(
                    'link[data-hljs-preview="true"]',
                ),
            );

            if (selectedStyle === 'none') {
                for (const link of prevLinks) {
                    link.remove();
                }
                sampleBlock.classList.remove('hljs');
                sampleBlock.textContent = originalSampleCode;
                return;
            }

            const style = VALID_STYLES.has(selectedStyle)
                ? selectedStyle
                : DEFAULT_SETTINGS[HIGHLIGHT_JS_STYLE_KEY];

            if (!sampleBlock.classList.contains('hljs')) {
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

        function saveStyle() {
            if (!styleSelect) {
                return;
            }
            const value = styleSelect.value;
            if (value !== 'none' && !VALID_STYLES.has(value)) {
                return;
            }
            storage
                .set({
                    [HIGHLIGHT_JS_STYLE_KEY]: value,
                })
                .catch(console.error);
        }

        function saveKeepSignedInDuration() {
            if (!signedInDurationSelect) {
                return;
            }
            storage
                .set({
                    [KEEP_SIGNED_IN_DURATION_KEY]: signedInDurationSelect.value,
                })
                .catch(console.error);
        }

        async function restoreOptions() {
            const items = await storage.get(DEFAULT_SETTINGS);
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
                        : DEFAULT_SETTINGS[HIGHLIGHT_JS_STYLE_KEY];
            }
            if (signedInDurationSelect) {
                signedInDurationSelect.value =
                    items[KEEP_SIGNED_IN_DURATION_KEY] ??
                    DEFAULT_SETTINGS[KEEP_SIGNED_IN_DURATION_KEY];
            }
            refreshHighlighterPreview();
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

        for (const chooserName of Object.keys(logoChoosers)) {
            for (const input of logoChoosers[chooserName]) {
                input.addEventListener('change', () => saveLogo(chooserName));
            }
        }

        if (styleSelect) {
            styleSelect.addEventListener('change', () => {
                refreshHighlighterPreview();
                saveStyle();
            });
        }

        if (signedInDurationSelect) {
            signedInDurationSelect.addEventListener(
                'change',
                saveKeepSignedInDuration,
            );
        }

        populateHighlightJsStyles();
        restoreOptions().catch(console.error);
        refreshPermissionState();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();
