import { createInterface } from 'node:readline';
import type { Browser } from 'playwright';
import { launchHeadedBrowser, closeBrowser } from '../../core/browser.js';
import { DEFAULT_SESSION_PATH, saveSession } from '../../core/session.js';
import { normalizeUrl, UsageError } from './audit.js';
import * as logger from '../../utils/logger.js';

interface LoginOptions {
  session?: string;
}

function fail(message: string): never {
  logger.error(message);
  process.exit(2);
}

/** Resolves on Enter; resolves 'closed' if stdin ends (for example Ctrl+D). */
function waitForEnter(): Promise<'enter' | 'closed'> {
  // terminal: false keeps Ctrl+C a normal signal, so the browser cleanup runs.
  const rl = createInterface({ input: process.stdin, terminal: false });
  return new Promise((resolve) => {
    let done = false;
    rl.once('line', () => { done = true; rl.close(); resolve('enter'); });
    rl.once('close', () => { if (!done) resolve('closed'); });
  });
}

function waitForDisconnect(browser: Browser): Promise<'disconnected'> {
  return new Promise((resolve) => browser.once('disconnected', () => resolve('disconnected')));
}

/**
 * Opens a visible browser at `url`, waits while the user signs in by hand
 * (so SSO and MFA work), then saves the session for later audits.
 */
export async function runLogin(url: string, opts: LoginOptions) {
  if (!process.stdin.isTTY) {
    fail('login opens a browser window for you to sign in, so it needs an interactive terminal. In CI, use a token instead: https://github.com/shankarsridhar/a11y-sentinel/blob/main/docs/sign-in.md');
  }

  let target: string;
  try {
    target = normalizeUrl(url);
  } catch (err) {
    fail(err instanceof UsageError ? err.message : `Invalid URL "${url}": ${(err as Error).message}`);
  }
  const sessionPath = opts.session ?? DEFAULT_SESSION_PATH;

  let browser: Browser;
  try {
    browser = await launchHeadedBrowser();
  } catch (err) {
    fail((err as Error).message);
  }

  try {
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    const disconnected = waitForDisconnect(browser);
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((err: Error) => {
      logger.warn(`Could not open ${target} (${err.message.split('\n')[0]}). You can type the address in the browser window.`);
    });

    logger.info('A browser window is open. Sign in there, then come back here and press Enter to save the session.');
    logger.info('Press Ctrl+C to cancel.');

    const outcome = await Promise.race([waitForEnter(), disconnected]);
    if (outcome !== 'enter') {
      fail('The browser closed before you pressed Enter, so nothing was saved. Run login again, and press Enter here once you are signed in.');
    }

    const state = await context.storageState({ indexedDB: true });
    saveSession(sessionPath, state);
  } finally {
    await closeBrowser(browser);
  }

  logger.success(`Saved the session to ${sessionPath}.`);
  console.log(`\n  Audit signed-in pages with:\n    npx a11y-sentinel ${target} --session ${sessionPath}\n`);
  logger.warn(`${sessionPath} works like a password: keep it out of git and CI logs. Sign in with a test account, not your own.`);
  process.exit(0);
}
