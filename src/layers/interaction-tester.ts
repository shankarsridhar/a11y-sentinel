import { join } from 'node:path';
import type { Page } from 'playwright';
import type { Finding } from '../core/types.js';
import { testKeyboardNav } from './interactions/keyboard-nav.js';
import { testForms } from './interactions/form-interaction.js';
import { testModals } from './interactions/modal-dialog.js';
import { testDynamicContent } from './interactions/dynamic-content.js';
import { runAxeScan } from './axe-scanner.js';
import { captureClean } from '../utils/screenshot.js';
import { extractA11yTree, saveA11yTree } from '../utils/a11y-tree.js';
import * as logger from '../utils/logger.js';

/** A check that crashed, so its part of the audit is missing from the results. */
export interface InteractionError {
  check: 'keyboard-nav' | 'form' | 'modal' | 'dynamic-content';
  route: string;
  message: string;
}

export interface InteractionResult {
  findings: Finding[];
  errors: InteractionError[];
}

async function runCheck(
  check: InteractionError['check'],
  route: string,
  errors: InteractionError[],
  fn: () => Promise<void>,
): Promise<void> {
  try {
    await fn();
  } catch (err) {
    // First line only: Playwright errors carry a multi-line call log.
    const message = (err instanceof Error ? err.message : String(err)).split('\n')[0];
    errors.push({ check, route, message });
    logger.debug(`Interaction check "${check}" crashed on ${route}: ${message}`);
  }
}

/**
 * Saves a screenshot and accessibility tree of the current state. These are
 * report extras, so a failure here is logged and never counted as the check
 * itself crashing.
 */
async function captureState(page: Page, artifactDir: string, state: string, route: string): Promise<void> {
  try {
    await captureClean(page, join(artifactDir, `screenshot-${state}.png`));
    const tree = await extractA11yTree(page);
    saveA11yTree(tree, join(artifactDir, `a11y-tree-${state}.yaml`));
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).split('\n')[0];
    logger.debug(`Could not save the "${state}" screenshot on ${route}: ${message}`);
  }
}

export async function runInteractionTests(
  page: Page,
  route: string,
  artifactDir: string,
  excludeRules: string[],
): Promise<InteractionResult> {
  const findings: Finding[] = [];
  const errors: InteractionError[] = [];

  await runCheck('keyboard-nav', route, errors, async () => {
    const { findings: kbFindings } = await testKeyboardNav(page, route);
    findings.push(...kbFindings);
    await captureState(page, artifactDir, 'after-tab-through', route);
  });

  await runCheck('form', route, errors, async () => {
    const formFindings = await testForms(page, route);
    findings.push(...formFindings);

    if (formFindings.length > 0) {
      await captureState(page, artifactDir, 'after-form-submit', route);

      // Re-run axe after form state change
      const { findings: postFormAxe } = await runAxeScan(
        page, route, excludeRules, 'after form submit',
      );
      findings.push(...postFormAxe);
    }
  });

  await runCheck('modal', route, errors, async () => {
    findings.push(...(await testModals(page, route)));
  });

  await runCheck('dynamic-content', route, errors, async () => {
    findings.push(...(await testDynamicContent(page, route)));
  });

  return { findings, errors };
}
