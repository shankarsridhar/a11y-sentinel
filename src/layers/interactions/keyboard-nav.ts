import { createHash } from 'node:crypto';
import type { Page } from 'playwright';
import type { Finding } from '../../core/types.js';
import * as logger from '../../utils/logger.js';
import {
  CANDIDATE_SELECTOR,
  installPageHelpers,
  type PageStop,
  type UnreachableElement,
} from './page-helpers.js';

function findingId(wcag: string, selector: string, route: string): string {
  return createHash('sha256')
    .update(`${wcag}|${selector}|${route}|interaction`)
    .digest('hex')
    .slice(0, 12);
}

/** Enough for large pages; past this the walk can't tell what's unreachable. */
export const MAX_TABS = 400;

export interface KeyboardWalk {
  stops: PageStop[];
  /** Focus wrapped back to the start (or left the page), so every reachable element was seen. */
  completed: boolean;
  /** The element focus got stuck on, if any. */
  trap: PageStop | null;
}

function hasFocusIndicator(focused: Record<string, string>, blurred: Record<string, string>): boolean {
  return Object.keys(focused).some((key) => focused[key] !== blurred[key]);
}

/**
 * Presses Tab through the page and records each element that takes focus.
 * Elements are told apart by identity inside the page, not by CSS selector,
 * because sites with generated class names give many elements the same one.
 */
export async function walkTabOrder(page: Page, maxTabs = MAX_TABS): Promise<KeyboardWalk> {
  await page.evaluate(installPageHelpers, CANDIDATE_SELECTOR);
  const expected = await page.evaluate(() => (window as any).__a11ySentinel.expectedCount() as number); // eslint-disable-line @typescript-eslint/no-explicit-any

  await page.evaluate(() => (window as any).__a11ySentinel.resetStart()); // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    return await walkFromStart(page, maxTabs, expected);
  } finally {
    await page.evaluate(() => (window as any).__a11ySentinel.removeStart()); // eslint-disable-line @typescript-eslint/no-explicit-any
  }
}

async function walkFromStart(page: Page, maxTabs: number, expected: number): Promise<KeyboardWalk> {
  const stops: PageStop[] = [];
  const seen = new Set<number>();
  let previousId: number | null = null;
  let repeats = 0;
  let emptySteps = 0;

  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => (window as any).__a11ySentinel.readStop() as PageStop | null); // eslint-disable-line @typescript-eslint/no-explicit-any

    if (!stop) {
      // Focus left the page content. Twice in a row means the order is exhausted.
      emptySteps++;
      if (emptySteps >= 2 && stops.length > 0) return { stops, completed: true, trap: null };
      if (emptySteps >= 3) return { stops, completed: true, trap: null }; // nothing focusable
      continue;
    }
    emptySteps = 0;

    if (stop.id === previousId) {
      // Focus moves inside an iframe while the outer page still reports the iframe.
      if (!stop.isFrame && ++repeats >= 2 && (expected >= 2 || stops.length >= 2)) {
        return { stops, completed: false, trap: stop };
      }
      continue;
    }
    repeats = 0;
    previousId = stop.id;

    if (seen.has(stop.id)) {
      // Back at an element we already visited: the order wrapped around.
      // If it wrapped to the first stop, the walk covered everything.
      return { stops, completed: stop.id === stops[0]?.id, trap: null };
    }
    seen.add(stop.id);
    stops.push(stop);
  }

  logger.debug(`Keyboard walk stopped after ${maxTabs} Tab presses without wrapping around.`);
  return { stops, completed: false, trap: null };
}

export async function testKeyboardNav(
  page: Page,
  route: string,
): Promise<{ findings: Finding[]; tabOrder: string[] }> {
  const findings: Finding[] = [];
  const walk = await walkTabOrder(page);

  for (const stop of walk.stops) {
    if (stop.isFrame) continue;

    if (!hasFocusIndicator(stop.focusStyles, stop.blurStyles)) {
      findings.push({
        id: findingId('2.4.7', stop.selector, route),
        wcagCriterion: '2.4.7',
        severity: 'major',
        confidence: 'medium',
        sourceLayer: 'interaction',
        route,
        selector: stop.selector,
        accessibleName: stop.name,
        description: 'No visible focus indicator — no visual change on focus',
        impact: 'serious',
        fixSuggestion: 'Add a visible focus style (outline, box-shadow, or border change).',
        screenshotRef: null,
        stateContext: 'keyboard navigation',
      });
    }

    // WCAG 2.5.8 exempts links inside a sentence or block of text.
    if (stop.box && !stop.inlineInText) {
      const { width, height } = stop.box;
      if (width < 24 || height < 24) {
        findings.push({
          id: findingId('2.5.8', stop.selector, route),
          wcagCriterion: '2.5.8',
          severity: 'minor',
          confidence: 'high',
          sourceLayer: 'interaction',
          route,
          selector: stop.selector,
          accessibleName: stop.name,
          description: `Touch target too small: ${Math.round(width)}x${Math.round(height)}px (minimum 24x24)`,
          impact: 'minor',
          fixSuggestion: 'Increase the element size to at least 24x24 CSS pixels.',
          screenshotRef: null,
          stateContext: 'keyboard navigation',
        });
      }
    }
  }

  if (walk.trap) {
    findings.push({
      id: findingId('2.1.2', walk.trap.selector, route),
      wcagCriterion: '2.1.2',
      severity: 'critical',
      confidence: walk.trap.capturesTab ? 'medium' : 'high',
      sourceLayer: 'interaction',
      route,
      selector: walk.trap.selector,
      accessibleName: walk.trap.name,
      description: 'Keyboard trap: pressing Tab keeps focus on the same element',
      impact: 'critical',
      fixSuggestion: walk.trap.capturesTab
        ? 'If Tab is used inside this editor, make sure another key (often Escape) moves focus out, and tell users which one.'
        : 'Let Tab and Shift+Tab move focus away from this element.',
      screenshotRef: null,
      stateContext: 'keyboard navigation',
    });
  }

  if (walk.completed) {
    const visitedIds = walk.stops.map((s) => s.id);
    const unreachable = await page.evaluate(
      (ids) => (window as any).__a11ySentinel.unreachable(ids) as UnreachableElement[], // eslint-disable-line @typescript-eslint/no-explicit-any
      visitedIds,
    );
    for (const el of unreachable) {
      findings.push({
        id: findingId('2.1.1', el.selector, route),
        wcagCriterion: '2.1.1',
        severity: 'major',
        confidence: 'medium',
        sourceLayer: 'interaction',
        route,
        selector: el.selector,
        accessibleName: el.name,
        description: 'Visible interactive element was never reached with the Tab key',
        impact: 'serious',
        fixSuggestion: 'Make sure Tab reaches this element: avoid scripts that move focus past it, and use a native control or tabindex="0".',
        screenshotRef: null,
        stateContext: 'keyboard navigation',
      });
    }
  } else if (!walk.trap) {
    logger.debug(`Skipped the "not reachable by Tab" check on ${route}: the Tab walk didn't finish.`);
  }

  return { findings, tabOrder: walk.stops.map((s) => s.selector) };
}
