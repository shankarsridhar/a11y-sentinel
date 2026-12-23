import { createHash } from 'node:crypto';
import type { Page } from 'playwright';
import type { Finding } from '../../core/types.js';
import { CANDIDATE_SELECTOR, installPageHelpers } from './page-helpers.js';

function findingId(wcag: string, selector: string, route: string): string {
  return createHash('sha256')
    .update(`${wcag}|${selector}|${route}|interaction`)
    .digest('hex')
    .slice(0, 12);
}

const ROLE_LIVE_MAP: Record<string, string> = {
  alert: 'assertive',
  status: 'polite',
  log: 'polite',
};

/**
 * Checks live regions. An empty live region is fine (they are meant to start
 * empty and fill when something changes), so only the role/aria-live
 * mismatch is reported, as a best practice rather than a WCAG failure.
 */
export async function testDynamicContent(page: Page, route: string): Promise<Finding[]> {
  const findings: Finding[] = [];
  await page.evaluate(installPageHelpers, CANDIDATE_SELECTOR);

  const regions = await page.evaluate(() => {
    const h = (window as any).__a11ySentinel; // eslint-disable-line @typescript-eslint/no-explicit-any
    return Array.from(document.querySelectorAll('[aria-live], [role="alert"], [role="status"], [role="log"]'))
      .map((el) => ({
        selector: h.uniqueSelector(el) as string,
        role: el.getAttribute('role') ?? '',
        ariaLive: el.getAttribute('aria-live') ?? '',
        ariaLabel: el.getAttribute('aria-label') ?? '',
      }));
  });

  for (const info of regions) {
    const expectedLive = ROLE_LIVE_MAP[info.role];
    if (expectedLive && info.ariaLive && info.ariaLive !== expectedLive) {
      findings.push({
        id: findingId('live-region-mismatch', info.selector, route),
        wcagCriterion: 'best-practice',
        severity: 'minor',
        confidence: 'medium',
        sourceLayer: 'interaction',
        route,
        selector: info.selector,
        accessibleName: info.ariaLabel,
        description: `aria-live="${info.ariaLive}" overrides role="${info.role}" (implicit "${expectedLive}")`,
        impact: 'minor',
        fixSuggestion: `Remove aria-live to use the role's implicit "${expectedLive}", or use a role that matches.`,
        screenshotRef: null,
        stateContext: null,
      });
    }
  }

  return findings;
}
