import { describe, it, expect } from 'vitest';
import { normalizeUrl, parseFormats } from '../../src/cli/commands/audit.js';
import { isMissingBrowserError, bundledPlaywrightCli } from '../../src/core/browser.js';
import { existsSync } from 'node:fs';

describe('normalizeUrl', () => {
  it('adds https:// when the scheme is missing', () => {
    expect(normalizeUrl('example.com/shop')).toBe('https://example.com/shop');
  });
  it('keeps http and https URLs as given', () => {
    expect(normalizeUrl('http://localhost:3000/')).toBe('http://localhost:3000/');
    expect(normalizeUrl(' https://example.com ')).toBe('https://example.com/');
  });
  it('rejects other schemes', () => {
    expect(() => normalizeUrl('file:///etc/passwd')).toThrow(/http and https/);
  });
});

describe('parseFormats', () => {
  it('parses a comma-separated list', () => {
    expect(parseFormats('terminal, html')).toEqual(['terminal', 'html']);
  });
  it('names the bad value and the allowed ones', () => {
    expect(() => parseFormats('terminal,pdf')).toThrow('Unknown format "pdf". Use one or more of: terminal, json, html');
  });
});

describe('browser setup', () => {
  it('recognises Playwright\'s missing-browser error', () => {
    const err = new Error("browserType.launch: Executable doesn't exist at /x/chrome-linux/headless_shell\n╔═══╗");
    expect(isMissingBrowserError(err)).toBe(true);
    expect(isMissingBrowserError(new Error('libnss3.so: cannot open shared object file'))).toBe(false);
  });
  it('points at the bundled Playwright CLI, not whatever npx resolves', () => {
    expect(existsSync(bundledPlaywrightCli())).toBe(true);
  });
});
