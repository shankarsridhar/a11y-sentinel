import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { SentinelConfig, RouteConfig } from './types.js';
import * as logger from '../utils/logger.js';

let activeBrowser: Browser | null = null;

function registerCleanup() {
  const cleanup = async () => {
    if (activeBrowser) {
      await activeBrowser.close().catch(() => {});
      activeBrowser = null;
    }
  };
  process.on('SIGINT', () => { cleanup().then(() => process.exit(130)); });
  process.on('SIGTERM', () => { cleanup().then(() => process.exit(143)); });
}

/** Thrown when Chromium can't be launched; the message says what to do. */
export class BrowserLaunchError extends Error {}

export interface LaunchOptions {
  /** Called right before a first-run Chromium download, e.g. to stop a spinner. */
  onInstallStart?: () => void;
}

export function isMissingBrowserError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /Executable doesn't exist|browserType\.launch: .*not found|please run the following command to download new browsers/i.test(msg);
}

/**
 * The CLI of the exact Playwright copy this package depends on. Running
 * `npx playwright` instead could fetch a different Playwright version that
 * downloads a Chromium build our copy can't use.
 */
export function bundledPlaywrightCli(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve('playwright/package.json')), 'cli.js');
}

function bundledPlaywrightVersion(): string {
  const require = createRequire(import.meta.url);
  return (require('playwright/package.json') as { version: string }).version;
}

/** Downloads the Chromium build this package needs; `withDeps` also installs Linux system libraries. */
export function installChromium(withDeps = false): boolean {
  const args = [bundledPlaywrightCli(), 'install', ...(withDeps ? ['--with-deps'] : []), 'chromium'];
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  return result.status === 0;
}

export async function launchBrowser(options: LaunchOptions = {}): Promise<Browser> {
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    if (!isMissingBrowserError(err)) throw launchFailure(err);

    options.onInstallStart?.();
    logger.info('First run: downloading Chromium for a11y-sentinel (one time, about 150 MB)...');
    if (!installChromium()) {
      throw new BrowserLaunchError(
        'Could not download Chromium. Check your network or proxy, then run:\n' +
        '  npx a11y-sentinel install-browser',
      );
    }
    try {
      browser = await chromium.launch({ headless: true });
    } catch (retryErr) {
      throw launchFailure(retryErr);
    }
  }
  activeBrowser = browser;
  registerCleanup();
  return browser;
}

function launchFailure(err: unknown): BrowserLaunchError {
  const firstLine = (err instanceof Error ? err.message : String(err)).split('\n')[0];
  const linuxHint = process.platform === 'linux'
    ? `\nOn Linux this is usually missing system libraries. Install them with:\n  sudo npx playwright@${bundledPlaywrightVersion()} install-deps chromium`
    : '';
  return new BrowserLaunchError(`Chromium failed to launch: ${firstLine}${linuxHint}`);
}

export async function createContext(
  browser: Browser,
  config: SentinelConfig,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });

  if (config.auth?.type === 'header') {
    // Only send the header to the audited site and its subdomains, never to
    // third-party hosts (CDNs, analytics) that the page loads.
    const { name, value } = config.auth;
    const baseUrl = config.baseUrl;
    await context.route('**/*', async (route) => {
      const request = route.request();
      if (isSameSite(request.url(), baseUrl)) {
        return route.continue({ headers: { ...(await request.allHeaders()), [name]: value } });
      }
      return route.continue();
    });
  }

  if (config.auth) {
    if (config.auth.type === 'cookie') {
      const url = new URL(config.baseUrl);
      await context.addCookies([{
        name: config.auth.name,
        value: config.auth.value,
        domain: url.hostname,
        path: '/',
      }]);
    }
  }

  return context;
}

/**
 * True when `url` is on the audited site: the same host as `baseUrl`, its
 * `www.` twin, or a subdomain (api.example.com for example.com). An https
 * base never matches plain http, so a token is never sent unencrypted.
 */
export function isSameSite(url: string, baseUrl: string): boolean {
  let target: URL;
  let base: URL;
  try {
    target = new URL(url);
    base = new URL(baseUrl);
  } catch {
    return false;
  }
  if (target.protocol !== base.protocol) return false;
  const domain = base.hostname.replace(/^www\./, '');
  return target.hostname === domain || target.hostname.endsWith(`.${domain}`);
}

export async function navigateToRoute(
  page: Page,
  baseUrl: string,
  route: RouteConfig,
): Promise<void> {
  const url = new URL(route.path, baseUrl).href;
  logger.debug(`Navigating to ${url}`);
  const waitUntil = route.waitFor ?? 'domcontentloaded';
  await page.goto(url, { waitUntil, timeout: 30_000 });
}

export async function closeBrowser(browser: Browser): Promise<void> {
  await browser.close().catch(() => {});
  if (activeBrowser === browser) activeBrowser = null;
}
