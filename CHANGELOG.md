# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-27

Sign-in support, and fixes for false keyboard findings on large sites.

### Added
- `login` command: sign in by hand in a browser window (single sign-on and two-factor work) and save the session; audit signed-in pages with `--session` or `auth: { type: session }`. Sessions in the default `.a11y-sentinel/` folder are ignored by git automatically, and `login` warns when one saved elsewhere isn't.
- `${NAME}` in `auth` fields reads an environment variable, so CI can pass a token from a secret instead of writing it in the config.
- Signed-in audits skip, with a warning, any page that lands on a sign-in page, instead of auditing the sign-in page. The audit also warns up front when a saved session has expired or doesn't cover the site.
- Docs: [Audit pages behind a sign-in](docs/sign-in.md), including a safety note on test accounts.

### Fixed
- Keyboard walk no longer mixes up elements that share a CSS class (common with CSS-in-JS). This caused false "keyboard trap" and "not reachable by Tab" findings on large sites.
- "Not reachable by Tab" now ignores hidden, visually hidden, off-screen, clipped (carousel), inert and `aria-hidden` elements, and is only reported when the Tab walk covered the whole page.
- Focus inside iframes and web components (shadow DOM) is no longer reported as a keyboard trap.
- Report selectors are unique, so each one points at a single element.
- Empty live regions are no longer reported; starting empty is the correct pattern.
- The misleading Playwright "npx playwright install" warning no longer appears on the first-run download.

### Changed
- "Not reachable by Tab" is major instead of critical; a keyboard trap stays critical.
- WCAG labels: findings from axe rules that cover several criteria list all of them (for example `2.4.4, 4.1.2`); the live-region and Escape-closes-modal checks are labelled best practice; "focus not kept inside a modal" is 2.4.3.
- Links inside text are exempt from the touch-target check, as WCAG 2.5.8 allows.
- The first run downloads only headless Chromium, which is smaller.

## [0.1.0] - 2026-12-15

First public release on npm.

### Added
- axe-core scan in Chromium; keyboard, form, modal and live-region interaction tests; terminal, JSON and HTML reports; AI-ready artifacts.
- `npx a11y-sentinel <url>` runs an audit directly; `audit` is now the default command.
- URLs without a scheme (`example.com`) are treated as `https://`, and local ones (`localhost:3000`) as `http://`.
- `install-browser` command to download Chromium ahead of time (`--with-deps` adds Linux system libraries).
- If no URL is given, `./.a11y-sentinel.yml` is used when it exists.
- GitHub Action (`uses: shankarsridhar/a11y-sentinel@v0.1.0`) with report upload and exit-code output.
- Exit code `3` when the audit finished but results are incomplete.
- Documentation: a short README, plus getting started, local use (with a pre-push hook), CI and reference pages in `docs/`.
- CI (lint, typecheck, unit tests on Node 20 and 22, end-to-end audit in Chromium, Action test) and a tag-triggered npm release workflow.

### Changed
- Chromium is downloaded on first run, with a progress message, instead of in `postinstall`, so installing the package never fails on a restricted network.
- The first-run download uses the Playwright version bundled with a11y-sentinel, so the browser build always matches.
- Clear, actionable errors for a bad URL, an unknown `--format` or `--layer`, and a browser that can't launch.
- `--open` adds `html` to the formats automatically.
- Playwright 1.66 (needed for Ubuntu 26.04, the current GitHub `ubuntu-latest`) and axe-core 4.14.
- Node.js 20 or newer is required (dependencies already needed it).
- Header `auth` is sent only to `baseUrl`'s domain and its subdomains, no longer to third-party hosts the page loads.
- A mistyped command (`a11y-sentinel inti`) now gets a clear message instead of being audited as a URL.

### Fixed
- A failed screenshot inside an interaction check no longer marks that check as crashed.
- An audit where no page loaded used to report a clean pass; it now exits `2` with an error.
- Crashes in interaction checks were hidden; they are now reported as warnings.

[Unreleased]: https://github.com/shankarsridhar/a11y-sentinel/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/shankarsridhar/a11y-sentinel/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/shankarsridhar/a11y-sentinel/releases/tag/v0.1.0
