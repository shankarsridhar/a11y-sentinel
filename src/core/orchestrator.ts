import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { exec } from 'node:child_process';
import { platform } from 'node:os';
import type { SentinelConfig, SourceLayer, Finding, FindingGroup } from './types.js';
import { launchBrowser, createContext, navigateToRoute, closeBrowser } from './browser.js';
import { signInRedirect } from './session.js';
import { runAxeScan } from '../layers/axe-scanner.js';
import { dedup, groupFindings } from '../reporting/aggregator.js';
import { computeScorecard } from '../reporting/scorecard.js';
import { printTerminalReport } from '../reporting/terminal-reporter.js';
import { getArtifactDir, saveSummary } from '../reporting/artifact-exporter.js';
import { captureClean, captureAnnotated } from '../utils/screenshot.js';
import { extractA11yTree, saveA11yTree, extractSummary } from '../utils/a11y-tree.js';
import { createSpinner } from '../cli/ui.js';
import * as logger from '../utils/logger.js';

interface PipelineOptions {
  layers?: SourceLayer[];
  open?: boolean;
}

export async function runAuditPipeline(
  config: SentinelConfig,
  options: PipelineOptions,
): Promise<number> {
  const runAxe = !options.layers || options.layers.includes('axe-core');
  const runInteraction = !options.layers || options.layers.includes('interaction');
  const outputDir = config.output?.dir ?? './a11y-reports';
  const formats = config.output?.formats ?? ['terminal'];

  let allFindings: Finding[] = [];
  let loadedRoutes = 0;
  // Everything that left the results incomplete. Printed after the spinner
  // stops so the messages don't garble its line, and turned into exit code 3.
  const problems: string[] = [];
  let totalPassed = 0;
  let totalRules = 0;
  const reportPaths: string[] = [];

  const spinner = createSpinner('Starting audit...');
  spinner.start();

  // With auth set, a page that bounces to a sign-in page means the session or
  // token stopped working; auditing the sign-in page instead would mislead.
  const signedOut = (path: string, page: { url(): string }): string | null => {
    if (!config.auth) return null;
    return signInRedirect(new URL(path, config.baseUrl).href, page.url());
  };
  const signedOutProblem = (name: string, landedOn: string) =>
    `Skipped ${name}: it went to a sign-in page (${landedOn}), so the ${config.auth?.type === 'session' ? 'saved session' : 'token'} ` +
    `may have expired.${config.auth?.type === 'session' ? ' Run "npx a11y-sentinel login <url>" again.' : ''}`;

  let browser;
  try {
    spinner.text = 'Launching browser...';
    browser = await launchBrowser({ onInstallStart: () => spinner.stop() });
    spinner.start();
  } catch (err) {
    spinner.fail('Failed to launch browser.');
    logger.error((err as Error).message);
    return 2;
  }

  try {
    const context = await createContext(browser, config);
    const page = await context.newPage();

    for (let i = 0; i < config.routes.length; i++) {
      const route = config.routes[i];
      const routeLabel = `${route.name} (${i + 1}/${config.routes.length})`;
      const artifactDir = getArtifactDir(outputDir, route.name);

      // Navigate and capture the initial state. A route that fails here is skipped.
      spinner.text = `Auditing ${routeLabel} — loading page...`;
      try {
        await navigateToRoute(page, config.baseUrl, route);
      } catch (err) {
        problems.push(`Skipped ${route.name}: failed to load ${route.path} (${firstLine(err)})`);
        continue;
      }
      const redirectedTo = signedOut(route.path, page);
      if (redirectedTo) {
        problems.push(signedOutProblem(route.name, redirectedTo));
        continue;
      }

      spinner.text = `Auditing ${routeLabel} — capturing artifacts...`;
      try {
        await captureClean(page, join(artifactDir, 'screenshot-initial.png'));
        const tree = await extractA11yTree(page);
        saveA11yTree(tree, join(artifactDir, 'a11y-tree-initial.yaml'));
        saveSummary(artifactDir, extractSummary(tree));
      } catch (err) {
        problems.push(`Skipped ${route.name}: page loaded but could not be captured (${firstLine(err)})`);
        continue;
      }
      // Checked again because client-side apps often redirect just after load.
      const lateRedirect = signedOut(route.path, page);
      if (lateRedirect) {
        problems.push(signedOutProblem(route.name, lateRedirect));
        // Don't leave the sign-in page's screenshot and tree behind as if
        // they were this route's.
        rmSync(artifactDir, { recursive: true, force: true });
        continue;
      }
      loadedRoutes++;

      // Layer 1: axe-core
      if (runAxe) {
        spinner.text = `Auditing ${routeLabel} — axe-core scan...`;
        try {
          const { findings, passedCount, totalCount } = await runAxeScan(
            page,
            route.name,
            config.excludeRules,
          );
          allFindings.push(...findings);
          totalPassed += passedCount;
          totalRules += totalCount;
        } catch (err) {
          problems.push(`axe-core scan crashed on ${route.name} (${firstLine(err)})`);
        }
      }

      // Layer 2: interaction tests
      if (runInteraction) {
        spinner.text = `Auditing ${routeLabel} — interaction tests...`;
        try {
          const { runInteractionTests } = await import('../layers/interaction-tester.js');
          const { findings: interactionFindings, errors } = await runInteractionTests(
            page,
            route.name,
            artifactDir,
            config.excludeRules ?? [],
          );
          allFindings.push(...interactionFindings);
          for (const e of errors) {
            problems.push(`Interaction check "${e.check}" crashed on ${route.name} (${e.message})`);
          }
        } catch (err) {
          problems.push(`All interaction checks crashed on ${route.name} (${firstLine(err)})`);
        }
      }

      // Capture annotated screenshot for HTML report
      const violatingSelectors = allFindings
        .filter((f) => f.route === route.name)
        .map((f) => f.selector)
        .filter((s) => s && !s.includes(','));
      const uniqueSelectors = [...new Set(violatingSelectors)];
      if (uniqueSelectors.length > 0) {
        try {
          await captureAnnotated(
            page,
            uniqueSelectors,
            join(artifactDir, 'screenshot-annotated.png'),
          );
        } catch (err) {
          logger.debug(`Annotated screenshot failed for ${route.name}: ${firstLine(err)}`);
        }
      }
    }

    await page.close();
    await context.close();
  } finally {
    await closeBrowser(browser);
  }

  spinner.stop();

  for (const problem of problems) logger.warn(problem);

  if (loadedRoutes === 0) {
    logger.error(
      `No pages loaded: all ${config.routes.length} route(s) failed, so there are no results to report.`,
    );
    return 2;
  }

  if (problems.length > 0) {
    logger.warn(
      `${problems.length} problem(s) above left these results incomplete; exiting with code 3.`,
    );
  }

  // Dedup + group
  allFindings = dedup(allFindings);
  const groups: FindingGroup[] = groupFindings(allFindings);
  const scorecard = computeScorecard(allFindings, totalPassed, totalRules);

  // Terminal report
  if (formats.includes('terminal')) {
    printTerminalReport(groups, scorecard, config, reportPaths);
  }

  // JSON report
  if (formats.includes('json')) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const jsonPath = join(outputDir, `report-${timestamp}.json`);
    const { writeJsonReport } = await import('../reporting/json-reporter.js');
    writeJsonReport(allFindings, groups, scorecard, config, jsonPath);
    reportPaths.push(jsonPath);
  }

  // HTML report
  if (formats.includes('html')) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const htmlPath = join(outputDir, `report-${timestamp}.html`);
    try {
      const { writeHtmlReport } = await import('../reporting/html-reporter.js');
      await writeHtmlReport(allFindings, groups, scorecard, config, htmlPath, outputDir);
      reportPaths.push(htmlPath);
    } catch {
      logger.debug('HTML reporter not yet available.');
    }
  }

  // Re-print report paths if terminal was included (they weren't ready during initial print)
  if (formats.includes('terminal') && reportPaths.length > 0) {
    console.log(chalk.gray(`Reports: ${reportPaths.join(', ')}\n`));
  }

  // Open HTML report
  if (options.open && reportPaths.some((p) => p.endsWith('.html'))) {
    const htmlPath = reportPaths.find((p) => p.endsWith('.html'))!;
    const cmd = platform() === 'darwin' ? 'open' : 'xdg-open';
    exec(`${cmd} ${htmlPath}`);
  }

  // Exit code: thresholds exceeded wins, then incomplete results, then pass.
  if (config.thresholds) {
    const { maxCritical, maxMajor } = config.thresholds;
    if (
      scorecard.bySeverity.critical > maxCritical ||
      scorecard.bySeverity.major > maxMajor
    ) {
      return 1;
    }
  }

  return problems.length > 0 ? 3 : 0;
}

function firstLine(err: unknown): string {
  // Playwright errors carry a multi-line call log; the first line is the reason.
  return (err instanceof Error ? err.message : String(err)).split('\n')[0];
}

// chalk is used late in function — import at top level
import chalk from 'chalk';
