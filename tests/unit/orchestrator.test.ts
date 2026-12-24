import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SentinelConfig } from '../../src/core/types.js';

const navigateToRoute = vi.fn();
const runInteractionTests = vi.fn();
const runAxeScan = vi.fn();
const captureClean = vi.fn();
const pageUrl = vi.fn(() => 'about:blank');

vi.mock('../../src/core/browser.js', () => ({
  launchBrowser: vi.fn(async () => ({})),
  createContext: vi.fn(async () => ({
    newPage: async () => ({ close: async () => {}, url: () => pageUrl() }),
    close: async () => {},
  })),
  navigateToRoute: (...args: unknown[]) => navigateToRoute(...args),
  closeBrowser: vi.fn(async () => {}),
}));
vi.mock('../../src/utils/screenshot.js', () => ({
  captureClean: (...args: unknown[]) => captureClean(...args),
  captureAnnotated: vi.fn(async () => Buffer.from('')),
}));
vi.mock('../../src/utils/a11y-tree.js', () => ({
  extractA11yTree: vi.fn(async () => null),
  saveA11yTree: vi.fn(),
  extractSummary: vi.fn(() => ({})),
}));
vi.mock('../../src/reporting/artifact-exporter.js', () => ({
  getArtifactDir: vi.fn(() => '/tmp/unused'),
  saveSummary: vi.fn(),
}));
vi.mock('../../src/layers/axe-scanner.js', () => ({
  runAxeScan: (...args: unknown[]) => runAxeScan(...args),
}));
vi.mock('../../src/layers/interaction-tester.js', () => ({
  runInteractionTests: (...args: unknown[]) => runInteractionTests(...args),
}));
vi.mock('../../src/cli/ui.js', () => ({
  createSpinner: () => ({ start() {}, stop() {}, fail() {}, text: '' }),
}));
vi.mock('../../src/reporting/terminal-reporter.js', () => ({
  printTerminalReport: vi.fn(),
}));

const logger = await import('../../src/utils/logger.js');
const { runAuditPipeline } = await import('../../src/core/orchestrator.js');

const tempDirs: string[] = [];

function makeConfig(routeCount: number): SentinelConfig {
  const dir = mkdtempSync(join(tmpdir(), 'a11y-sentinel-test-'));
  tempDirs.push(dir);
  return {
    baseUrl: 'https://example.com',
    routes: Array.from({ length: routeCount }, (_, i) => ({ path: `/p${i}`, name: `Page ${i}` })),
    output: { dir, formats: ['terminal'], embedScreenshots: false },
  };
}

describe('runAuditPipeline', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    navigateToRoute.mockReset().mockResolvedValue(undefined);
    captureClean.mockReset().mockResolvedValue(Buffer.from(''));
    pageUrl.mockReset().mockReturnValue('about:blank');
    runAxeScan.mockReset().mockResolvedValue({ findings: [], passedCount: 1, totalCount: 1 });
    runInteractionTests.mockReset().mockResolvedValue({ findings: [], errors: [] });
    warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    error = vi.spyOn(logger, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('exits 0 when everything runs', async () => {
    expect(await runAuditPipeline(makeConfig(2), {})).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('exits 2 with an error when no route loads', async () => {
    navigateToRoute.mockRejectedValue(new Error('net::ERR_CONNECTION_REFUSED\n  call log line'));

    expect(await runAuditPipeline(makeConfig(2), {})).toBe(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('No pages loaded'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ERR_CONNECTION_REFUSED'));
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('call log line'));
  });

  it('exits 3 when only some routes load', async () => {
    navigateToRoute.mockRejectedValueOnce(new Error('Timeout 30000ms exceeded'));

    expect(await runAuditPipeline(makeConfig(2), {})).toBe(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipped Page 0'));
    expect(error).not.toHaveBeenCalled();
  });

  it('skips a route whose capture fails instead of aborting the run', async () => {
    captureClean.mockRejectedValueOnce(new Error('Target page closed'));

    expect(await runAuditPipeline(makeConfig(2), {})).toBe(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not be captured'));
    expect(runAxeScan).toHaveBeenCalledTimes(1);
  });

  it('exits 3 and warns, instead of hiding, when the interaction layer throws', async () => {
    runInteractionTests.mockRejectedValue(new Error('page crashed'));

    expect(await runAuditPipeline(makeConfig(1), {})).toBe(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('page crashed'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('incomplete'));
  });

  it('exits 3 and names each crashed interaction check', async () => {
    runInteractionTests.mockResolvedValue({
      findings: [],
      errors: [{ check: 'modal', route: 'Page 0', message: 'boom' }],
    });

    expect(await runAuditPipeline(makeConfig(1), {})).toBe(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"modal" crashed'));
  });

  it('exits 3 when the axe-core scan crashes', async () => {
    runAxeScan.mockRejectedValue(new Error('CSP blocked script'));

    expect(await runAuditPipeline(makeConfig(1), {})).toBe(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('axe-core scan crashed'));
  });

  it('keeps exit 1 when thresholds are exceeded, even if results are incomplete', async () => {
    runAxeScan.mockResolvedValue({
      findings: [{
        id: 'x', wcagCriterion: '1.1.1', severity: 'critical', confidence: 'high',
        sourceLayer: 'axe-core', route: 'Page 0', selector: 'img', accessibleName: '',
        description: 'alt', impact: 'critical', fixSuggestion: 'fix', screenshotRef: null,
        stateContext: null,
      }],
      passedCount: 0,
      totalCount: 1,
    });
    runInteractionTests.mockRejectedValue(new Error('page crashed'));
    const config = { ...makeConfig(1), thresholds: { maxCritical: 0, maxMajor: 0 } };

    expect(await runAuditPipeline(config, {})).toBe(1);
  });

  describe('signed-in audits', () => {
    function signedIn(routeCount: number): SentinelConfig {
      return { ...makeConfig(routeCount), auth: { type: 'session', path: 'session.json' } };
    }

    it('skips a page that lands on a sign-in page, and exits 3', async () => {
      // Page 0 bounces to the identity provider; page 1 loads normally.
      navigateToRoute.mockImplementation(async (_page: unknown, _base: string, route: { path: string }) => {
        pageUrl.mockReturnValue(route.path === '/p0'
          ? 'https://example.okta.com/oauth2/v1/authorize?redirect=x'
          : `https://example.com${route.path}`);
      });

      expect(await runAuditPipeline(signedIn(2), {})).toBe(3);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipped Page 0: it went to a sign-in page'));
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('login'));
      expect(runAxeScan).toHaveBeenCalledTimes(1);
    });

    it('catches a client-side redirect that happens after the page loads', async () => {
      navigateToRoute.mockImplementation(async () => { pageUrl.mockReturnValue('https://example.com/p0'); });
      captureClean.mockImplementation(async () => { pageUrl.mockReturnValue('https://example.com/login?next=/p0'); });

      expect(await runAuditPipeline(signedIn(1), {})).toBe(2);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('went to a sign-in page (https://example.com/login)'));
    });

    it('does not check for sign-in redirects when no auth is set', async () => {
      pageUrl.mockReturnValue('https://example.com/login');
      expect(await runAuditPipeline(makeConfig(1), {})).toBe(0);
    });
  });
});
