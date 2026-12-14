# One-time setup: publishing a11y-sentinel to npm

This is a throwaway guide. Follow it once, then delete the `setup/npm-publishing` branch.

You do four things: make an npm account, create a token, save it on GitHub, and tell Claude. It takes about 10 minutes. After that, each release is a tag push, and Claude asks you before every release.

> As of 14 Dec 2026 the name `a11y-sentinel` is free on npm. The first publish claims it.

---

## 1. Create an npm account with two-factor authentication

1. Sign up at <https://www.npmjs.com/signup>. The username shows publicly as the package's maintainer.
2. Verify your email. npm won't let you publish until you do.
3. Turn on two-factor authentication: avatar (top right) > **Account** > **Two-Factor Authentication** > **Enable 2FA**. Use an authenticator app or a security key, and keep the recovery codes somewhere safe.

## 2. Create a granular access token

1. Avatar > **Access Tokens** > **Generate New Token** > **Granular Access Token**.
2. Fill in the form:

   | Field | Value |
   |--|--|
   | Token name | `a11y-sentinel GitHub release` |
   | Bypass two-factor authentication | **Checked.** Without it, the release workflow can't publish, because CI can't type a 2FA code. |
   | Expiration | **7 days.** Long enough for the first release. You'll replace or remove the token afterwards (step 5). |
   | Packages and scopes > Permissions | **Read and write** |
   | Packages and scopes > Select packages | **All packages.** A token can't be limited to a package that doesn't exist yet. Narrow it after the first release. |
   | Organizations | **No access** |
   | Allowed IP ranges | Leave empty. GitHub's runners use changing IPs. |

3. Click **Generate token** and copy it. npm shows it only once. It starts with `npm_`.

> Never paste the token into a chat, an issue, a commit or a file. It goes only into GitHub's secret box in the next step.

## 3. Save the token as the `NPM_TOKEN` repository secret

1. Open <https://github.com/shankarsridhar/a11y-sentinel/settings/secrets/actions>, which is the repo's **Settings** > **Secrets and variables** > **Actions**.
2. Click **New repository secret**.
3. Name: `NPM_TOKEN`. It must match exactly, in capitals, because `.github/workflows/release.yml` reads `secrets.NPM_TOKEN`.
4. Secret: paste the token, then click **Add secret**.
5. Clear the token from your clipboard by copying something else.

## 4. Tell Claude it's done

Say "npm token is set up". Don't include the token. Claude can't see the secret's value, only that it exists, and that's all it needs.

---

## What happens next

1. **Claude asks you before the release.** It shows the version (`0.1.0` for the first release) and what's in it.
2. **After your yes, Claude** moves the Unreleased changelog notes under 0.1.0 (through the usual pull request), then tags `main` as `v0.1.0` and pushes the tag.
3. **The Release workflow publishes.** On the tag push it runs lint, typecheck and tests, checks that the tag matches `package.json`, and runs `npm publish --provenance --access public`. Watch it under the repo's **Actions** tab > **Release**.
4. **Claude creates the GitHub release `v0.1.0`** from the tag. `uses: shankarsridhar/a11y-sentinel@v0.1.0` resolves from the tag itself, and the release shows the notes on GitHub.
5. **Check it worked:**
   - <https://www.npmjs.com/package/a11y-sentinel> shows 0.1.0 with a "Provenance" badge.
   - `npx a11y-sentinel@latest --version` prints `0.1.0`.

Later releases work the same way: Claude bumps the version and asks you first.

## 5. After the first release (do one of these)

**Option A, recommended: switch to trusted publishing and delete the token.** npm then trusts the GitHub workflow directly, so there's no token to leak or expire.

1. On npmjs.com: package **a11y-sentinel** > **Settings** > **Trusted Publisher** > **GitHub Actions**.
2. Fill in: owner `shankarsridhar`, repository `a11y-sentinel`, workflow filename `release.yml`. Leave environment empty.
3. Tell Claude. Claude updates the workflow, which needs npm 11.5.1 or newer and no `NODE_AUTH_TOKEN`, through a pull request.
4. Once a release has gone out that way, delete the npm token (**Access Tokens** > the token > **Delete**) and the `NPM_TOKEN` secret on GitHub.
5. Optional: in the package's **Settings** > **Publishing access**, choose "Require two-factor authentication and disallow tokens".

**Option B: keep a token.** Create a new granular token like the one in step 2, but select only the `a11y-sentinel` package, with up to 90 days' expiry. Replace the `NPM_TOKEN` secret with it and delete the 7-day token. You'll need to renew it before each expiry.

---

## If something goes wrong

| What you see | What it means |
|--|--|
| Release workflow fails with `ENEEDAUTH` or `401` | The secret is missing, misnamed or expired. Repeat step 3. |
| `403 ... two-factor authentication` | The token was created without **Bypass two-factor authentication**. Make a new one. |
| `403 ... You do not have permission to publish` | Someone else took the name. Tell Claude, which will suggest a scoped name like `@shankarsridhar/a11y-sentinel`. |
| "Check the tag matches package.json" fails | The tag and the version differ. Claude fixes this; nothing is published. |

When you're done with this guide, delete the branch: **Branches** page > trash icon next to `setup/npm-publishing`, or `git push origin --delete setup/npm-publishing`.
