# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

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

[Unreleased]: https://github.com/shankarsridhar/a11y-sentinel/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/shankarsridhar/a11y-sentinel/releases/tag/v0.1.0
