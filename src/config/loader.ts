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

/** Env-var references are read only in `auth`, the place secrets belong. */
function interpolateAuth(parsed: unknown, filePath: string): void {
  if (!parsed || typeof parsed !== 'object') return;
  const auth = (parsed as Record<string, unknown>).auth;
  if (!auth || typeof auth !== 'object') return;
  const fields = auth as Record<string, unknown>;
  for (const key of ['name', 'value', 'path']) {
    const v = fields[key];
    if (typeof v === 'string') {
      try {
        fields[key] = interpolateEnv(v, `auth.${key}`);
      } catch (err) {
        if (err instanceof ConfigError) throw new ConfigError(`Config error in ${filePath}:\n  → ${err.message}`);
        throw err;
      }
    }
  }
}

export function loadConfig(filePath: string): ValidatedConfig {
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

  interpolateAuth(parsed, filePath);

  const result = sentinelConfigSchema.safeParse(parsed);
  if (!result.success) {
    throw new ConfigError(formatZodErrors(result.error, filePath));
  }

  return result.data;
}
