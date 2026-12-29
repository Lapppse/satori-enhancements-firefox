# Satori Enhancements (Firefox Edition)

A pure Vanilla JavaScript, zero-dependency **Firefox Manifest V3** fork and rewrite of [m4tx/satori-enhancements](https://github.com/m4tx/satori-enhancements) for Jagiellonian University's [Satori Online Judge](https://satori.tcs.uj.edu.pl).

## Highlights

- **Zero dependencies & no build step**: No jQuery, DataTables, highlight.js, `browser-polyfill.js`, Gulp, Sass, or Node build pipeline — load this repository directly into Firefox.
- **Native Firefox MV3 APIs**: Uses Firefox's native Promise-based `browser.*` APIs, `background.scripts` event page, `declarativeNetRequest` session rules, `scripting.insertCSS`, `storage`, `cookies`, and `notifications`.
- **Privacy-first**: Declares `data_collection_permissions.required: ["none"]`, makes zero external network requests, and leaves Private Browsing cookies untouched.

## Features (v1.0.0)

- **General**: UI cleanup, custom primary/secondary logos, form `tabindex` ordering, last-contest auto-redirect, and optional `satori_token` cookie extension.
- **Contests & Problems**: Inline contest selector popup, direct Results links, status highlighting with local caching, and problem hiding.
- **Submit**: Direct code textarea submission and automatic redirect to latest results.
- **Results**: Pending submission auto-refresh, desktop notifications, and built-in Vanilla JS syntax highlighter with 18 bundled themes.
- **Ranking**: Native sortable/searchable sticky ranking table with Satori score parsing and Polish locale collation.

## Loading Temporarily in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json` at the root of this repository.
3. Grant host permission for `*://satori.tcs.uj.edu.pl/*` if prompted.

## Packaging as `.xpi`

```bash
zip -r satori-enhancements-firefox.xpi manifest.json options.html css icons images js
```
