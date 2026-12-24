import { describe, it, expect, afterEach } from 'vitest';
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { loadConfig, ConfigError, interpolateEnv } from '../../src/config/loader.js';

const TMP_CONFIG = '/tmp/test-a11y-sentinel.yml';

function writeConfig(content: string) {
  writeFileSync(TMP_CONFIG, content, 'utf-8');
}

afterEach(() => {
  if (existsSync(TMP_CONFIG)) unlinkSync(TMP_CONFIG);
});

describe('loadConfig', () => {
  it('parses a valid config', () => {
    writeConfig(`
baseUrl: "https://example.com"
routes:
  - path: "/home"
    name: "Home"
output:
  dir: "./reports"
  formats: [terminal, json]
  embedScreenshots: true
`);
    const config = loadConfig(TMP_CONFIG);
    expect(config.baseUrl).toBe('https://example.com');
    expect(config.routes).toHaveLength(1);
    expect(config.routes[0].path).toBe('/home');
    expect(config.output.formats).toEqual(['terminal', 'json']);
  });

  it('applies defaults for optional fields', () => {
    writeConfig(`
baseUrl: "https://example.com"
routes:
  - path: "/"
    name: "Home"
`);
    const config = loadConfig(TMP_CONFIG);
    expect(config.output.dir).toBe('./a11y-reports');
    expect(config.output.formats).toEqual(['terminal']);
    expect(config.output.embedScreenshots).toBe(true);
    expect(config.excludeRules).toEqual([]);
  });

  it('throws ConfigError for missing file', () => {
    expect(() => loadConfig('/tmp/nonexistent.yml')).toThrow(ConfigError);
    expect(() => loadConfig('/tmp/nonexistent.yml')).toThrow('not found');
  });

  it('throws ConfigError for invalid YAML', () => {
    writeConfig('{ invalid yaml :::');
    expect(() => loadConfig(TMP_CONFIG)).toThrow(ConfigError);
  });

  it('throws ConfigError with readable messages for validation failures', () => {
    writeConfig(`
baseUrl: "not-a-url"
routes: []
`);
    try {
      loadConfig(TMP_CONFIG);
      expect.fail('Should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const msg = (err as ConfigError).message;
      expect(msg).toContain('Config error');
      expect(msg).toContain('baseUrl');
      expect(msg).toContain('routes');
    }
  });

  it('validates route waitFor enum', () => {
    writeConfig(`
baseUrl: "https://example.com"
routes:
  - path: "/"
    name: "Home"
    waitFor: "invalid"
`);
    expect(() => loadConfig(TMP_CONFIG)).toThrow(ConfigError);
  });

  it('parses thresholds', () => {
    writeConfig(`
baseUrl: "https://example.com"
routes:
  - path: "/"
    name: "Home"
thresholds:
  maxCritical: 0
  maxMajor: 5
`);
    const config = loadConfig(TMP_CONFIG);
    expect(config.thresholds?.maxCritical).toBe(0);
    expect(config.thresholds?.maxMajor).toBe(5);
  });

  it('parses auth config', () => {
    writeConfig(`
baseUrl: "https://example.com"
auth:
  type: cookie
  name: session
  value: abc123
routes:
  - path: "/"
    name: "Home"
`);
    const config = loadConfig(TMP_CONFIG);
    expect(config.auth).toEqual({ type: 'cookie', name: 'session', value: 'abc123' });
  });
});

describe('auth config', () => {
  const ENV = 'A11Y_SENTINEL_TEST_TOKEN';
  afterEach(() => { delete process.env[ENV]; });

  it('accepts a saved session', () => {
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: session, path: .a11y-sentinel/session.json }
routes: [{ path: "/", name: "Home" }]
`);
    expect(loadConfig(TMP_CONFIG).auth).toEqual({ type: 'session', path: '.a11y-sentinel/session.json' });
  });

  it('requires name and value for cookie and header auth, and a path for a session', () => {
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: session }
routes: [{ path: "/", name: "Home" }]
`);
    expect(() => loadConfig(TMP_CONFIG)).toThrow(/auth\.path/);
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: header, name: Authorization }
routes: [{ path: "/", name: "Home" }]
`);
    expect(() => loadConfig(TMP_CONFIG)).toThrow(/auth\.value/);
  });

  it('reads ${NAME} in auth from the environment', () => {
    process.env[ENV] = 's3cret';
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: header, name: Authorization, value: "Bearer \${${ENV}}" }
routes: [{ path: "/", name: "Home" }]
`);
    expect(loadConfig(TMP_CONFIG).auth).toEqual({ type: 'header', name: 'Authorization', value: 'Bearer s3cret' });
  });

  it('names a missing variable without printing any value', () => {
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: cookie, name: sid, value: "\${${ENV}}" }
routes: [{ path: "/", name: "Home" }]
`);
    expect(() => loadConfig(TMP_CONFIG)).toThrow(new RegExp(`auth\\.value uses \\$\\{${ENV}\\}.*not set`));
  });

  it('leaves ${...} alone outside auth', () => {
    writeConfig(`
baseUrl: "https://example.com"
routes: [{ path: "/search?q=\${x}", name: "Home" }]
`);
    expect(loadConfig(TMP_CONFIG).routes[0].path).toBe('/search?q=${x}');
  });
});

describe('auth config env vars', () => {
  it('validate-config mode reports a missing variable instead of failing', () => {
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: header, name: Authorization, value: "Bearer \${A11Y_SENTINEL_UNSET_VAR}" }
routes: [{ path: "/", name: "Home" }]
`);
    const config = loadConfig(TMP_CONFIG, { allowMissingEnv: true });
    expect(config.unresolvedEnv).toEqual([expect.stringContaining('A11Y_SENTINEL_UNSET_VAR')]);
  });

  it('reads only the fields the auth type uses', () => {
    writeConfig(`
baseUrl: "https://example.com"
auth: { type: session, path: "s.json", value: "\${A11Y_SENTINEL_UNSET_VAR}" }
routes: [{ path: "/", name: "Home" }]
`);
    expect(loadConfig(TMP_CONFIG).auth).toEqual({ type: 'session', path: 's.json' });
  });
});

describe('interpolateEnv', () => {
  it('replaces several variables and keeps $${ as a literal', () => {
    expect(interpolateEnv('${A}:${B} $${C}', 'f', { A: '1', B: '2' })).toBe('1:2 ${C}');
  });
  it('treats an empty variable as missing, since CI passes unset secrets as empty', () => {
    expect(() => interpolateEnv('${A}', 'auth.value', { A: '' })).toThrow(/not set or is empty/);
  });
  it('leaves text without references unchanged', () => {
    expect(interpolateEnv('plain $value', 'f', {})).toBe('plain $value');
  });
});

