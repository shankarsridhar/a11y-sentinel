# Getting started

In about five minutes you'll audit a page with known accessibility problems, read the results, and get an HTML report you can share.

**You need:** Node.js 20 or newer (`node --version`).

## 1. Run an audit

The W3C keeps a deliberately inaccessible demo site, which makes a good first target:

```bash
npx a11y-sentinel https://www.w3.org/WAI/demos/bad/before/home.html
```

The first run downloads Chromium (about 150 MB, one time) and then audits the page. Later runs start right away.

## 2. Read the result

You'll see a summary box, then findings grouped by WCAG criterion:

```
┌────────────────────────────────────────────────────┐
│  a11y-sentinel v0.1.0 — Audit Results              │
│  https://www.w3.org — 1 route                      │
├────────────────────────────────────────────────────┤
│  ● 39 critical  ● 10 major  ● 1 minor              │
└────────────────────────────────────────────────────┘

▸ Home — 50 findings
  ✖ 1.1.1 Missing alt text — 33 instances (critical)
    img.hero-banner, img.logo, img.team-photo, +30 more
  ✖ 2.1.2 Keyboard trap — 1 instance (critical)
    a
```

Each line gives the WCAG success criterion, what's wrong, how many elements have the problem, and a few CSS selectors so you can find them.

- **critical** blocks some users from using the page at all.
- **major** makes the page hard to use.
- **minor** is worth fixing but rarely blocks anyone.

## 3. Get a report you can share

```bash
npx a11y-sentinel https://www.w3.org/WAI/demos/bad/before/home.html --open
```

`--open` writes an HTML report to `./a11y-reports/` and opens it. It has screenshots with the failing elements outlined in red, and a suggested fix for every finding.

## 4. Audit your own site

```bash
npx a11y-sentinel https://your-site.example
```

Running a site on your machine? Local URLs work too: `npx a11y-sentinel http://localhost:3000`.

## Next steps

- [Check your dev server before every push](local.md)
- [Run it on every pull request](ci.md)
- [Audit many pages with a config file](reference.md#config-file)
- [What each check looks for](reference.md#what-it-checks)
