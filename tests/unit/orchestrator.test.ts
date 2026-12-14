import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SentinelConfig } from '../../src/core/types.js';

const navigateToRoute = vi.fn();
const runInteractionTests = vi.fn();

vi.mock('../../src/core/browser.js', () => ({
  launchBrowser: vi.fn(async () => ({})),
  createContext: vi.fn(async () => ({
    newPage: async () => ({ close: async () => {} }),
    close: async () => {},
  })),
  navigateToRoute: (...args: unknown[]) => navigateToRoute(...args),
  closeBrowser: vi.fn(async () => {}),
}));
vi.mock('../../src/utils/screenshot.js', () => ({
  captureClean: vi.fn(async () => Buffer.from('')),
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
  runAxeScan: vi.fn(async () => ({ findings: [], passedCount: 1, totalCount: 1 })),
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

function makeConfig(routeCount: number): SentinelConfig {
  return {
    baseUrl: 'https://example.com',
    routes: Array.from({ length: routeCount }, (_, i) => ({ path: `/p${i}`, name: `Page ${i}` })),
    output: {
      dir: mkdtempSync(join(tmpdir(), 'a11y-sentinel-test-')),
      formats: ['terminal'],
      embedScreenshots: false,
    },
  };
}

describe('runAuditPipeline', () => {
  beforeEach(() => {
    navigateToRoute.mockReset();
    runInteractionTests.mockReset();
    runInteractionTests.mockResolvedValue({ findings: [], errors: [] });
    vi.restoreAllMocks();
  });

  it('exits 2 with an error when no route loads', async () => {
    navigateToRoute.mockRejectedValue(new Error('net::ERR_CONNECTION_REFUSED'));
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const code = await runAuditPipeline(makeConfig(2), {});

    expect(code).toBe(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('No pages loaded'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ERR_CONNECTION_REFUSED'));
  });

  it('still audits when at least one route loads', async () => {
    navigateToRoute
      .mockRejectedValueOnce(new Error('Timeout 30000ms exceeded'))
      .mockResolvedValueOnce(undefined);
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {});

    const code = await runAuditPipeline(makeConfig(2), {});

    expect(code).toBe(0);
    expect(error).not.toHaveBeenCalled();
  });

  it('warns, instead of hiding, when the interaction layer throws', async () => {
    navigateToRoute.mockResolvedValue(undefined);
    runInteractionTests.mockRejectedValue(new Error('page crashed'));
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {});

    const code = await runAuditPipeline(makeConfig(1), {});

    expect(code).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('page crashed'));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('results are incomplete'));
    expect(debug).not.toHaveBeenCalledWith(expect.stringContaining('not yet available'));
  });

  it('reports crashed interaction checks as incomplete results', async () => {
    navigateToRoute.mockResolvedValue(undefined);
    runInteractionTests.mockResolvedValue({
      findings: [],
      errors: [{ check: 'modal', route: 'Page 0', message: 'boom' }],
    });
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    await runAuditPipeline(makeConfig(1), {});

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('1 interaction check(s) crashed'));
  });
});
