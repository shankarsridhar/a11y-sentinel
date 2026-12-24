import { createInterface } from 'node:readline';
import type { Browser } from 'playwright';
import { launchHeadedBrowser, closeBrowser } from '../../core/browser.js';
import { DEFAULT_SESSION_PATH, saveSession, sessionWarning } from '../../core/session.js';
import { normalizeUrl, UsageError } from './audit.js';
import * as logger from '../../utils/logger.js';

interface LoginOptions {
  session?: string;
}

function fail(message: string): never {
  logger.error(message);
  process.exit(2);
}

/**
 * Listens to the terminal from the start, but only counts an Enter pressed
 * after `arm()`, so a key pressed while the page was still loading can't
 * save a session before the user has signed in. Resolves 'closed' if stdin
 * ends (for example Ctrl+D).
 */
function enterKey(): { arm: () => void; pressed: Promise<'enter' | 'closed'> } {
  // terminal: false keeps Ctrl+C a normal signal, so the browser cleanup runs.
  const rl = createInterface({ input: process.stdin, terminal: false });
  let armed = false;
  const pressed = new Promise<'enter' | 'closed'>((resolve) => {
    let done = false;
    rl.on('line', () => {
      if (!armed) return;
      done = true;
      rl.close();
      resolve('enter');
    });
    rl.once('close', () => { if (!done) resolve('closed'); });
  });
  return { arm: () => { armed = true; }, pressed };
}

function shellQuote(arg: string): string {
  return /^[\w./:@%+=-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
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

  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    fail('login opens a browser window, and this Linux session has no display (for example over SSH). Run it on a desktop, then copy the session file, or use a token: https://github.com/shankarsridhar/a11y-sentinel/blob/main/docs/sign-in.md');
  }

  let browser: Browser;
  try {
    browser = await launchHeadedBrowser();
  } catch (err) {
    fail((err as Error).message);
  }

  const enter = enterKey();
  let saved = false;
  let siteWarning: string | null = null;
  let gitWarning: string | null = null;
  try {
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    const disconnected = waitForDisconnect(browser);
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60_000 }).catch((err: Error) => {
      logger.warn(`Could not open ${target} (${err.message.split('\n')[0]}). You can type the address in the browser window.`);
    });

    logger.info('A browser window is open. Sign in there, then come back here and press Enter to save the session.');
    logger.info('Press Ctrl+C to cancel.');
    enter.arm();

    if (await Promise.race([enter.pressed, disconnected]) === 'enter') {
      const state = await context.storageState({ indexedDB: true });
      siteWarning = sessionWarning(state, target);
      gitWarning = saveSession(sessionPath, state);
      saved = true;
    }
  } finally {
    await closeBrowser(browser);
  }

  if (!saved) {
    fail('Nothing was saved: the browser closed (or input ended) before you pressed Enter. Run login again, and press Enter here once you are signed in.');
  }
  logger.success(`Saved the session to ${sessionPath}.`);
  if (siteWarning) logger.warn(siteWarning);
  console.log(`\n  Audit signed-in pages with:\n    npx a11y-sentinel ${target} --session ${shellQuote(sessionPath)}\n`);
  if (gitWarning) logger.warn(gitWarning);
  logger.warn(`${sessionPath} works like a password: keep it out of git and CI logs. Sign in with a test account, not your own.`);
  process.exit(0);
}
