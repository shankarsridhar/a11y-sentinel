#!/usr/bin/env node
import { Command } from 'commander';
import { runInit } from './commands/init.js';
import { runValidateConfig } from './commands/validate-config.js';
import { runAudit } from './commands/audit.js';
import { runLogin } from './commands/login.js';
import { DEFAULT_SESSION_PATH } from '../core/session.js';
import { DEFAULT_CONFIG_FILENAME } from '../config/defaults.js';
import { banner } from './ui.js';
import { VERSION } from '../version.js';
import { installChromium } from '../core/browser.js';
import * as logger from '../utils/logger.js';

const program = new Command();

program
  .name('a11y-sentinel')
  .version(VERSION)
  .description('Accessibility audits in a real browser: axe-core plus keyboard, form and modal testing')
  .addHelpText('after', `
Examples:
  $ npx a11y-sentinel https://example.com
  $ npx a11y-sentinel https://example.com --format terminal,html --open
  $ npx a11y-sentinel init && npx a11y-sentinel audit --config ${DEFAULT_CONFIG_FILENAME}
  $ npx a11y-sentinel login https://app.example.com && npx a11y-sentinel https://app.example.com/account --session ${DEFAULT_SESSION_PATH}

Exit codes: 0 pass, 1 thresholds exceeded, 2 could not run, 3 results incomplete`);

program
  .command('audit', { isDefault: true })
  .description('Run an accessibility audit (the default command)')
  .argument('[url]', 'URL to audit (same as --url)')
  .option('-u, --url <url>', 'Single URL to audit')
  .option('-c, --config <path>', `Path to config file (default: ./${DEFAULT_CONFIG_FILENAME} if it exists)`)
  .option('-f, --format <formats>', 'Output formats, comma-separated: terminal,json,html')
  .option('-l, --layer <layer>', 'Run one layer only: axe-core or interaction')
  .option('-o, --output-dir <path>', 'Output directory (default: ./a11y-reports)')
  .option('--open', 'Open the HTML report when done (adds html to --format)')
  .option('-s, --session <path>', 'Use a session saved by the login command (replaces auth in the config)')
  .option('-v, --verbose', 'Enable verbose logging')
  .action(async (url: string | undefined, opts) => {
    banner();
    await runAudit({ ...opts, url: opts.url ?? url });
  });

program
  .command('login')
  .description('Sign in by hand in a browser window and save the session for audits of signed-in pages')
  .argument('<url>', 'Page to open for signing in')
  .option('-s, --session <path>', 'Where to save the session', DEFAULT_SESSION_PATH)
  .action(async (url: string, opts: { session: string }) => {
    banner();
    await runLogin(url, opts);
  });

program
  .command('init')
  .description(`Create a starter ${DEFAULT_CONFIG_FILENAME} config file`)
  .action(() => {
    banner();
    runInit();
  });

program
  .command('validate-config')
  .description('Validate an a11y-sentinel config file')
  .option('-c, --config <path>', 'Path to config file', DEFAULT_CONFIG_FILENAME)
  .action((opts) => {
    banner();
    runValidateConfig(opts.config);
  });

program
  .command('install-browser')
  .description('Download the Chromium build a11y-sentinel uses (the audit also does this on first run)')
  .option('--with-deps', 'Also install the system libraries Chromium needs (Linux, usually with sudo)')
  .action((opts: { withDeps?: boolean }) => {
    process.exit(installChromium(Boolean(opts.withDeps)) ? 0 : 2);
  });

program.parseAsync().catch((err: unknown) => {
  logger.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
});
