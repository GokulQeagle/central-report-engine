import { ValidationError } from '../errors.js';
import type {
  CanonicalRun,
  CanonicalTestResult,
  DiffStatus,
  TestStatus,
} from '../schema/canonical.schema.js';

export type DiffCounts = Record<DiffStatus, number>;

export interface RunDiffResult {
  readonly run: CanonicalRun;
  readonly diffCounts: DiffCounts;
}

/**
 * Purely determine a single test's DiffStatus compared to its previous status in the same stream.
 */
export function classifyTestDiffStatus(
  currentStatus: TestStatus,
  previousStatus: TestStatus | undefined,
): DiffStatus {
  if (currentStatus === 'FAILED') {
    return previousStatus === 'FAILED' ? 'EXISTING_FAIL' : 'NEW_FAIL';
  }
  if (currentStatus === 'PASSED' || currentStatus === 'FLAKY') {
    return previousStatus === 'FAILED' ? 'FIXED' : 'STABLE';
  }
  return 'STABLE';
}

/**
 * Purely aggregate DiffStatus counts across canonical test results.
 */
export function computeDiffCounts(
  tests: readonly CanonicalTestResult[],
): DiffCounts {
  const counts: DiffCounts = {
    NEW_FAIL: 0,
    FIXED: 0,
    EXISTING_FAIL: 0,
    STABLE: 0,
  };

  for (const test of tests) {
    const status = test.diffStatus ?? 'STABLE';
    counts[status] += 1;
  }

  return counts;
}

function assertMatchingStreamScope(
  latestRun: CanonicalRun,
  previousRun: CanonicalRun,
): void {
  if (
    latestRun.project !== previousRun.project ||
    latestRun.team !== previousRun.team ||
    latestRun.environment !== previousRun.environment
  ) {
    throw new ValidationError(
      `Cannot diff runs from mismatched scopes: (${latestRun.project}/${latestRun.team}/${latestRun.environment}) vs (${previousRun.project}/${previousRun.team}/${previousRun.environment})`,
      {
        issues: [
          {
            path: 'scope',
            message: 'project, team, and environment must match when computing run diff',
          },
        ],
      },
    );
  }
}

/**
 * Purely compare latestRun against previousRun (scoped by project + team + environment)
 * by testId and return an immutable CanonicalRun with diffStatus assigned per test.
 */
export function computeRunDiff(
  latestRun: CanonicalRun,
  previousRun?: CanonicalRun,
): RunDiffResult {
  if (previousRun !== undefined) {
    assertMatchingStreamScope(latestRun, previousRun);
  }

  const previousStatusById = new Map<string, TestStatus>();
  if (previousRun !== undefined) {
    for (const prevTest of previousRun.tests) {
      previousStatusById.set(prevTest.testId, prevTest.status);
    }
  }

  const diffedTests: CanonicalTestResult[] = latestRun.tests.map((test) => {
    const previousStatus = previousStatusById.get(test.testId);
    const diffStatus = classifyTestDiffStatus(test.status, previousStatus);

    return {
      testId: test.testId,
      title: test.title,
      suite: test.suite,
      filePath: test.filePath,
      status: test.status,
      durationMs: test.durationMs,
      retryCount: test.retryCount,
      diffStatus,
      ...(test.flakinessRate !== undefined
        ? { flakinessRate: test.flakinessRate }
        : {}),
      ...(test.failure !== undefined ? { failure: test.failure } : {}),
    };
  });

  const run: CanonicalRun = {
    runId: latestRun.runId,
    project: latestRun.project,
    team: latestRun.team,
    environment: latestRun.environment,
    timestamp: latestRun.timestamp,
    adapter: latestRun.adapter,
    ...(latestRun.branch !== undefined ? { branch: latestRun.branch } : {}),
    ...(latestRun.commitSha !== undefined
      ? { commitSha: latestRun.commitSha }
      : {}),
    ...(latestRun.buildUrl !== undefined
      ? { buildUrl: latestRun.buildUrl }
      : {}),
    summary: {
      ...latestRun.summary,
      byCategory: { ...latestRun.summary.byCategory },
    },
    tests: diffedTests,
  };

  return {
    run,
    diffCounts: computeDiffCounts(diffedTests),
  };
}
