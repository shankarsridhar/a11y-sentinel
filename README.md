# a11y-sentinel

[![CI](https://github.com/shankarsridhar/a11y-sentinel/actions/workflows/ci.yml/badge.svg)](https://github.com/shankarsridhar/a11y-sentinel/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/a11y-sentinel)](https://www.npmjs.com/package/a11y-sentinel)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Accessibility audits in a real browser.** axe-core plus automated keyboard, form and modal testing, catching WCAG issues that static checks miss.

```bash
npx a11y-sentinel https://your-site.example
```

That's it. No config, no test files. The first run downloads Chromium once. Requires Node.js 20+.

**[Read more: getting started →](docs/getting-started.md)**

---

Finds keyboard traps, invisible focus, broken modals and form errors, along with every axe-core WCAG A/AA rule, and gives you a terminal summary, an HTML report and [CI-ready exit codes](docs/reference.md#exit-codes).

### Docs

- [Getting started](docs/getting-started.md): your first audit, step by step
- [Run it on your machine](docs/local.md): your dev server, a pre-push hook
- [Run it in CI](docs/ci.md): GitHub Action, thresholds, other CI systems
- [Audit pages behind a sign-in](docs/sign-in.md): sign in once, or pass a token in CI
- [Reference](docs/reference.md): CLI options, config file, exit codes, reports, what it checks

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)
