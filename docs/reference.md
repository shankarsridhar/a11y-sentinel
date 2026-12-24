# Reference

[CLI](#cli) · [Config file](#config-file) · [Exit codes](#exit-codes) · [Reports](#reports) · [What it checks](#what-it-checks) · [Limitations](#limitations)

## CLI

```bash
npx a11y-sentinel <url> [options]     # audit one page
npx a11y-sentinel [options]           # audit the pages in ./.a11y-sentinel.yml
npx a11y-sentinel init                # create a starter .a11y-sentinel.yml
npx a11y-sentinel login <url>         # sign in by hand and save the session
```

| Option | What it does |
|--|--|
| `-f, --format <list>` | Report formats, comma-separated: `terminal` (default), `json`, `html` |
| `--open` | Write the HTML report and open it |
| `-c, --config <path>` | Use a config file at another path |
| `-o, --output-dir <path>` | Where reports go (default `./a11y-reports`) |
| `-s, --session <path>` | Audit as a signed-in user, with a session saved by `login` ([how](sign-in.md)) |

<details>
<summary>More options and commands</summary>

| Option | What it does |
|--|--|
| `-u, --url <url>` | Same as passing the URL as an argument. `example.com` is read as `https://example.com`, and `localhost:3000` as `http://localhost:3000`. |
| `-l, --layer <layer>` | Run one layer only: `axe-core` or `interaction` |
| `-v, --verbose` | Debug logging |
| `-V, --version` | Print the version |

- `audit` is the default command, so `a11y-sentinel audit <url>` works too.
- `a11y-sentinel validate-config [-c <path>]` checks a config file without auditing. It exits `2` when the config is invalid.
- `init` never overwrites an existing file.
- `a11y-sentinel login <url> [-s <path>]` opens a browser window at `<url>`. Sign in, then press Enter in the terminal to save the session (default `.a11y-sentinel/session.json`). It needs an interactive terminal. `--session` on an audit replaces any `auth` in the config.
- `a11y-sentinel install-browser [--with-deps]` downloads Chromium ahead of time, for example in a container build. `--with-deps` also installs Chromium's Linux system libraries (usually needs `sudo`). The audit does the download itself on first run, so most people never need this.
- When both are given, a URL wins over a config file.

</details>

## Config file

Use a config file to audit several pages or set pass/fail thresholds. `npx a11y-sentinel init` creates one:

```yaml
baseUrl: "https://www.example.com"
routes:
  - path: "/"
    name: "Home"
  - path: "/products/blue-shirt"
    name: "Product page"
thresholds:          # optional: exit 1 when exceeded
  maxCritical: 0
  maxMajor: 5
```

<details>
<summary>All config options</summary>

```yaml
baseUrl: "https://www.example.com"   # Required. Routes are resolved against it.

routes:                              # Required. At least one.
  - path: "/search?q=shirt"          # Appended to baseUrl. May include a query string.
    name: "Search"                   # Label in reports and artifact folder name.
    waitFor: networkidle             # domcontentloaded (default) | load | networkidle

auth:                                # Optional. Sent only to baseUrl's domain and its subdomains.
  type: cookie                       # cookie | header | session
  name: session
  value: "${SESSION_TOKEN}"          # ${NAME} reads an environment variable.
# auth: { type: session, path: .a11y-sentinel/session.json }   # saved by login

output:
  dir: "./a11y-reports"              # Default: ./a11y-reports
  formats: [terminal, json, html]    # Default: [terminal]
  embedScreenshots: true             # Default: true

thresholds:                          # Both fields are required when set.
  maxCritical: 0
  maxMajor: 5

excludeRules: ["color-contrast"]     # axe-core rule IDs to skip
```

- **`waitFor`**: use `networkidle` for pages rendered in the browser (React, Vue and similar); the default can audit them before their content appears. Pages have 30 seconds to load.
- **`excludeRules`**: IDs are listed in the [axe-core rule descriptions](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md).
- **`auth`**: see [Audit pages behind a sign-in](sign-in.md). `${NAME}` is read from the environment in `auth` fields only; a missing or empty variable is an error. A page that lands on a sign-in page is skipped (exit `3`, or `2` if no page loaded).
- Command-line `--format`, `--output-dir` and `--session` override the config.

</details>

## Exit codes

| Code | Meaning |
|--|--|
| `0` | Passed: every page was audited, within thresholds if set. |
| `1` | Findings exceeded the thresholds. |
| `2` | The audit could not run (bad input, browser didn't start, missing session file, or no page loaded). The error says what to change. |
| `3` | Results are incomplete: a page was skipped (for example, it went to a sign-in page) or a check crashed. Warnings say what is missing. |

If thresholds are exceeded and results are also incomplete, the code is `1`.

## Reports

- **terminal**: counts by severity, then findings grouped by page and WCAG criterion, with example CSS selectors.
- **html**: one shareable file with screenshots of failing elements outlined in red and a suggested fix for each finding.
- **json**: every finding, grouped findings and a scorecard, for scripts and dashboards.

<details>
<summary>JSON fields and artifact files</summary>

Each item in the JSON `findings[]` has `wcagCriterion`, `severity` (`critical`, `major`, `minor`), `confidence`, `sourceLayer` (`axe-core` or `interaction`), `route`, `selector`, `description`, `fixSuggestion` and `stateContext` (for example `after form submit`). `findingGroups[]` groups them for display, and `scorecard` counts them by severity, WCAG principle, route and layer.

Every audit also writes artifacts to `a11y-reports/artifacts/<route-name>/`, useful for review by a person or an AI assistant:

```
screenshot-initial.png            # Page as loaded
screenshot-annotated.png          # Failing elements outlined
screenshot-after-tab-through.png  # After keyboard traversal
a11y-tree-initial.yaml            # Full accessibility tree
a11y-tree-after-tab-through.yaml  # Tree after interaction
summary.yaml                      # Headings, landmarks, interactive element counts, tab order
```

</details>

## What it checks

1. **axe-core**: all WCAG 2.0 and 2.1 A and AA rules, run in a real Chromium page, so rules like color contrast actually work.
2. **Interaction testing**: tabs through the page, submits forms empty, opens modals and checks live regions, then runs axe-core again on the changed page.

Severity: **critical** blocks some users entirely, **major** makes the page hard to use, **minor** is worth fixing but rarely blocks anyone.

<details>
<summary>Every interaction check, with its WCAG criterion</summary>

| Check | WCAG criterion | Severity | Confidence |
|-------|----------------|----------|------------|
| Missing focus indicator | 2.4.7 Focus Visible | major | medium |
| Keyboard trap (Tab keeps focus on the same element) | 2.1.2 No Keyboard Trap | critical | high |
| Visible interactive element never reached by Tab (checked only when the Tab walk wraps around) | 2.1.1 Keyboard | major | medium |
| Touch target < 24x24 CSS px (links inside text are exempt) | 2.5.8 Target Size Minimum | minor | high |
| Missing `aria-invalid` after form submit | 3.3.1 Error Identification | major | medium |
| Missing error message association | 3.3.1 Error Identification | major | medium |
| Missing `aria-required` on required field | 3.3.2 Labels or Instructions | minor | medium |
| Focus not moved into modal | 2.4.3 Focus Order | major | medium |
| Focus not kept inside an open modal | 2.4.3 Focus Order | major | medium |
| Escape doesn't close modal | best practice | minor | medium |
| Focus not returned after modal close | 2.4.3 Focus Order | major | medium |
| `aria-live` overrides the role's implicit value | best practice | minor | medium |

axe-core impacts map to severity as: critical → critical, serious → major, moderate and minor → minor. When an axe rule covers several criteria (for example 2.4.4 and 4.1.2 for links without text), reports list them all; JSON has the first in `wcagCriterion` and all of them in `wcagCriteria`. Interaction checks are heuristics (`confidence: medium`) and can occasionally flag something a person would judge fine.

</details>

## Limitations

Automated testing finds many problems, not all of them. Pair it with manual keyboard and screen reader testing.

<details>
<summary>Known limitations</summary>

| Limitation | Detail |
|------------|--------|
| Pages are audited as loaded | Each route is opened by URL. Client-side navigation inside a single-page app (hash routes, `pushState`) isn't followed; list each view as its own route, with `waitFor: networkidle`. |
| Chromium only | No Firefox or WebKit. |
| One viewport (1280x720) | No responsive or mobile testing yet. |
| No scripted sign-in | Sign in by hand with `login`, or send a cookie or header. The tool doesn't fill in sign-in forms itself. Sessions kept only in session storage can't be saved. |
| Heuristic modal detection | Only `[aria-haspopup="dialog"]`, `<dialog>`, `[data-toggle="modal"]` and `button[aria-controls]` triggers are tried. |
| Focus indicator check is a visual diff | It can't judge contrast or minimum area of the focus ring. |
| Some sites block automated browsers | Large sites may serve a bot check instead of the page. The audit then reports the page as skipped (exit `3`) or not loaded (exit `2`), never as a pass. |

</details>
