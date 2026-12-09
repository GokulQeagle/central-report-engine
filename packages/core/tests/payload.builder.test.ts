import { describe, expect, it } from 'vitest';
import {
  DashboardPayloadSchema,
  buildDashboardPayload,
  buildDashboardPayloadFromRawEntries,
} from '../src/analytics/payload.builder.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
  type Environment,
} from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';
import type { StorageLogger } from '../src/storage/store.utils.js';

function createLargeRun(
  project: string,
  team: string,
  environment: Environment,
  timestamp: string,
  runIndex: number,
  failLogin: boolean,
): CanonicalRun {
  const tests: CanonicalTestResult[] = [];
  for (let i = 0; i < 40; i += 1) {
    const title = `test case #${i}`;
    const isFail = i === 0 && failLogin;
    const isFlaky = i === 1 && runIndex % 2 === 0;
    tests.push({
      testId: generateTestId(`tests/suite-${i}.spec.ts`, 'Suite', title),
      title,
      suite: 'Suite',
      filePath: `tests/suite-${i}.spec.ts`,
      status: isFail ? 'FAILED' : isFlaky ? 'FLAKY' : 'PASSED',
      durationMs: 250 + i,
      retryCount: isFail ? 2 : isFlaky ? 1 : 0,
      ...(isFail
        ? {
            failure: {
              category: 'APP_BUG',
              matchedRuleId: 'APP-001',
              summary: 'Backend HTTP 500 error during checkout',
              suggestedAction: 'Inspect backend logs',
              rawError: 'Error: HTTP 500 Internal Server Error',
              stackTrace: 'at checkout.spec.ts:42\n'.repeat(10),
              screenshot: `data:image/webp;base64,${'A'.repeat(2048)}`,
            },
          }
        : {}),
    });
  }

  const safeTs = timestamp.replace(/[:.]/g, '-');
  return {
    runId: `${safeTs}-11111111-2222-4333-8444-${String(runIndex).padStart(12, '0')}`,
    project,
    team,
    environment,
    timestamp,
    adapter: 'playwright',
    branch: 'main',
    summary: computeRunSummary(tests),
    tests,
  };
}

describe('payload.builder', () => {
  it('builds a valid Two-Tier DashboardPayload with compact Tier 2 history, diffs, trends, and dynamic environment sorting', () => {
    const runs: CanonicalRun[] = [
      // Stream 1: commerce/checkout QA (3 runs -> Tier 1 latest + Tier 2 #2,#3)
      createLargeRun('commerce', 'checkout', 'QA', '2026-12-08T10:00:00.000Z', 1, true),
      createLargeRun('commerce', 'checkout', 'QA', '2026-12-08T11:00:00.000Z', 2, true),
      createLargeRun('commerce', 'checkout', 'QA', '2026-12-08T12:00:00.000Z', 3, false),
      // Stream 2: commerce/checkout PREPROD (custom environment!)
      createLargeRun('commerce', 'checkout', 'PREPROD', '2026-12-08T12:30:00.000Z', 4, true),
      // Stream 3: portal/auth PROD
      createLargeRun('portal', 'auth', 'PROD', '2026-12-08T09:00:00.000Z', 5, false),
    ];

    const payload = buildDashboardPayload(runs, {
      maxRunsPerTeam: 30,
      generatedAt: '2026-12-08T13:00:00.000Z',
    });

    // Validates cleanly against DashboardPayloadSchema
    const validated = DashboardPayloadSchema.parse(payload);
    expect(validated.schemaVersion).toBe('1.0');
    // Standard environments ordered first (QA, PROD), custom environments sorted afterward (PREPROD)
    expect(validated.environments).toEqual(['QA', 'PROD', 'PREPROD']);
    expect(validated.streams).toHaveLength(3);

    const qaStream = validated.streams.find((s) => s.environment === 'QA')!;
    expect(qaStream.latestRun.runId).toContain('000000000003');
    // Fixed in run 3 after failing in run 2!
    expect(qaStream.diffCounts).toEqual({
      NEW_FAIL: 0,
      FIXED: 1,
      EXISTING_FAIL: 0,
      STABLE: 39,
    });
    expect(qaStream.historyRuns).toHaveLength(2);
    expect(qaStream.historyRuns[0]!.failedTestIds).toHaveLength(1);
    expect(qaStream.historyRuns[1]!.failedTestIds).toHaveLength(1);
    expect(qaStream.trendSeries).toHaveLength(3);
    expect(qaStream.flakyTests.length).toBeGreaterThanOrEqual(2);

    // Verify Tier 2 compact history entry is dramatically smaller than Tier 1 full run
    const tier1Size = JSON.stringify(qaStream.latestRun).length;
    const tier2SingleSize = JSON.stringify(qaStream.historyRuns[0]!).length;
    expect(tier2SingleSize).toBeLessThan(tier1Size * 0.1);

    // Global summary aggregates across all 3 streams' latestRuns (120 tests total, 1 failure in PREPROD)
    expect(validated.globalSummary.totalStreams).toBe(3);
    expect(validated.globalSummary.totalProjects).toBe(2);
    expect(validated.globalSummary.totalTeams).toBe(2);
    expect(validated.globalSummary.totalTests).toBe(120);
    expect(validated.globalSummary.failed).toBe(1);
    expect(validated.globalSummary.byCategory.APP_BUG).toBe(1);
  });

  it('enforces maxRunsPerTeam rolling window and handles empty datasets cleanly', () => {
    const empty = buildDashboardPayload([], {
      generatedAt: '2026-12-08T13:00:00.000Z',
    });
    expect(empty.streams).toEqual([]);
    expect(empty.environments).toEqual([]);
    expect(empty.globalSummary.passRate).toBe(0);

    const manyRuns = Array.from({ length: 5 }, (_, idx) =>
      createLargeRun(
        'app',
        'team',
        'SIT',
        `2026-12-08T0${idx + 1}:00:00.000Z`,
        idx + 1,
        false,
      ),
    );
    const windowed = buildDashboardPayload(manyRuns, { maxRunsPerTeam: 3 });
    expect(windowed.streams[0]!.historyRuns).toHaveLength(2);
    expect(windowed.streams[0]!.trendSeries).toHaveLength(3);
  });

  it('fault-isolates corrupt or truncated raw run payloads and still builds healthy teams', () => {
    const warnings: string[] = [];
    const logger: StorageLogger = {
      warn: (msg) => warnings.push(msg),
    };

    const healthyRun = createLargeRun(
      'payments',
      'cards',
      'UAT',
      '2026-12-08T12:00:00.000Z',
      1,
      false,
    );

    const payload = buildDashboardPayloadFromRawEntries(
      [
        { source: 'history/payments/cards/ok.json', payload: JSON.stringify(healthyRun) },
        { source: 'history/broken/team/corrupt.json', payload: '{ truncated json' },
        { source: 'history/broken/team/invalid.json', payload: { runId: 'missing-fields' } },
      ],
      { logger },
    );

    expect(payload.streams).toHaveLength(1);
    expect(payload.streams[0]!.project).toBe('payments');
    expect(payload.warnings).toHaveLength(2);
    expect(warnings).toHaveLength(2);
  });
});
