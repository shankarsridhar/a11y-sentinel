# Audit pages behind a sign-in

[On your machine](#on-your-machine) · [In CI](#in-ci) · [Stay safe](#stay-safe)

## On your machine

Sign in once in a browser window, then audit as that user:

```bash
npx a11y-sentinel login https://app.example.com
npx a11y-sentinel https://app.example.com/account --session .a11y-sentinel/session.json
```

`login` opens a browser window. Sign in there the way you normally do (single sign-on and two-factor work), then come back to the terminal and press Enter. The session is saved to `.a11y-sentinel/session.json`, and later audits reuse it until it expires.

To audit several signed-in pages, put the session in your config:

```yaml
baseUrl: "https://app.example.com"
auth:
  type: session
  path: .a11y-sentinel/session.json
routes:
  - { path: "/account", name: "Account" }
  - { path: "/orders", name: "Orders" }
```

When the session has expired, the audit skips pages that land on a sign-in page and says so (exit code `3`, or `2` if no page loaded). Run `login` again.

<details>
<summary>More about login</summary>

- `login` uses Google Chrome if it's installed. Otherwise it downloads a Chromium build with a window, once. It needs a desktop session, not SSH.
- `--session <path>` saves the session somewhere else, for example one file per test account.
- The session holds cookies, local storage and IndexedDB. Apps that keep sign-in state only in session storage can't be restored; use a token instead.
- Some sign-in pages refuse automated browsers. If yours does, use a token.

</details>

## In CI

CI can't sign in by hand, so send a token with every request instead. Keep the token in a CI secret and refer to it with `${NAME}`:

```yaml
# .a11y-sentinel.yml
baseUrl: "https://staging.example.com"
auth:
  type: header            # or cookie
  name: Authorization
  value: "Bearer ${A11Y_TOKEN}"
routes:
  - { path: "/account", name: "Account" }
```

```yaml
      - uses: shankarsridhar/a11y-sentinel@v0.1.0
        with:
          config: .a11y-sentinel.yml
        env:
          A11Y_TOKEN: ${{ secrets.A11Y_TOKEN }}
```

The audit stops with an error if the variable is missing or empty. `validate-config` only warns, since it may run where the secret isn't set. A header is sent only to `baseUrl`'s domain and its subdomains, never to other sites the page loads. `${NAME}` works in the `auth` fields only.

## Stay safe

- **Use a test account.** The interaction checks submit forms and click buttons that open dialogs, so they can change data.
- **Leave out pages that act on a click**, such as sign out, delete account or checkout.
- **Treat the session file like a password.** The default `.a11y-sentinel/` folder ignores itself in git, and `login` warns when a session saved elsewhere isn't ignored. Don't copy it into a repository, a CI cache or logs.
