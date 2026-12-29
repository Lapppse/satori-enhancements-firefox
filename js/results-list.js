(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const { SATORI_URL_HTTP, SATORI_URL_HTTPS } = config;
    const { getContestID, insertProblemLinks } = common;

    const contestID = getContestID(document.location.href);
    if (!contestID) {
        return;
    }

    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;

    const problemID = new URLSearchParams(document.location.search).get(
        'results_filter_problem',
    );
    if (problemID && /^\d+$/.test(problemID)) {
        const buttonBar = document.querySelector('#content .button_bar');
        if (buttonBar) {
            const button = document.createElement('a');
            button.className = 'button';
            button.setAttribute(
                'href',
                `${satoriBaseUrl}contest/${contestID}/submit?select=${problemID}`,
            );
            button.textContent = 'Submit another';
            buttonBar.appendChild(button);
        }
    }

    insertProblemLinks(true).catch(console.error);
})();
