# Run it on your machine

## Audit your dev server

Start your app as usual, then point a11y-sentinel at it:

```bash
npx a11y-sentinel localhost:3000
```

`localhost` addresses use `http://`. Add `--open` to see the HTML report.

To audit several pages, list them in a config file (`npx a11y-sentinel init` creates one) with `baseUrl: "http://localhost:3000"`, then run `npx a11y-sentinel`.

## Check before every push

An audit needs a running site and takes a while, so run it before `git push` rather than on every commit. Save this as `.git/hooks/pre-push` and make it executable (`chmod +x .git/hooks/pre-push`):

```sh
#!/bin/sh
# Audit the local dev server before pushing. Skip once with: git push --no-verify
URL="${A11Y_URL:-http://localhost:3000}"

if ! curl -sS -o /dev/null "$URL" 2>/dev/null; then
  echo "a11y-sentinel: can't reach $URL, skipping the accessibility check."
  exit 0
fi

npx --yes a11y-sentinel "$URL"
```

The push stops when the audit fails ([exit codes](reference.md#exit-codes)). When the dev server can't be reached, the hook skips the check rather than blocking you.

<details>
<summary>Share the hook with your team (Husky)</summary>

`.git/hooks` isn't committed. To share the hook, use [Husky](https://typicode.github.io/husky/):

```bash
npx husky init
```

Then put the script above (without the `#!/bin/sh` line) in `.husky/pre-push` and commit it.

</details>
