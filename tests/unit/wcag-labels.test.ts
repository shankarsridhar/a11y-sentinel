import { describe, it, expect } from 'vitest';
import { extractWcagCriteria } from '../../src/layers/axe-scanner.js';
import { groupFindings } from '../../src/reporting/aggregator.js';
import type { Finding } from '../../src/core/types.js';

describe('extractWcagCriteria', () => {
  it('keeps every criterion axe tags a rule with', () => {
    // axe's link-name rule
    expect(extractWcagCriteria(['cat.name-role-value', 'wcag2a', 'wcag244', 'wcag412', 'EN-9.2.4.4']))
      .toEqual(['2.4.4', '4.1.2']);
  });
  it('labels rules without a criterion as best practice', () => {
    expect(extractWcagCriteria(['cat.semantics', 'best-practice'])).toEqual(['best-practice']);
  });
});

describe('groupFindings', () => {
  const base: Finding = {
    id: 'x', wcagCriterion: '2.4.4', severity: 'major', confidence: 'high', sourceLayer: 'axe-core',
    route: 'Home', selector: 'a', accessibleName: '', description: 'Links must have discernible text',
    impact: 'serious', fixSuggestion: 'fix', screenshotRef: null, stateContext: null,
  };
  it('shows all criteria for display', () => {
    const [group] = groupFindings([{ ...base, wcagCriteria: ['2.4.4', '4.1.2'] }]);
    expect(group.criteria).toBe('2.4.4, 4.1.2');
  });
  it('falls back to the single criterion', () => {
    const [group] = groupFindings([base]);
    expect(group.criteria).toBe('2.4.4');
  });
});
