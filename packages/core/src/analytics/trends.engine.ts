import type {
  CanonicalRun,
  CanonicalTestResult,
  FailureCategory,
  TestStatus,
} from '../schema/canonical.schema.js';
import { sortRunsOldestFirst } from '../storage/store.utils.js';

export interface TrendPoint {
  readonly runId: string;
  readonly timestamp: string;
  readonly passRate: number;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly flaky: number;
  readonly durationMs: number;
  readonly byCategory: Record<FailureCategory, number>;
}

export interface FlakyTestSummary {
  readonly testId: string;
  readonly title: string;
  readonly suite: string;
  readonly filePath: string;
  readonly flakinessRate: number;
}

/**
 * Purely compute a chronological TrendPoint series (oldest -> newest) across retained runs.
 */
export function computeTrendSeries(
  runs: readonly CanonicalRun[],
): TrendPoint[] {
  return sortRunsOldestFirst(runs).map((run) => ({
    runId: run.runId,
    timestamp: run.timestamp,
    passRate: run.summary.passRate,
    total: run.summary.total,
    passed: run.summary.passed,
    failed: run.summary.failed,
    skipped: run.summary.skipped,
    flaky: run.summary.flaky,
    durationMs: run.summary.durationMs,
    byCategory: { ...run.summary.byCategory },
  }));
}

/**
 * Purely compute a 0..100 flakiness percentage from an ordered (oldest -> newest) status sequence.
 * Considers intra-run FLAKY retries and cross-run PASSED <-> FAILED flips; skips SKIPPED entries.
 */
export function computeFlakinessRateForSequence(
  statuses: readonly TestStatus[],
): number {
  const executed = statuses.filter((status) => status !== 'SKIPPED');
  const totalExecuted = executed.length;
  if (totalExecuted === 0) {
    return 0;
  }

  let unstableEvents = 0;
  for (let i = 0; i < totalExecuted; i += 1) {
    const current = executed[i]!;
    if (current === 'FLAKY') {
      unstableEvents += 1;
      continue;
    }

    if (i > 0) {
      const previous = executed[i - 1]!;
      if (
        (previous === 'PASSED' || previous === 'FAILED') &&
        previous !== current
      ) {
        unstableEvents += 1;
      }
    }
  }

  const rate = Math.round((unstableEvents / totalExecuted) * 10000) / 100;
  return Math.min(100, Math.max(0, rate));
}

/**
 * Purely compute flakinessRate (0..100%) per testId across a rolling window of runs.
 */
export function computeTestFlakinessMap(
  runs: readonly CanonicalRun[],
): Map<string, number> {
  const orderedRuns = sortRunsOldestFirst(runs);
  const statusesByTestId = new Map<string, TestStatus[]>();

  for (const run of orderedRuns) {
    for (const test of run.tests) {
      const existing = statusesByTestId.get(test.testId);
      if (existing !== undefined) {
        existing.push(test.status);
      } else {
        statusesByTestId.set(test.testId, [test.status]);
      }
    }
  }

  const rates = new Map<string, number>();
  for (const [testId, statuses] of statusesByTestId.entries()) {
    rates.set(testId, computeFlakinessRateForSequence(statuses));
  }
  return rates;
}

/**
 * Return an immutable CanonicalRun with flakinessRate attached to each test result.
 */
export function attachFlakinessRates(
  run: CanonicalRun,
  flakinessByTestId: ReadonlyMap<string, number>,
): CanonicalRun {
  const tests: CanonicalTestResult[] = run.tests.map((test) => ({
    testId: test.testId,
    title: test.title,
    suite: test.suite,
    filePath: test.filePath,
    status: test.status,
    durationMs: test.durationMs,
    retryCount: test.retryCount,
    ...(test.diffStatus !== undefined ? { diffStatus: test.diffStatus } : {}),
    flakinessRate: flakinessByTestId.get(test.testId) ?? 0,
    ...(test.failure !== undefined ? { failure: test.failure } : {}),
  }));

  return {
    runId: run.runId,
    project: run.project,
    team: run.team,
    environment: run.environment,
    timestamp: run.timestamp,
    adapter: run.adapter,
    ...(run.branch !== undefined ? { branch: run.branch } : {}),
    ...(run.commitSha !== undefined ? { commitSha: run.commitSha } : {}),
    ...(run.buildUrl !== undefined ? { buildUrl: run.buildUrl } : {}),
    summary: {
      ...run.summary,
      byCategory: { ...run.summary.byCategory },
    },
    tests,
  };
}

/**
 * Build a sorted list of tests exhibiting flakinessRate > 0 across the rolling window.
 */
export function computeFlakyTestSummaries(
  runs: readonly CanonicalRun[],
  flakinessByTestId: ReadonlyMap<string, number>,
): FlakyTestSummary[] {
  const latestMetaById = new Map<
    string,
    { title: string; suite: string; filePath: string }
  >();

  for (const run of sortRunsOldestFirst(runs)) {
    for (const test of run.tests) {
      latestMetaById.set(test.testId, {
        title: test.title,
        suite: test.suite,
        filePath: test.filePath,
      });
    }
  }

  const summaries: FlakyTestSummary[] = [];
  for (const [testId, rate] of flakinessByTestId.entries()) {
    if (rate <= 0) {
      continue;
    }
    const meta = latestMetaById.get(testId);
    if (meta !== undefined) {
      summaries.push({
        testId,
        title: meta.title,
        suite: meta.suite,
        filePath: meta.filePath,
        flakinessRate: rate,
      });
    }
  }

  return summaries.sort((a, b) => {
    if (b.flakinessRate !== a.flakinessRate) {
      return b.flakinessRate - a.flakinessRate;
    }
    return a.title.localeCompare(b.title, 'en');
  });
}
