import { readFileSync, existsSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { ZodError } from 'zod';
import { sentinelConfigSchema, type ValidatedConfig } from './schema.js';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

function formatZodErrors(error: ZodError, filePath: string): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.join('.');
    return `  → ${path}: ${issue.message}`;
  });
  return `Config error in ${filePath}:\n${lines.join('\n')}`;
}

const ENV_REFERENCE = /\$\$\{|\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/**
 * Replaces `${NAME}` with the environment variable NAME, so secrets can come
 * from CI instead of the config file. `$${` stays as a literal `${`. A missing
 * or empty variable is an error (CI passes an unset secret as an empty
 * string). Error messages name the variable, never a value.
 */
export function interpolateEnv(
  value: string,
  field: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return value.replace(ENV_REFERENCE, (match, name: string | undefined) => {
    if (name === undefined) return '${';
    const resolved = env[name];
    if (resolved === undefined || resolved === '') {
      throw new ConfigError(
        `${field} uses \${${name}}, but the environment variable ${name} is not set or is empty.`,
      );
    }
    return resolved;
  });
}

export interface LoadOptions {
  /**
   * Leave `${NAME}` as written when NAME isn't set, instead of failing, and
   * report it. For validate-config, which may run where CI secrets aren't.
   */
  allowMissingEnv?: boolean;
}

export interface LoadedConfig extends ValidatedConfig {
  /** `${NAME}` references that were left unresolved (only with allowMissingEnv). */
  unresolvedEnv?: string[];
}

/**
 * Env-var references are read only in `auth`, the place secrets belong, and
 * only in the fields its type uses.
 */
function interpolateAuth(parsed: unknown, filePath: string, options: LoadOptions): string[] {
  const unresolved: string[] = [];
  if (!parsed || typeof parsed !== 'object') return unresolved;
  const auth = (parsed as Record<string, unknown>).auth;
  if (!auth || typeof auth !== 'object') return unresolved;
  const fields = auth as Record<string, unknown>;
  const keys = fields.type === 'session' ? ['path'] : ['name', 'value'];
  for (const key of keys) {
    const v = fields[key];
    if (typeof v !== 'string') continue;
    try {
      fields[key] = interpolateEnv(v, `auth.${key}`);
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      if (!options.allowMissingEnv) throw new ConfigError(`Config error in ${filePath}:\n  → ${err.message}`);
      unresolved.push(err.message);
    }
  }
  return unresolved;
}

export function loadConfig(filePath: string, options: LoadOptions = {}): LoadedConfig {
  if (!existsSync(filePath)) {
    throw new ConfigError(`Config file not found: ${filePath}`);
  }

  const raw = readFileSync(filePath, 'utf-8');

  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch {
    throw new ConfigError(`Failed to parse YAML in ${filePath}`);
  }

  const unresolvedEnv = interpolateAuth(parsed, filePath, options);

  const result = sentinelConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new ConfigError(formatZodErrors(result.error, filePath));
  }

  return unresolvedEnv.length > 0 ? { ...result.data, unresolvedEnv } : result.data;
}
