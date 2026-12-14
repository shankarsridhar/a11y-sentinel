# Run it in CI

Add this workflow as `.github/workflows/a11y.yml`:

```yaml
name: Accessibility
on: [pull_request]

jobs:
  a11y:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: shankarsridhar/a11y-sentinel@v0.1.0
        with:
          url: https://staging.example.com
```

The step fails when the audit fails ([exit codes](reference.md#exit-codes)). The HTML and JSON reports are attached to the run as the `a11y-sentinel-report` artifact.

## Fail the build only above a threshold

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

## More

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
| `format` | Comma-separated: `terminal`, `json`, `html` | `terminal,json,html` |
| `layer` | `axe-core` or `interaction`; empty runs both | |
| `output-dir` | Where reports go | `a11y-reports` |
| `upload-report` | Upload `output-dir` as the `a11y-sentinel-report` artifact | `true` |
| `fail-on-incomplete` | Fail the step on exit code 3 (incomplete results) | `true` |
| `node-version` | Node.js version used to run the tool | `22` |

**Outputs**

| Output | Description |
|--|--|
| `exit-code` | The audit's [exit code](reference.md#exit-codes) |
| `report-dir` | Path of the output directory |

</details>

<details>
<summary>Other CI systems (GitLab, CircleCI, Jenkins…)</summary>

Any CI that has Node.js 20+ works. Install Chromium and its system libraries once, then run the audit:

```bash
npx playwright install --with-deps chromium   # Linux runners: browser plus system libraries
npx a11y-sentinel --config .a11y-sentinel.yml --format terminal,json,html
```

The exit code tells your pipeline what happened ([exit codes](reference.md#exit-codes)). Save `./a11y-reports/` as a build artifact to keep the reports.

**GitLab CI**

```yaml
a11y:
  image: mcr.microsoft.com/playwright:v1.58.2-noble
  script:
    - npx a11y-sentinel --config .a11y-sentinel.yml --format terminal,html
  artifacts:
    when: always
    paths: [a11y-reports/]
```

The official Playwright image already has Chromium's system libraries. Use the image tag that matches the Playwright version a11y-sentinel ships with (shown by `npm ls playwright`).

</details>
