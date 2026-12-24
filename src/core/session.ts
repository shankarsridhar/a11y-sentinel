import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { BrowserContext } from 'playwright';

/** Where `a11y-sentinel login` saves the session unless told otherwise. */
export const DEFAULT_SESSION_PATH = '.a11y-sentinel/session.json';

/** Playwright storage state: cookies plus per-origin storage. */
export type SessionState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** A session file that is missing or unreadable; the message says what to do. */
export class SessionError extends Error {}

const SESSION_DIR = dirname(DEFAULT_SESSION_PATH);

/**
 * Writes the session readable only by the current user. A folder this
 * creates, and the default `.a11y-sentinel/` folder, get a `.gitignore` that
 * ignores everything in them, so the user's own .gitignore needs no change.
 * Returns a warning when the file still isn't ignored by git, else null.
 */
export function saveSession(path: string, state: SessionState): string | null {
  const dir = dirname(path);
  const created = !existsSync(dir);
  if (created) mkdirSync(dir, { recursive: true });
  const gitignore = join(dir, '.gitignore');
  if ((created || basename(dir) === SESSION_DIR) && !existsSync(gitignore)) {
    writeFileSync(gitignore, '# Saved sign-in sessions are credentials; never commit them.\n*\n');
  }
  writeFileSync(path, JSON.stringify(state, null, 2), { mode: 0o600 });
  chmodSync(path, 0o600);
  return gitIgnoreWarning(path);
}

/** Warns when `path` sits in a git repository and git would not ignore it. */
function gitIgnoreWarning(path: string): string | null {
  const result = spawnSync('git', ['check-ignore', '-q', '--', basename(path)], { cwd: dirname(path), stdio: 'ignore' });
  // 0: ignored. 1: not ignored. Anything else: not a repository, or no git.
  if (result.status !== 1) return null;
  return `git does not ignore ${path}, so it could be committed. Add it to .gitignore, or save sessions in ${SESSION_DIR}/ (the default), which ignores itself.`;
}

export function readSession(path: string): SessionState {
  if (!existsSync(path)) {
    throw new SessionError(
      `No saved session at ${path}. Sign in first:\n  npx a11y-sentinel login <url>` +
      (path === DEFAULT_SESSION_PATH ? '' : ` --session ${path}`),
    );
  }
  let state: unknown;
  try {
    state = JSON.parse(readFileSync(path, 'utf-8'));
  } catch {
    throw new SessionError(`${path} is not a saved session (not valid JSON). Run "npx a11y-sentinel login <url>" to create one.`);
  }
  const s = state as Partial<SessionState> | null;
  if (!s || !Array.isArray(s.cookies) || !Array.isArray(s.origins)) {
    throw new SessionError(`${path} is not a session saved by "a11y-sentinel login". Run login to create one.`);
  }
  return s as SessionState;
}

function siteDomain(hostname: string): string {
  return hostname.replace(/^www\./, '');
}

/**
 * True when a cookie saved for `cookieDomain` is sent to `hostname`. A domain
 * with a leading dot also covers subdomains; without one it is host-only.
 */
function cookieApplies(cookieDomain: string, hostname: string): boolean {
  if (!cookieDomain.startsWith('.')) return hostname === cookieDomain;
  const d = cookieDomain.slice(1);
  return hostname === d || hostname.endsWith(`.${d}`);
}

/**
 * A warning when the saved session can't sign in to `baseUrl`: nothing was
 * saved for that site, or every cookie for it has expired. Null when it
 * looks usable. Sessions are checked again per page by `signInRedirect`.
 */
export function sessionWarning(state: SessionState, baseUrl: string, now = Date.now()): string | null {
  const base = new URL(baseUrl);
  const cookies = state.cookies.filter((c) => cookieApplies(c.domain, base.hostname));
  const origins = state.origins.filter((o) => {
    try {
      return siteDomain(new URL(o.origin).hostname) === siteDomain(base.hostname);
    } catch {
      return false;
    }
  });
  if (cookies.length === 0 && origins.length === 0) {
    return `The saved session has nothing for ${base.hostname}. Did you sign in on a different site? Run login again with this site's URL.`;
  }
  const expired = cookies.length > 0 && origins.length === 0 &&
    cookies.every((c) => c.expires !== -1 && c.expires * 1000 < now);
  if (expired) {
    return `Every saved cookie for ${base.hostname} has expired, so the audit will probably see signed-out pages. Run login again.`;
  }
  return null;
}

const SIGN_IN_PATH_SEGMENTS = new Set([
  'login', 'log-in', 'logon', 'signin', 'sign-in', 'sign_in', 'sso', 'oauth', 'oauth2', 'authorize', 'auth', 'saml',
]);
const SIGN_IN_HOST_LABELS = new Set(['login', 'signin', 'sso', 'auth', 'idp']);
const IDENTITY_PROVIDERS = [
  'okta.com', 'oktapreview.com', 'auth0.com', 'microsoftonline.com', 'onelogin.com', 'pingidentity.com',
  'duosecurity.com', 'accounts.google.com', 'login.live.com',
];

function signInHost(url: URL): boolean {
  const host = url.hostname;
  return IDENTITY_PROVIDERS.some((d) => host === d || host.endsWith(`.${d}`)) ||
    SIGN_IN_HOST_LABELS.has(host.split('.')[0]);
}

function signInPath(url: URL): boolean {
  return url.pathname.split('/').some((seg) => SIGN_IN_PATH_SEGMENTS.has(seg.toLowerCase()));
}

/**
 * When a signed-in audit lands on a sign-in page it didn't ask for, the
 * session or token has stopped working and the results would describe the
 * sign-in page. Returns the page it landed on, or null when all is well.
 * Host and path are judged separately, so a site that lives on a sign-in
 * looking host (auth.example.com) still catches a redirect to its /login.
 */
export function signInRedirect(requestedUrl: string, finalUrl: string): string | null {
  let requested: URL;
  let final: URL;
  try {
    requested = new URL(requestedUrl);
    final = new URL(finalUrl);
  } catch {
    return null;
  }
  const movedToSignInHost = final.hostname !== requested.hostname && signInHost(final) && !signInHost(requested);
  const movedToSignInPath = signInPath(final) && !signInPath(requested);
  return movedToSignInHost || movedToSignInPath ? `${final.origin}${final.pathname}` : null;
}
