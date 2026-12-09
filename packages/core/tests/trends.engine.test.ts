import { describe, expect, it } from 'vitest';
import {
  attachFlakinessRates,
  computeFlakinessRateForSequence,
  computeFlakyTestSummaries,
  computeTestFlakinessMap,
  computeTrendSeries,
} from '../src/analytics/trends.engine.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
  type TestStatus,
} from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';

function makeTest(title: string, status: TestStatus, durationMs = 500): CanonicalTestResult {
  return {
    testId: generateTestId(`tests/${title}.spec.ts`, 'Suite', title),
    title,
    suite: 'Suite',
    filePath: `tests/${title}.spec.ts`,
    status,
    durationMs,
    retryCount: status === 'FLAKY' ? 1 : 0,
    ...(status === 'FAILED'
      ? {
          failure: {
            category: 'APP_BUG',
            matchedRuleId: 'APP-001',
            summary: 'Server 500',
            suggestedAction: 'Fix API',
            rawError: 'HTTP 500',
            stackTrace: '',
          },
        }
      : {}),
  };
}

function makeRun(timestamp: string, runId: string, tests: CanonicalTestResult[]): CanonicalRun {
  return {
    runId,
    project: 'commerce',
    team: 'checkout',
    environment: 'QA',
    timestamp,
    adapter: 'playwright',
    summary: computeRunSummary(tests),
    tests,
  };
}

describe('trends.engine', () => {
  it('computes accurate flakiness rates across status flips, FLAKY retries, consistent bugs, and skips', () => {
    expect(computeFlakinessRateForSequence([])).toBe(0);
    expect(computeFlakinessRateForSequence(['SKIPPED', 'SKIPPED'])).toBe(0);
    expect(computeFlakinessRateForSequence(['PASSED', 'PASSED', 'PASSED'])).toBe(0);
    // Consistent failure is a deterministic bug, NOT flaky
    expect(computeFlakinessRateForSequence(['FAILED', 'FAILED', 'FAILED'])).toBe(0);
    // Single intra-run FLAKY event
    expect(computeFlakinessRateForSequence(['FLAKY'])).toBe(100);
    // 1 FLAKY out of 4 executed runs (with SKIPPED ignored)
    expect(
      computeFlakinessRateForSequence(['PASSED', 'SKIPPED', 'FLAKY', 'PASSED', 'PASSED']),
    ).toBe(25);
    // 3 status flips across 4 runs
    expect(
      computeFlakinessRateForSequence(['PASSED', 'FAILED', 'PASSED', 'FAILED']),
    ).toBe(75);
  });

  it('computes chronological trend series and flaky test leaderboard regardless of input run order', () => {
    const r1 = makeRun('2026-12-08T01:00:00.000Z', 'run-1', [
      makeTest('steady', 'PASSED', 100),
      makeTest('flipper', 'PASSED', 200),
      makeTest('broken', 'FAILED', 300),
    ]);
    const r2 = makeRun('2026-12-08T02:00:00.000Z', 'run-2', [
      makeTest('steady', 'PASSED', 100),
      makeTest('flipper', 'FAILED', 250),
      makeTest('broken', 'FAILED', 350),
    ]);
    const r3 = makeRun('2026-12-08T03:00:00.000Z', 'run-3', [
      makeTest('steady', 'PASSED', 100),
      makeTest('flipper', 'PASSED', 220),
      makeTest('broken', 'FAILED', 310),
      makeTest('retry-flaky', 'FLAKY', 900),
    ]);

    // Pass runs out of chronological order
    const series = computeTrendSeries([r3, r1, r2]);
    expect(series.map((p) => p.runId)).toEqual(['run-1', 'run-2', 'run-3']);
    expect(series[0]!.passRate).toBe(66.67);
    expect(series[1]!.passRate).toBe(33.33);
    expect(series[2]!.passRate).toBe(75);
    expect(series[2]!.byCategory.APP_BUG).toBe(1);
    expect(series[2]!.durationMs).toBe(1530);

    const flakinessMap = computeTestFlakinessMap([r3, r1, r2]);
    const enrichedLatest = attachFlakinessRates(r3, flakinessMap);

    // Original r3 untouched
    expect('flakinessRate' in r3.tests[0]!).toBe(false);

    const byTitle = new Map(
      enrichedLatest.tests.map((t) => [t.title, t.flakinessRate]),
    );
    expect(byTitle.get('steady')).toBe(0);
    expect(byTitle.get('broken')).toBe(0);
    expect(byTitle.get('flipper')).toBe(66.67);
    expect(byTitle.get('retry-flaky')).toBe(100);

    const leaderboard = computeFlakyTestSummaries([r3, r1, r2], flakinessMap);
    expect(leaderboard.map((t) => t.title)).toEqual(['retry-flaky', 'flipper']);
  });
});
