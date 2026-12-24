# Contributing

Thanks for helping make the web more accessible. Bug reports, ideas and pull requests are all welcome.

## Set up

Requires Node.js 20 or newer.

```bash
git clone https://github.com/shankarsridhar/a11y-sentinel.git
cd a11y-sentinel
npm install
npm run build
node dist/cli/index.js https://www.w3.org/WAI/demos/bad/before/home.html
```

The first audit downloads Chromium (about 150 MB, once).

## Before you open a pull request

```bash
npm run lint
npm run typecheck
npm test                  # unit tests, no browser needed
npm run test:integration  # real audits against W3C demo pages (needs network)
npm run test:browser      # keyboard, live-region and saved-session checks on local pages (needs Chromium: npx a11y-sentinel install-browser)
```

- Keep changes focused, and add or update tests for behavior you change.
- Add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md).
- Update the docs in [docs/](docs/) when you change options, output or exit codes.

## Project layout

```
src/cli/        Commander entry point and commands (audit, login, init, validate-config, install-browser)
src/config/     Zod schema, YAML loader, starter config
src/core/       Types, orchestrator, Playwright browser lifecycle
src/layers/     axe-core scanner and interaction tests
src/reporting/  Aggregation, scorecard, terminal/JSON/HTML reporters, artifacts
tests/          Unit tests, integration tests and a fixture page
action.yml      The GitHub Action
```

## Releasing (maintainers)

1. Move the **Unreleased** notes in CHANGELOG.md under a new version heading.
2. `npm version <patch|minor|major>`, which updates package.json and creates the `vX.Y.Z` tag.
3. `git push --follow-tags`. The Release workflow checks, tests and publishes to npm (it needs the `NPM_TOKEN` repository secret, an npm granular access token with read and write access and "Bypass two-factor authentication" checked).
4. Create a GitHub release from the tag, so the Action shows up for `uses: shankarsridhar/a11y-sentinel@vX.Y.Z`.
