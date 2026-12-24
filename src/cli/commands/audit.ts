import { existsSync } from 'node:fs';
import { loadConfig, ConfigError } from '../../config/loader.js';
import { DEFAULT_CONFIG_FILENAME } from '../../config/defaults.js';
import { setVerbose } from '../../utils/logger.js';
import * as logger from '../../utils/logger.js';
import type { SentinelConfig } from '../../core/types.js';
import { readSession, sessionWarning, SessionError } from '../../core/session.js';

interface AuditOptions {
  url?: string;
  config?: string;
  format?: string;
  layer?: string;
  outputDir?: string;
  open?: boolean;
  session?: string;
  verbose?: boolean;
}

function deriveRouteName(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const name = pathname.replace(/^\//, '').replace(/\.\w+$/, '') || 'home';
    return name.charAt(0).toUpperCase() + name.slice(1);
  } catch {
    return 'Page';
  }
}

const FORMATS = ['terminal', 'json', 'html'] as const;
const LAYERS = ['axe-core', 'interaction'] as const;
type Format = typeof FORMATS[number];

/** Input that is neither a known command nor a URL, such as a mistyped command. */
export class UsageError extends Error {}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);

/**
 * Accepts "example.com" as well as "https://example.com". Local hosts and
 * dotless hosts with a port ("localhost:3000", "web:3000") default to http,
 * everything else to https. A bare word ("inti") is treated as a typo.
 */
export function normalizeUrl(input: string): string {
  const trimmed = input.trim();
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  let url: URL;
  if (hasScheme) {
    url = new URL(trimmed);
  } else {
    url = new URL(`https://${trimmed}`);
    const hasPort = url.port !== '' || /^[^/]+:\d+/.test(trimmed);
    if (LOCAL_HOSTS.has(url.hostname) || (hasPort && !url.hostname.includes('.'))) {
      // localhost:3000, or a service name like web:3000 inside CI or Docker
      url = new URL(`http://${trimmed}`);
    } else if (!url.hostname.includes('.') && !url.hostname.startsWith('[')) {
      throw new UsageError(
        `"${trimmed}" is not a command or a URL. Commands: audit, login, init, validate-config, install-browser. ` +
        'To audit a site, include its domain, for example example.com.',
      );
    }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Only http and https URLs can be audited (got ${url.protocol})`);
  }
  return url.href;
}

export function parseFormats(value: string): Format[] {
  const formats = value.split(',').map((f) => f.trim()).filter(Boolean);
  const unknown = formats.filter((f) => !(FORMATS as readonly string[]).includes(f));
  if (unknown.length > 0) {
    throw new Error(`Unknown format "${unknown.join(', ')}". Use one or more of: ${FORMATS.join(', ')}`);
  }
  return formats as Format[];
}

function buildConfigFromUrl(url: string, opts: AuditOptions): SentinelConfig {
  const urlObj = new URL(url);
  return {
    baseUrl: `${urlObj.protocol}//${urlObj.host}`,
    routes: [{ path: `${urlObj.pathname}${urlObj.search}`, name: deriveRouteName(url) }],
    output: {
      dir: opts.outputDir ?? './a11y-reports',
      formats: ['terminal'],
      embedScreenshots: true,
    },
  };
}

function fail(message: string): never {
  logger.error(message);
  process.exit(2);
}

export async function runAudit(opts: AuditOptions) {
  if (opts.verbose) setVerbose(true);

  let config: SentinelConfig;
  const configPath = opts.config ?? (!opts.url && existsSync(DEFAULT_CONFIG_FILENAME) ? DEFAULT_CONFIG_FILENAME : undefined);

  if (opts.url) {
    try {
      config = buildConfigFromUrl(normalizeUrl(opts.url), opts);
    } catch (err) {
      fail(err instanceof UsageError ? err.message : `Invalid URL "${opts.url}": ${(err as Error).message}`);
    }
  } else if (configPath) {
    try {
      config = loadConfig(configPath);
    } catch (err) {
      if (err instanceof ConfigError) fail(err.message);
      throw err;
    }
  } else {
    fail(
      'Nothing to audit. Pass a URL, for example:\n' +
      '  npx a11y-sentinel https://example.com\n' +
      `or create a config with "npx a11y-sentinel init" and run again.`,
    );
  }

  let formats: Format[] = config.output?.formats ?? ['terminal'];
  if (opts.format) {
    try {
      formats = parseFormats(opts.format);
    } catch (err) {
      fail((err as Error).message);
    }
  }
  if (opts.open && !formats.includes('html')) formats = [...formats, 'html'];
  config.output = { ...config.output!, formats };
  if (opts.outputDir) {
    config.output = { ...config.output!, dir: opts.outputDir };
  }

  // --session overrides any auth in the config, like other command-line options.
  if (opts.session) config.auth = { type: 'session', path: opts.session };
  if (config.auth?.type === 'session') {
    try {
      const warning = sessionWarning(readSession(config.auth.path), config.baseUrl);
      if (warning) logger.warn(warning);
    } catch (err) {
      if (err instanceof SessionError) fail(err.message);
      throw err;
    }
  }

  if (opts.layer && !(LAYERS as readonly string[]).includes(opts.layer)) {
    fail(`Unknown layer "${opts.layer}". Use ${LAYERS.join(' or ')}.`);
  }
  const layers = opts.layer
    ? [opts.layer as typeof LAYERS[number]]
    : undefined;

  // Dynamically import orchestrator to avoid circular deps at module load
  const { runAuditPipeline } = await import('../../core/orchestrator.js');
  const exitCode = await runAuditPipeline(config, { layers, open: opts.open });
  process.exit(exitCode);
}
