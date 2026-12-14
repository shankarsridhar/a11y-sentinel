import { describe, it, expect } from 'vitest';
import { normalizeUrl, parseFormats } from '../../src/cli/commands/audit.js';
import { isMissingBrowserError, bundledPlaywrightCli, isSameSite } from '../../src/core/browser.js';
import { existsSync } from 'node:fs';

describe('normalizeUrl', () => {
  it('adds https:// when the scheme is missing', () => {
    expect(normalizeUrl('example.com/shop')).toBe('https://example.com/shop');
  });
  it('keeps http and https URLs as given', () => {
    expect(normalizeUrl('http://localhost:3000/')).toBe('http://localhost:3000/');
    expect(normalizeUrl(' https://example.com ')).toBe('https://example.com/');
  });
  it('uses http for local hosts without a scheme', () => {
    expect(normalizeUrl('localhost:3000/about')).toBe('http://localhost:3000/about');
    expect(normalizeUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(normalizeUrl('web:3000')).toBe('http://web:3000/');
  });
  it('treats a word with no dot as a mistyped command, not a URL', () => {
    expect(() => normalizeUrl('inti')).toThrow(/not a command or a URL/);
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

describe('isSameSite', () => {
  const base = 'https://example.com';
  it('matches the site, its www twin and its subdomains', () => {
    expect(isSameSite('https://example.com/a?b=1', base)).toBe(true);
    expect(isSameSite('https://www.example.com/', base)).toBe(true);
    expect(isSameSite('https://api.example.com/v1', 'https://www.example.com')).toBe(true);
  });
  it('never matches other sites, look-alikes or plain http', () => {
    expect(isSameSite('https://cdn.example.net/x.js', base)).toBe(false);
    expect(isSameSite('https://notexample.com/', base)).toBe(false);
    expect(isSameSite('http://example.com/', base)).toBe(false);
    expect(isSameSite('data:text/plain,hi', base)).toBe(false);
  });
});
