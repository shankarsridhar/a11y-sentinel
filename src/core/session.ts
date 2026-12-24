import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BrowserContext } from 'playwright';

/** Where `a11y-sentinel login` saves the session unless told otherwise. */
export const DEFAULT_SESSION_PATH = '.a11y-sentinel/session.json';

/** Playwright storage state: cookies plus per-origin storage. */
export type SessionState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** A session file that is missing or unreadable; the message says what to do. */
export class SessionError extends Error {}

/**
 * Writes the session readable only by the current user. When this creates
 * the folder, it also puts a `.gitignore` in it, so the session is never
 * committed and the user's own .gitignore needs no change.
 */
export function saveSession(path: string, state: SessionState): void {
  const dir = dirname(path);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.gitignore'), '# Saved sign-in sessions are credentials; never commit them.\n*\n');
  }
  writeFileSync(path, JSON.stringify(state, null, 2), { mode: 0o600 });
  chmodSync(path, 0o600);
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

/** True when a cookie set for `cookieDomain` is sent to `hostname`. */
function cookieApplies(cookieDomain: string, hostname: string): boolean {
  const d = cookieDomain.replace(/^\./, '');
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
const SIGN_IN_HOST_LABELS = new Set(['login', 'signin', 'sso', 'auth', 'accounts', 'account', 'id', 'idp']);
const IDENTITY_PROVIDERS = [
  'okta.com', 'oktapreview.com', 'auth0.com', 'microsoftonline.com', 'onelogin.com', 'pingidentity.com',
  'duosecurity.com', 'accounts.google.com', 'login.live.com',
];

function looksLikeSignIn(url: URL): boolean {
  const host = url.hostname;
  if (IDENTITY_PROVIDERS.some((d) => host === d || host.endsWith(`.${d}`))) return true;
  if (SIGN_IN_HOST_LABELS.has(host.split('.')[0])) return true;
  return url.pathname.split('/').some((seg) => SIGN_IN_PATH_SEGMENTS.has(seg.toLowerCase()));
}

/**
 * When a signed-in audit lands on a sign-in page it didn't ask for, the
 * session or token has stopped working and the results would describe the
 * sign-in page. Returns the page it landed on, or null when all is well.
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
  if (looksLikeSignIn(requested)) return null;
  return looksLikeSignIn(final) ? `${final.origin}${final.pathname}` : null;
}
