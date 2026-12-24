import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, readFileSync, statSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  saveSession, readSession, sessionWarning, signInRedirect, SessionError, type SessionState,
} from '../../src/core/session.js';

const dirs: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'a11y-session-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function cookie(domain: string, expires: number) {
  return { name: 'sid', value: 'x', domain, path: '/', expires, httpOnly: true, secure: true, sameSite: 'Lax' as const };
}
const NOW = Date.parse('2026-12-24T00:00:00Z');
const FUTURE = NOW / 1000 + 3600;
const PAST = NOW / 1000 - 3600;

describe('saveSession', () => {
  it('creates the folder with a .gitignore and a file only the user can read', () => {
    const path = join(tempDir(), '.a11y-sentinel', 'session.json');
    const state: SessionState = { cookies: [cookie('example.com', FUTURE)], origins: [] };
    saveSession(path, state);
    expect(JSON.parse(readFileSync(path, 'utf-8'))).toEqual(state);
    expect(readFileSync(join(path, '..', '.gitignore'), 'utf-8')).toContain('*');
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('leaves an existing folder\'s files alone', () => {
    const dir = tempDir();
    saveSession(join(dir, 'session.json'), { cookies: [], origins: [] });
    expect(existsSync(join(dir, '.gitignore'))).toBe(false);
  });

  it('adds the .gitignore to an existing default folder that lacks one', () => {
    const dir = join(tempDir(), '.a11y-sentinel');
    mkdirSync(dir);
    saveSession(join(dir, 'session.json'), { cookies: [], origins: [] });
    expect(existsSync(join(dir, '.gitignore'))).toBe(true);
  });

  const hasGit = spawnSync('git', ['--version']).status === 0;
  it.skipIf(!hasGit)('warns when git would not ignore the saved file', () => {
    const repo = tempDir();
    spawnSync('git', ['init', '-q'], { cwd: repo });
    expect(saveSession(join(repo, 'admin.json'), { cookies: [], origins: [] })).toMatch(/git does not ignore/);
    expect(saveSession(join(repo, '.a11y-sentinel', 'session.json'), { cookies: [], origins: [] })).toBeNull();
  });
});

describe('readSession', () => {
  it('tells you to run login when the file is missing', () => {
    expect(() => readSession(join(tempDir(), 'nope.json'))).toThrow(/Sign in first:[\s\S]*login/);
  });
  it('rejects a file that is not a saved session', () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'bad.json'), '{"hello": 1}');
    writeFileSync(join(dir, 'broken.json'), 'not json');
    expect(() => readSession(join(dir, 'bad.json'))).toThrow(SessionError);
    expect(() => readSession(join(dir, 'broken.json'))).toThrow(/not valid JSON/);
  });
  it('reads a saved session', () => {
    const dir = tempDir();
    mkdirSync(join(dir, 's'));
    const state: SessionState = { cookies: [cookie('.example.com', FUTURE)], origins: [] };
    saveSession(join(dir, 's', 'session.json'), state);
    expect(readSession(join(dir, 's', 'session.json'))).toEqual(state);
  });
});

describe('sessionWarning', () => {
  it('is quiet when a cookie for the site is still valid', () => {
    const state = { cookies: [cookie('.example.com', FUTURE), cookie('example.com', PAST)], origins: [] };
    expect(sessionWarning(state, 'https://app.example.com', NOW)).toBeNull();
  });
  it('does not apply a host-only cookie to subdomains', () => {
    const state = { cookies: [cookie('example.com', FUTURE)], origins: [] };
    expect(sessionWarning(state, 'https://www.example.com', NOW)).toMatch(/nothing for www\.example\.com/);
  });
  it('treats session cookies (no expiry) as valid', () => {
    expect(sessionWarning({ cookies: [cookie('example.com', -1)], origins: [] }, 'https://example.com', NOW)).toBeNull();
  });
  it('warns when every cookie for the site has expired', () => {
    const state = { cookies: [cookie('example.com', PAST)], origins: [] };
    expect(sessionWarning(state, 'https://example.com', NOW)).toMatch(/expired/);
  });
  it('warns when nothing was saved for the site', () => {
    const state = { cookies: [cookie('other.com', FUTURE)], origins: [] };
    expect(sessionWarning(state, 'https://example.com', NOW)).toMatch(/nothing for example\.com/);
  });
  it('counts saved local storage for the site as usable', () => {
    const state = { cookies: [cookie('example.com', PAST)], origins: [{ origin: 'https://www.example.com', localStorage: [{ name: 't', value: 'x' }] }] };
    expect(sessionWarning(state, 'https://example.com', NOW)).toBeNull();
  });
});

describe('signInRedirect', () => {
  it('flags a redirect to a sign-in path on the same site', () => {
    expect(signInRedirect('https://example.com/account', 'https://example.com/login?next=%2Faccount'))
      .toBe('https://example.com/login');
    expect(signInRedirect('https://example.com/a', 'https://example.com/users/sign-in')).not.toBeNull();
  });
  it('flags a redirect to an identity provider or a sign-in host', () => {
    expect(signInRedirect('https://app.example.com/', 'https://acme.okta.com/app/x')).not.toBeNull();
    expect(signInRedirect('https://app.example.com/', 'https://login.microsoftonline.com/common')).not.toBeNull();
    expect(signInRedirect('https://app.example.com/', 'https://auth.example.com/')).not.toBeNull();
  });
  it('ignores ordinary redirects', () => {
    expect(signInRedirect('https://example.com/', 'https://www.example.com/en-us/')).toBeNull();
    expect(signInRedirect('https://example.com/blog', 'https://example.com/blog/')).toBeNull();
    expect(signInRedirect('https://example.com/authors', 'https://example.com/authors/jo')).toBeNull();
  });
  it('still catches a /login redirect on a site whose host looks like sign-in', () => {
    expect(signInRedirect('https://auth.example.com/billing', 'https://auth.example.com/login')).not.toBeNull();
    expect(signInRedirect('https://account.example.com/billing', 'https://account.example.com/login')).not.toBeNull();
  });
  it('does not treat account or profile pages as sign-in pages', () => {
    expect(signInRedirect('https://app.example.com/', 'https://accounts.example.com/profile')).toBeNull();
  });
  it('ignores pages that were sign-in pages to begin with', () => {
    expect(signInRedirect('https://example.com/login', 'https://example.com/login?error=1')).toBeNull();
  });
});
