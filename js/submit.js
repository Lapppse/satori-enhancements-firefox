(function () {
    'use strict';

    const config = globalThis.SatoriConfig;
    const common = globalThis.SatoriCommon;
    if (!config || !common) {
        return;
    }

    const { SATORI_URL_HTTP, SATORI_URL_HTTPS } = config;
    const { getContestID, parseHtmlDocument, isSafeSatoriHref } = common;

    const contestID = getContestID(document.location.href);
    const table = document.querySelector('#content table');
    const problemSelect = document.getElementById('id_problem');
    const filePicker = document.getElementById('id_codefile');
    const form = document.querySelector('#content form');
    const submitButton = document.querySelector(
        '#content form input[type="submit"]',
    );

    if (
        !contestID ||
        !table ||
        !problemSelect ||
        !filePicker ||
        !form ||
        !submitButton
    ) {
        return;
    }

    const satoriBaseUrl =
        window.location.protocol === 'http:'
            ? SATORI_URL_HTTP
            : SATORI_URL_HTTPS;

    const tableBody = table.tBodies[0] || table;
    const codeRow = document.createElement('tr');
    const codeTh = document.createElement('th');
    codeTh.textContent = 'Code:';
    const codeTd = document.createElement('td');
    codeTd.colSpan = 2;
    const codeTextarea = document.createElement('textarea');
    codeTextarea.id = 'code-textarea';
    codeTextarea.spellcheck = false;
    codeTd.appendChild(codeTextarea);
    codeRow.append(codeTh, codeTd);
    tableBody.appendChild(codeRow);

    const filenameRow = document.createElement('tr');
    const filenameTh = document.createElement('th');
    filenameTh.textContent = 'Filename:';
    const filenameTd = document.createElement('td');
    filenameTd.colSpan = 2;
    const inputRow = document.createElement('div');
    inputRow.className = 'input-row';
    const filenameInput = document.createElement('input');
    filenameInput.id = 'code-filename';
    filenameInput.type = 'text';
    filenameInput.value =
        new URLSearchParams(window.location.search).get('filename') ||
        'program.cpp';
    inputRow.appendChild(filenameInput);
    filenameTd.appendChild(inputRow);
    filenameRow.append(filenameTh, filenameTd);
    tableBody.appendChild(filenameRow);

    form.addEventListener('submit', async (event) => {
        if (!codeTextarea.value.trim()) {
            return;
        }
        event.preventDefault();
        submitButton.disabled = true;
        try {
            const formData = new FormData(form);
            const filename = filenameInput.value.trim() || 'program.cpp';
            formData.set(
                filePicker.name || 'codefile',
                new Blob([codeTextarea.value], { type: 'text/plain' }),
                filename,
            );
            const response = await fetch(form.action || document.location.href, {
                method: 'POST',
                body: formData,
                credentials: 'same-origin',
            });
            const doc = parseHtmlDocument(await response.text());
            const firstLink = doc.querySelector(
                '#content table.results tr:nth-child(2) td:first-child a[href]',
            );
            const href = firstLink?.getAttribute('href');
            if (href && isSafeSatoriHref(href)) {
                window.location.assign(href);
                return;
            }
            window.location.assign(`${satoriBaseUrl}contest/${contestID}/results`);
        } catch (error) {
            console.error('Failed to submit code:', error);
            submitButton.disabled = false;
        }
    });
})();
