import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { createContext } from '../../src/core/browser.js';
import { saveSession } from '../../src/core/session.js';
import type { SentinelConfig } from '../../src/core/types.js';

let browser: Browser;
let server: Server;
let baseUrl: string;
let dir: string;

beforeAll(async () => {
  // Echoes what the browser sent, and reads a token from localStorage, the
  // two places sign-in state usually lives.
  server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><html lang="en"><title>t</title><body>
      <p id="cookie">${(req.headers.cookie ?? '').replace(/[<>&]/g, '')}</p>
      <p id="token"></p>
      <script>document.getElementById('token').textContent = localStorage.getItem('token') || ''</script>
    </body></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  dir = mkdtempSync(join(tmpdir(), 'a11y-session-browser-'));
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  server?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('saved session', () => {
  it('restores cookies and localStorage from a session saved by login', async () => {
    const path = join(dir, '.a11y-sentinel', 'session.json');
    saveSession(path, {
      cookies: [{ name: 'sid', value: 'abc', domain: 'localhost', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }],
      origins: [{ origin: baseUrl, localStorage: [{ name: 'token', value: 'xyz' }] }],
    });
    const config: SentinelConfig = { baseUrl, routes: [{ path: '/', name: 'Home' }], auth: { type: 'session', path } };

    const context = await createContext(browser, config);
    const page = await context.newPage();
    await page.goto(`${baseUrl}/account`);
    expect(await page.textContent('#cookie')).toBe('sid=abc');
    expect(await page.textContent('#token')).toBe('xyz');
    await context.close();
  });

  it('round-trips: what a signed-in context saves, a new context restores', async () => {
    const signIn = await browser.newContext();
    const page = await signIn.newPage();
    await page.goto(baseUrl);
    await signIn.addCookies([{ name: 'sid', value: 'fresh', url: baseUrl }]);
    await page.evaluate(() => localStorage.setItem('token', 'from-login'));
    const path = join(dir, 'roundtrip.json');
    saveSession(path, await signIn.storageState({ indexedDB: true }));
    await signIn.close();

    const context = await createContext(browser, { baseUrl, routes: [{ path: '/', name: 'Home' }], auth: { type: 'session', path } });
    const audited = await context.newPage();
    await audited.goto(baseUrl);
    expect(await audited.textContent('#cookie')).toBe('sid=fresh');
    expect(await audited.textContent('#token')).toBe('from-login');
    await context.close();
  });
});
