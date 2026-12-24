# Run it in CI

[GitHub Actions](#github-actions) · [Other CI systems](#other-ci-systems)

## GitHub Actions

Audit a preview or staging URL on every pull request. Add this workflow as `.github/workflows/a11y.yml`:

```yaml
name: Accessibility
on: [pull_request]

jobs:
  a11y:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: shankarsridhar/a11y-sentinel@v0.1.0
        with:
          url: https://staging.example.com
```

The step fails when the audit fails ([exit codes](reference.md#exit-codes)). The HTML and JSON reports are attached to the run as the `a11y-sentinel-report` artifact.

### Fail the build only above a threshold

Commit an `.a11y-sentinel.yml` with thresholds and point the Action at it:

```yaml
# .a11y-sentinel.yml
baseUrl: "https://staging.example.com"
routes:
  - { path: "/", name: "Home" }
  - { path: "/checkout", name: "Checkout" }
thresholds:
  maxCritical: 0
  maxMajor: 5
```

```yaml
      - uses: shankarsridhar/a11y-sentinel@v0.1.0
        with:
          config: .a11y-sentinel.yml
```

### Signed-in pages

Send a token from a CI secret: see [Audit pages behind a sign-in](sign-in.md#in-ci).

### More

<details>
<summary>Audit an app started in the same job</summary>

Start your app in the background, then audit `localhost`:

```yaml
      - run: npm ci && npm run build
      - run: npm start &
      - run: npx wait-on http://localhost:3000
      - uses: shankarsridhar/a11y-sentinel@v0.1.0
        with:
          url: http://localhost:3000
```

</details>

<details>
<summary>All Action inputs and outputs</summary>

**Inputs**

| Input | Description | Default |
|--|--|--|
| `url` | Page to audit. Use this or `config`. | |
| `config` | Path to a config file. Use this or `url`. | |
| `format` | Comma-separated: `terminal`, `json`, `html`. Overrides `output.formats` in the config. | `terminal,json,html` |
| `layer` | `axe-core` or `interaction`; empty runs both | |
| `output-dir` | Where reports go. Overrides `output.dir` in the config. | `a11y-reports` |
| `upload-report` | Upload `output-dir` as a workflow artifact | `true` |
| `artifact-name` | Name of that artifact. Use a different name for each run when the Action runs more than once in a workflow. | `a11y-sentinel-report` |
| `fail-on-incomplete` | Fail the step on exit code 3 (incomplete results) | `true` |
| `node-version` | Node.js version used to run the tool | `22` |

**Outputs**

| Output | Description |
|--|--|
| `exit-code` | The audit's [exit code](reference.md#exit-codes) |
| `report-dir` | Path of the output directory |

</details>

<details>
<summary>Run on a schedule instead</summary>

To audit production nightly rather than on each pull request:

```yaml
on:
  schedule:
    - cron: "0 6 * * *"   # every day at 06:00 UTC
  workflow_dispatch:       # plus a manual "Run workflow" button
```

</details>

## Other CI systems

a11y-sentinel is a command-line tool with [exit codes](reference.md#exit-codes), so any CI that has Node.js 20+ can run it as a script step:

```bash
npx a11y-sentinel install-browser --with-deps   # Linux: Chromium plus its system libraries
npx a11y-sentinel --config .a11y-sentinel.yml --format terminal,json,html
```

A non-zero exit code fails the step. Save `a11y-reports/` as a build artifact to keep the reports. `--with-deps` installs system packages, so it needs root, which most CI containers have.

<details>
<summary>GitLab CI example</summary>

```yaml
a11y:
  image: node:22
  script:
    - npx a11y-sentinel install-browser --with-deps
    - npx a11y-sentinel --config .a11y-sentinel.yml --format terminal,html
  artifacts:
    when: always
    paths: [a11y-reports/]
```

</details>

<details>
<summary>Running in a container</summary>

Playwright's official image, `mcr.microsoft.com/playwright`, already has Chromium's system libraries, so you only need `npx a11y-sentinel install-browser` (no `--with-deps`). It downloads Chromium only when the image doesn't already have the build a11y-sentinel needs.

</details>
