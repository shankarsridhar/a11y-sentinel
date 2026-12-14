import { describe, it, expect, vi } from 'vitest';
import type { Page } from 'playwright';
import type { Finding } from '../../src/core/types.js';

const finding = (wcagCriterion: string): Finding => ({
  id: wcagCriterion,
  wcagCriterion,
  severity: 'major',
  confidence: 'medium',
  sourceLayer: 'interaction',
  route: 'Home',
  selector: 'button',
  accessibleName: '',
  description: 'test',
  impact: 'major',
  fixSuggestion: 'fix',
  screenshotRef: null,
  stateContext: null,
});

vi.mock('../../src/layers/interactions/keyboard-nav.js', () => ({
  testKeyboardNav: vi.fn(async () => ({ findings: [finding('2.4.7')], tabOrder: [] })),
}));
vi.mock('../../src/layers/interactions/form-interaction.js', () => ({
  testForms: vi.fn(async () => []),
}));
vi.mock('../../src/layers/interactions/modal-dialog.js', () => ({
  testModals: vi.fn(async () => {
    throw new Error('dialog never opened');
  }),
}));
vi.mock('../../src/layers/interactions/dynamic-content.js', () => ({
  testDynamicContent: vi.fn(async () => [finding('4.1.3')]),
}));
vi.mock('../../src/layers/axe-scanner.js', () => ({ runAxeScan: vi.fn() }));
vi.mock('../../src/utils/screenshot.js', () => ({ captureClean: vi.fn(async () => Buffer.from('')) }));
vi.mock('../../src/utils/a11y-tree.js', () => ({
  extractA11yTree: vi.fn(async () => null),
  saveA11yTree: vi.fn(),
}));

const { runInteractionTests } = await import('../../src/layers/interaction-tester.js');
const { captureClean } = await import('../../src/utils/screenshot.js');

describe('runInteractionTests', () => {
  it('returns a crashed check as an error and keeps the other findings', async () => {

    const { findings, errors } = await runInteractionTests({} as Page, 'Home', '/tmp/unused', []);

    expect(findings.map((f) => f.wcagCriterion)).toEqual(['2.4.7', '4.1.3']);
    expect(errors).toEqual([{ check: 'modal', route: 'Home', message: 'dialog never opened' }]);
  });

  it('does not count a failed screenshot as the check crashing', async () => {
    vi.mocked(captureClean).mockRejectedValueOnce(new Error('screenshot timed out'));

    const { findings, errors } = await runInteractionTests({} as Page, 'Home', '/tmp/unused', []);

    expect(findings.map((f) => f.wcagCriterion)).toEqual(['2.4.7', '4.1.3']);
    expect(errors.map((e) => e.check)).toEqual(['modal']);
  });
});
