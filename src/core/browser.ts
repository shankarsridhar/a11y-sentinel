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

/** A command users can paste that installs the same Chromium build this package uses. */
export function manualInstallCommand(subcommand = 'install chromium'): string {
  const require = createRequire(import.meta.url);
  const { version } = require('playwright/package.json') as { version: string };
  return `npx playwright@${version} ${subcommand}`;
}

function installChromium(): boolean {
  const result = spawnSync(process.execPath, [bundledPlaywrightCli(), 'install', 'chromium'], {
    stdio: 'inherit',
  });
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
        `  ${manualInstallCommand()}`,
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
    ? `\nOn Linux this is usually missing system libraries. Install them with:\n  sudo ${manualInstallCommand('install-deps chromium')}`
    : '';
  return new BrowserLaunchError(`Chromium failed to launch: ${firstLine}${linuxHint}`);
}

export async function createContext(
  browser: Browser,
  config: SentinelConfig,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    extraHTTPHeaders: config.auth?.type === 'header'
      ? { [config.auth.name]: config.auth.value }
      : undefined,
  });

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
