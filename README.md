# Satori Enhancements (Firefox Edition)

A pure Vanilla JavaScript, zero-dependency **Firefox Manifest V3** standalone fork and rewrite of [m4tx/satori-enhancements](https://github.com/m4tx/satori-enhancements) for Jagiellonian University's [Satori Online Judge](https://satori.tcs.uj.edu.pl).

## Highlights

- **Zero dependencies & no build step**: No jQuery, DataTables, highlight.js, `browser-polyfill.js`, Gulp, Sass, or Node build pipeline — load this repository directly into Firefox.
- **Native Firefox MV3 APIs**: Uses Firefox's native Promise-based `browser.*` APIs, `background.scripts` event page, `declarativeNetRequest` session rules, `scripting.insertCSS`, `storage`, `cookies`, and `notifications`.
- **Privacy-first**: Declares `data_collection_permissions.required: ["none"]` (for AMO / Firefox 140+), makes zero external network requests, and leaves Private Browsing cookies untouched.
- **Minimum Firefox version**: Firefox **128.0+** (`browser_specific_settings.gecko.strict_min_version`, with `data_collection_permissions` included for AMO / Firefox 140+).

## Releases & Features

- **v1.0.0 — Zero-Dependency Firefox MV3 Rewrite**
  - Clean Vanilla JS rewrite of all content scripts, options page, MV3 event page, native sticky-column ranking table, and built-in syntax highlighter with 18 bundled color themes (`css/hjsstyles/*.css`).
  - Inline contest selector popup, direct problem **Results** links, status highlighting with local caching, problem hiding, direct code paste submission, last-contest auto-redirect, and optional `satori_token` cookie extension (skipping Private Browsing containers).
- **v1.1.0 — Dark Mode, Toolbar Popup, Clickable Notifications & Keyboard Shortcuts**
  - Full Satori **Dark Mode** (`System` / `Light` / `Dark`) reacting live to OS theme and settings changes, plus separate light and dark syntax highlighter themes (`highlightJsStyle` & `highlightJsStyleDark`) with live theme-aware preview in Options.
  - **Toolbar Popup** (`popup.html`) with MV3 host permission banner & one-click grant button, quick theme toggle, **Quick Contest Switcher**, **Recent Submissions** list with status badges, and **Options** shortcut.
  - **Clickable desktop notifications** focusing the submission tab (or reopening it if closed) when a `QUE` submission finishes.
  - Granular **per-feature toggles** in Options (EU logo removal, last-contest redirect, desktop notifications, ranking enhancer, problem sidebar, keyboard shortcuts) and configurable submit quick extensions.
  - **Keyboard shortcuts** (ignored inside editable fields): `Alt+Shift+C` or `g` → `c` (contest switcher), `g` → `p` / `s` / `r` (Problems / Submit / Results), and `?` (accessible shortcuts help dialog).
  - Lowered minimum supported Firefox version to **128.0+**.
- **v1.2.0 — Submit Editor, Results Copy/Resubmit/Diff & Problems UX**
  - **Submit**: drag-and-drop file upload, paste language auto-detection (`.cpp`, `.py`, `.java`, `.rs`, `.go`, `.sql`, `.asm`), per-contest remembered filename, configurable quick-extension buttons, monospace editor with `Tab` / `Shift+Tab` 4-space indentation, `Ctrl/Cmd+Enter` submit, and `sessionStorage` draft auto-save/restore.
  - **Results**: one-click **Copy** buttons for raw source code, **Edit & resubmit** button pre-filling the Submit form, dynamic tab title (`[QUE]` → `[<STATUS>]`), and capped polling backoff.
  - **Results list**: **side-by-side LCS submission diff** modal comparing any two submissions line-by-line.
  - **Problem & Problems list**: one-click sample input/output **Copy** buttons, auto-refreshing `#results-sidebar` while any row is `QUE`, quick status filter bar (`All`, `Unsolved`, `Solved`, `Attempted`), Polish diacritic-insensitive problem search (`ł`/`Ł`), and overall + per-group solved counters.
- **v1.3.0 — Ranking Enhancements**
  - **Self-row highlight & "Jump to me"** button detecting the logged-in user and smoothly scrolling to + flashing their row.
  - **Pin favorite/friend rows** (`★` / `☆`) persisted per ranking page, keeping pinned rows grouped at the top while respecting the active sort order.
  - **Remembered sort column & direction** per ranking page, full dark mode styling, and one-click **Export CSV** (RFC-4180) of currently visible filtered & sorted rows.
- **v1.3.1 — Architecture Cleanup, CSS Polish & Zero-Dependency Test Suite**
  - Prevented `Enter` in Options inputs from reloading `options.html` and flushed pending quick-extension saves immediately.
  - Pruned dead dark-mode selectors, moved the submission diff modal styling into a dedicated `css/results-list.css` stylesheet for live dark-mode reactivity, deduplicated shared helpers into `js/common.js`, and serialized concurrent background storage updates.
  - Added a zero-dependency Node test suite (`tests/`) runnable via `node --test tests/`.
- **v1.3.2 — High-Risk Security Hardening (HTTPS-Only, URL Validation & Strict HTML Sanitizer)**
  - Restricted `host_permissions`, `content_scripts`, `web_accessible_resources`, and base URL resolution strictly to `https://satori.tcs.uj.edu.pl/*`; refused to extend non-`Secure` or parent-domain `satori_token` cookies.
  - Hardened `isSafeSatoriHref()` against WHATWG URL parser bypasses (`/\evil.com`, control chars, `//`, plaintext `http:`, non-default ports, and userinfo).
  - Replaced `sanitizeElementTree()` denylist with a strict HTML-namespace tag and attribute allowlist and sanitized sidebar tables before `document.importNode()`.
- **v1.3.3 — Medium-Risk Security & Privacy Hardening**
  - Moved submit drafts and Edit & resubmit payloads out of page-shared `window.sessionStorage` into extension-isolated `browser.storage.session` with automatic tab-close cleanup.
  - Suppressed persistent `storage.sync` / `storage.local` and shared cache writes when browsing in Firefox Private Windows.
  - Replaced `data-se-raw-code` DOM attributes with a private `WeakMap` (`SatoriCommon.setRawCode` / `getRawCode`) to prevent HTML pastejacking.
  - Neutralized CSV spreadsheet formula injection in ranking exports while preserving dashes and plain negative numbers.
  - Enforced `runtime.onMessage` sender checks (`sender.id`, HTTPS Satori `sender.url`), strict `listName` allowlisting (`hiddenProblems`, `hiddenGroups`), and payload sanitization/caps in `background.js`.
- **v1.3.4 — Low-Risk Security, Privacy & Resilience Hardening**
  - Hardened dictionary lookups (`parseProblemListFromDocument`, `insertProblemLinks`, `parseResultsStatuses`, `PRIMARY_LOGO_URLS`, keyboard shortcuts) using `Object.create(null)` and `Object.hasOwn()` against prototype properties (`__proto__`, `toString`, `constructor`).
  - Eliminated quadratic ReDoS/DoS in `detectLanguageExtension` (non-overlapping regexes + 8 KB cap), `highlighter.js` (O(1) line state tracking + 256 KB highlight cap), and `results-list.js` (4,000-row diff render cap with truncation notice).
  - Stored extension dialog references in content-script closures with `instanceof HTMLDialogElement` checks to prevent DOM clobbering.
  - Moved `contestList` storage from `browser.storage.sync` to `browser.storage.local` (with legacy sync read fallback) and moved `cookies` to `optional_permissions` requested on demand when enabling "Keep signed in".
- **v1.4.0 — Sample Copy Bars, Code Font Size, Dark Status Fix, Gruvbox Themes, Problem Nav & Results Filtering**
  - Replaced floating Copy overlays with Codeforces-style header bars flush above all `#content pre` sample and source blocks (auto-detecting `Input` / `Output` / `Wejście` / `Wyjście` / filename labels).
  - Added configurable **Code font size** (`10`–`24` px) in Options plus live `A−` / `A+` quick controls in code and submit headers synced across all code views.
  - Fixed unreadable dark-mode Status column cells (`OK`, `RTE`, `TLE`, `QUE`, `INT`) via semantic `se-status-*` tagging and high-contrast overrides, and added **Gruvbox Light** & **Gruvbox Dark** page themes and syntax highlighter stylesheets (`css/hjsstyles/gruvbox-*.css`, 20 total themes).
  - Added per-category **Hide solved** / **Show solved** buttons (and **Hide all solved**), **Previous / Next** problem navigation on problem pages, and **Problem statement** buttons on results list & single submission pages.
  - Added a **Results status filter bar** (`All`, `OK`, `QUE`, `Errors`, plus dynamic verdict chips with counts) and quick submission notification toggles in the toolbar popup and submission result page.
- **v1.5.0 — Zero-Dependency Submit Syntax Editor, Auto-Indentation & 2/4-Space Tab Width**
  - Added live zero-dependency syntax highlighting in the Submit page typing window using a synchronized transparent `<textarea>` over `<pre>` backdrop powered by `js/highlighter.js` and all 20 bundled themes (including newly added Go language highlighting and 128 KB interactive size cap).
  - Added automatic `Enter` indentation (preserving leading whitespace, indenting after `{`, `(`, `[`, `:`, and expanding `{|}` onto an indented middle line) plus smart `}` dedent with native Firefox undo & IME composition safety.
  - Added a **2 / 4-space tab width** toggle (`Tab: 2 | 4`) right in the Submit editor header bar and in Options (`submitTabSize`), synced live across tabs.
- **v1.5.1 — Review Fixes (Show Solved, Editor Scroll Slack & Privacy Hygiene)**
  - Cleared `satori-enhancements-collapsed` when un-hiding rows via **Show solved** / **Show all solved**.
  - Added bottom/right scroll slack padding to `.se-code-backdrop` so submit editor highlight alignment stays exact when scrollbars appear.
  - Guarded the submission page notifications toggle against persisting to `storage.sync` in Private Browsing and removed a duplicate `submitTabSize` listener in `options.js`.
- **v1.6.0 — Contrast & Gruvbox Overhaul, Tabbed Popup Settings, Submit Syntax Fix & Searchable Problem Chooser**
  - **Dark Mode, Status Contrast, `ANS` Verdict & Pagination**: Fixed Satori status cell specificity so nested wrappers never bleed bright pastel backgrounds or double borders over dark status tints, corrected `ANS` (Wrong Answer) classification from `'ok'` to `'err'`, tagged all nested status cell descendants, and styled Satori's `.wheel` pagination bar across Dark, Gruvbox Dark, and Gruvbox Light.
  - **Full Gruvbox Dark & Gruvbox Light Coverage**: Scoped Gruvbox Dark rules under `html.se-dark-mode.se-theme-gruvbox-dark` so Gruvbox Dark cleanly out-ranks later-loaded page dark stylesheets, and completed Gruvbox Light styling for ranking, diff modal, buttons, `.mainsphinx` tables/admonitions, pagination, and notices.
  - **Dark-Theme Monochrome TCS Logos**: Tagged monochrome primary header logos (`tcs` / `alternative`) with `.se-primary-logo-monochrome` (preserving the full-color Satori banner), applied crisp Dark & warm Gruvbox Dark inversion filters to primary/secondary logos, and synced logo changes live across open Satori tabs.
  - **Submit Live Syntax Highlighting & Editable Font Size**: Switched the submit overlay backdrop to a `<div>` with zero-latency `:where()` built-in syntax colors (preventing Satori's `#content pre` from overriding theme colors and preserving fallback highlighting even if theme CSS injection fails), added synchronous highlighting on normal typing, language auto-detection while typing, full Gruvbox/theme reactivity, and a direct editable numeric font-size input (`10–24px`) live-synced with `A−` / `A+` and settings.
  - **Redesigned Hidden Problems Banner**: Replaced the raw legacy `Unhide` bar with a full-width, dynamically spanned banner featuring a pill count badge (`N hidden` / `N shown`) and styled `Show hidden` / `Re-hide` button across Light, Dark, and Gruvbox themes.
  - **Dark-Reader-Inspired Tabbed Popup**: Redesigned the toolbar popup into 4 accessible tabs (**Home**, **Appearance**, **Editor**, **Features**) exposing all extension settings live — including themes, syntax theme preview, font-size slider, logos, tab width, problem chooser mode, quick extensions, optional cookie extension, and feature toggles.
  - **Switchable Searchable Problem Chooser (Submit)**: Replaced the cramped native dropdown with a compact searchable custom problem chooser (`All` / `Unsolved` / `Solved` filter pills, cached status dots, Polish diacritic-insensitive search, keyboard navigation) plus an instant in-place `Native` / `Custom` switcher synced with Popup and Options.
- **v1.6.1 — Submit Problem Chooser View Toggle Fix**
  - Ensured the custom problem chooser trigger is strictly hidden (`display: none !important`) when in **Native view** and updated toggle/settings labels to **Custom view** / **Native view** across Submit, Popup, and Options.

## Loading Temporarily in Firefox

Because there is no build step, you can load this repository directly into Firefox:

1. Open `about:debugging#/runtime/this-firefox` in Firefox (version 128 or newer).
2. Click **Load Temporary Add-on…**.
3. Navigate to this repository and select `manifest.json`.
4. Grant host permission for `https://satori.tcs.uj.edu.pl/*` if prompted (see below).

## Granting Host Permission in Firefox MV3

In Firefox Manifest V3, host permissions (`https://satori.tcs.uj.edu.pl/*`) are not always granted automatically upon installation. If Satori Enhancements does not appear active on `satori.tcs.uj.edu.pl`, grant site access using any of these methods:

1. **Via the Toolbar Popup or Options Page**
   - Click the **Satori Enhancements** toolbar icon (or open **Options**) and click the **Grant Satori access** button in the permission banner.
2. **Via `about:addons`**
   - Open `about:addons` → **Extensions** → **Satori Enhancements** → **Permissions**.
   - Enable **Access your data for sites in the satori.tcs.uj.edu.pl domain**.
3. **Via the Firefox Toolbar**
   - Visit `https://satori.tcs.uj.edu.pl`, click the **Extensions** (puzzle piece) button in the toolbar, click the gear icon next to **Satori Enhancements**, and select **Always Allow on satori.tcs.uj.edu.pl**.

## Testing

This repository includes a zero-dependency automated test suite using Node's built-in test runner (`node:test`, Node 18+):

```bash
node --test tests/
```

The suite validates `manifest.json` and HTML asset references, security/privacy invariants, overlapping content-script VM execution, shared `SatoriCommon` and `background.js` controllers, syntax highlighting, ranking logic, problem status classification, LCS submission diffing, and submit helpers. `tests/` is excluded from `.xpi` packages.

## Packaging as `.xpi`

Since no bundling or compilation is required, packaging the extension is just zipping the runtime files with `manifest.json` at the root of the archive (note that `tests/` is intentionally excluded):

```bash
zip -r satori-enhancements-firefox.xpi manifest.json options.html popup.html css icons images js
```

Notes for installing the `.xpi`:
- **Standard Firefox Release** requires `.xpi` packages to be signed by Mozilla (via [AMO](https://addons.mozilla.org/developers/) or `web-ext sign` for unlisted self-distribution).
- **Firefox Developer Edition / Nightly / ESR** can install unsigned `.xpi` files when `xpinstall.signatures.required` is set to `false` in `about:config`.

## Directory Structure

```text
.
├── manifest.json          # Firefox MV3 manifest (strict_min_version 128.0)
├── options.html           # Extension preferences, feature toggles & host permission UI
├── popup.html             # Toolbar popup (theme toggle, contests, recent submissions)
├── LICENSE                # MIT License
├── README.md              # This file
├── css/                   # Page stylesheets, dark mode, Gruvbox themes, popup & 20 syntax themes (hjsstyles/)
│   ├── contest.css
│   ├── dark-mode.css
│   ├── general.css
│   ├── options.css
│   ├── popup.css
│   ├── problem.css
│   ├── problems.css
│   ├── ranking.css
│   ├── results-list.css
│   ├── results.css
│   ├── submit.css
│   ├── themes.css
│   └── hjsstyles/         # 20 bundled syntax highlighter color themes
├── icons/                 # Extension toolbar/store icons (16, 48, 128 px)
├── images/                # Bundled Satori/TCS logo assets
├── tests/                 # Zero-dependency Node test suite (`node --test tests/`, excluded from .xpi)
└── js/                    # Pure Vanilla JS background, popup & content scripts
    ├── background.js      # MV3 event page (redirects, cookies, clickable notifications, dark CSS)
    ├── common.js          # Shared settings, URL/HTML parsing, clipboard & submission history helpers
    ├── config.js          # Shared constants, feature keys & default settings
    ├── contest-select.js  # Joined contest list tracking
    ├── contest.js         # Contest navigation & popup selector
    ├── general.js         # Dark mode wiring, logos, tab-order & keyboard shortcuts
    ├── highlighter.js     # Zero-dependency syntax highlighter
    ├── options.js         # Options page logic, feature toggles & host permission grant button
    ├── popup.js           # Toolbar popup controller
    ├── problem.js         # Sample copy buttons & auto-refreshing results sidebar
    ├── problems.js        # Problem statuses, status filter bar, solved counters & hiding
    ├── ranking.js         # Sortable/searchable sticky ranking table, pinning, jump-to-me & CSV export
    ├── results-list.js    # Results list links & side-by-side submission diff viewer
    ├── results.js         # Live auto-refresh, dynamic title, copy, edit & resubmit, syntax highlighting
    └── submit.js          # Drag-drop, auto-detect, Tab/drafts, quick extensions & submission redirect
```

## Attribution & License

Forked from [m4tx/satori-enhancements](https://github.com/m4tx/satori-enhancements) (upstream history preserved on `master`) and rewritten as a standalone Firefox Manifest V3 add-on. Licensed under the [MIT License](LICENSE).
