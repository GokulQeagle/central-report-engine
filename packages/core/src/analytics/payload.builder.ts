import { z } from 'zod';
import { getErrorMessage } from '../errors.js';
import {
  ByCategorySchema,
  CanonicalRunSchema,
  EnvironmentIdentifierSchema,
  RunSummarySchema,
  SafePathSegmentSchema,
  safeParseCanonicalRun,
  safeParseCanonicalRunJson,
  type CanonicalRun,
  type Environment,
  type FailureCategory,
  type RunSummary,
} from '../schema/canonical.schema.js';
import { STANDARD_ENVIRONMENTS } from '../schema/report-config.schema.js';
import {
  assertNonNegativeInteger,
  emitStorageWarning,
  sortRunsNewestFirst,
  type StorageLogger,
} from '../storage/store.utils.js';
import { computeRunDiff, type DiffCounts } from './diff.engine.js';
import {
  attachFlakinessRates,
  computeFlakyTestSummaries,
  computeTestFlakinessMap,
  computeTrendSeries,
  type FlakyTestSummary,
  type TrendPoint,
} from './trends.engine.js';

export interface HistoricalRunCompact {
  readonly runId: string;
  readonly timestamp: string;
  readonly branch?: string;
  readonly commitSha?: string;
  readonly buildUrl?: string;
  readonly summary: RunSummary;
  readonly failedTestIds: string[];
  readonly flakyTestIds: string[];
}

export interface TeamEnvironmentStream {
  readonly streamKey: string;
  readonly project: string;
  readonly team: string;
  readonly environment: Environment;
  readonly latestRun: CanonicalRun;
  readonly diffCounts: DiffCounts;
  readonly historyRuns: HistoricalRunCompact[];
  readonly flakyTests: FlakyTestSummary[];
  readonly trendSeries: TrendPoint[];
}

export interface GlobalDashboardSummary {
  readonly totalStreams: number;
  readonly totalProjects: number;
  readonly totalTeams: number;
  readonly totalTests: number;
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly flaky: number;
  readonly passRate: number;
  readonly byCategory: Record<FailureCategory, number>;
  readonly diffCounts: DiffCounts;
}

export interface BuildWarning {
  readonly source: string;
  readonly message: string;
}

export interface DashboardPayload {
  readonly schemaVersion: '1.0';
  readonly generatedAt: string;
  readonly environments: Environment[];
  readonly globalSummary: GlobalDashboardSummary;
  readonly streams: TeamEnvironmentStream[];
  readonly warnings: BuildWarning[];
}

export interface RawBuildEntry {
  readonly source: string;
  readonly payload: unknown;
}

export interface DashboardBuildOptions {
  readonly maxRunsPerTeam?: number;
  readonly generatedAt?: string;
  readonly initialWarnings?: readonly BuildWarning[];
  readonly logger?: StorageLogger;
}

const DiffCountsSchema = z
  .object({
    NEW_FAIL: z.number().int().min(0),
    FIXED: z.number().int().min(0),
    EXISTING_FAIL: z.number().int().min(0),
    STABLE: z.number().int().min(0),
  })
  .strict();

const HistoricalRunCompactSchema: z.ZodType<
  HistoricalRunCompact,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    runId: SafePathSegmentSchema,
    timestamp: z.string().datetime({ offset: true }),
    branch: z.string().min(1).optional(),
    commitSha: z.string().min(1).optional(),
    buildUrl: z.string().min(1).optional(),
    summary: RunSummarySchema,
    failedTestIds: z.array(z.string().min(1)),
    flakyTestIds: z.array(z.string().min(1)),
  })
  .strict()
  .transform((entry): HistoricalRunCompact => ({
    runId: entry.runId,
    timestamp: entry.timestamp,
    ...(entry.branch !== undefined ? { branch: entry.branch } : {}),
    ...(entry.commitSha !== undefined ? { commitSha: entry.commitSha } : {}),
    ...(entry.buildUrl !== undefined ? { buildUrl: entry.buildUrl } : {}),
    summary: entry.summary,
    failedTestIds: entry.failedTestIds,
    flakyTestIds: entry.flakyTestIds,
  }));

const FlakyTestSummarySchema: z.ZodType<
  FlakyTestSummary,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    testId: z.string().min(1),
    title: z.string().min(1),
    suite: z.string(),
    filePath: z.string().min(1),
    flakinessRate: z.number().finite().min(0).max(100),
  })
  .strict();

const TrendPointSchema: z.ZodType<TrendPoint, z.ZodTypeDef, unknown> = z
  .object({
    runId: SafePathSegmentSchema,
    timestamp: z.string().datetime({ offset: true }),
    passRate: z.number().finite().min(0).max(100),
    total: z.number().int().min(0),
    passed: z.number().int().min(0),
    failed: z.number().int().min(0),
    skipped: z.number().int().min(0),
    flaky: z.number().int().min(0),
    durationMs: z.number().finite().min(0),
    byCategory: ByCategorySchema,
  })
  .strict();

const TeamEnvironmentStreamSchema: z.ZodType<
  TeamEnvironmentStream,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    streamKey: z.string().min(1),
    project: SafePathSegmentSchema,
    team: SafePathSegmentSchema,
    environment: EnvironmentIdentifierSchema,
    latestRun: CanonicalRunSchema,
    diffCounts: DiffCountsSchema,
    historyRuns: z.array(HistoricalRunCompactSchema),
    flakyTests: z.array(FlakyTestSummarySchema),
    trendSeries: z.array(TrendPointSchema),
  })
  .strict();

const GlobalDashboardSummarySchema: z.ZodType<
  GlobalDashboardSummary,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    totalStreams: z.number().int().min(0),
    totalProjects: z.number().int().min(0),
    totalTeams: z.number().int().min(0),
    totalTests: z.number().int().min(0),
    passed: z.number().int().min(0),
    failed: z.number().int().min(0),
    skipped: z.number().int().min(0),
    flaky: z.number().int().min(0),
    passRate: z.number().finite().min(0).max(100),
    byCategory: ByCategorySchema,
    diffCounts: DiffCountsSchema,
  })
  .strict();

const BuildWarningSchema: z.ZodType<BuildWarning, z.ZodTypeDef, unknown> = z
  .object({
    source: z.string().min(1),
    message: z.string().min(1),
  })
  .strict();

export const DashboardPayloadSchema: z.ZodType<
  DashboardPayload,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    schemaVersion: z.literal('1.0'),
    generatedAt: z.string().datetime({ offset: true }),
    environments: z.array(EnvironmentIdentifierSchema),
    globalSummary: GlobalDashboardSummarySchema,
    streams: z.array(TeamEnvironmentStreamSchema),
    warnings: z.array(BuildWarningSchema),
  })
  .strict();

function toCompactHistoricalRun(run: CanonicalRun): HistoricalRunCompact {
  const failedTestIds: string[] = [];
  const flakyTestIds: string[] = [];

  for (const test of run.tests) {
    if (test.status === 'FAILED') {
      failedTestIds.push(test.testId);
    } else if (test.status === 'FLAKY') {
      flakyTestIds.push(test.testId);
    }
  }

  return {
    runId: run.runId,
    timestamp: run.timestamp,
    ...(run.branch !== undefined ? { branch: run.branch } : {}),
    ...(run.commitSha !== undefined ? { commitSha: run.commitSha } : {}),
    ...(run.buildUrl !== undefined ? { buildUrl: run.buildUrl } : {}),
    summary: {
      ...run.summary,
      byCategory: { ...run.summary.byCategory },
    },
    failedTestIds,
    flakyTestIds,
  };
}

function sortDynamicEnvironments(envs: Iterable<Environment>): Environment[] {
  const standardOrder = new Map<string, number>(
    STANDARD_ENVIRONMENTS.map((env, idx) => [env, idx]),
  );

  return Array.from(new Set(envs)).sort((a, b) => {
    const rankA = standardOrder.get(a);
    const rankB = standardOrder.get(b);
    if (rankA !== undefined && rankB !== undefined) {
      return rankA - rankB;
    }
    if (rankA !== undefined) {
      return -1;
    }
    if (rankB !== undefined) {
      return 1;
    }
    return a.localeCompare(b, 'en');
  });
}

function computeGlobalSummary(
  streams: readonly TeamEnvironmentStream[],
): GlobalDashboardSummary {
  const projects = new Set<string>();
  const teams = new Set<string>();

  let totalTests = 0;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let flaky = 0;

  const byCategory: Record<FailureCategory, number> = {
    SCRIPT_ISSUE: 0,
    APP_BUG: 0,
    ENV_ISSUE: 0,
    UNKNOWN: 0,
  };
  const diffCounts: DiffCounts = {
    NEW_FAIL: 0,
    FIXED: 0,
    EXISTING_FAIL: 0,
    STABLE: 0,
  };

  for (const stream of streams) {
    projects.add(stream.project);
    teams.add(`${stream.project}::${stream.team}`);

    const summary = stream.latestRun.summary;
    totalTests += summary.total;
    passed += summary.passed;
    failed += summary.failed;
    skipped += summary.skipped;
    flaky += summary.flaky;

    byCategory.SCRIPT_ISSUE += summary.byCategory.SCRIPT_ISSUE;
    byCategory.APP_BUG += summary.byCategory.APP_BUG;
    byCategory.ENV_ISSUE += summary.byCategory.ENV_ISSUE;
    byCategory.UNKNOWN += summary.byCategory.UNKNOWN;

    diffCounts.NEW_FAIL += stream.diffCounts.NEW_FAIL;
    diffCounts.FIXED += stream.diffCounts.FIXED;
    diffCounts.EXISTING_FAIL += stream.diffCounts.EXISTING_FAIL;
    diffCounts.STABLE += stream.diffCounts.STABLE;
  }

  const executed = totalTests - skipped;
  const passRate =
    executed > 0
      ? Math.round(((passed + flaky) / executed) * 10000) / 100
      : 0;

  return {
    totalStreams: streams.length,
    totalProjects: projects.size,
    totalTeams: teams.size,
    totalTests,
    passed,
    failed,
    skipped,
    flaky,
    passRate,
    byCategory,
    diffCounts,
  };
}

/**
 * Purely compile a Two-Tier DashboardPayload from validated CanonicalRun history.
 * Tier 1 holds full latestRun diagnostics per (project, team, environment);
 * Tier 2 holds compact summary + failed/flaky testId lists for runs #2..maxRunsPerTeam.
 */
export function buildDashboardPayload(
  runs: readonly CanonicalRun[],
  options: DashboardBuildOptions = {},
): DashboardPayload {
  const maxRuns = assertNonNegativeInteger(
    options.maxRunsPerTeam ?? 30,
    'maxRunsPerTeam',
  );
  const effectiveMaxRuns = Math.max(1, maxRuns);
  const generatedAt = options.generatedAt ?? new Date().toISOString();

  const grouped = new Map<string, CanonicalRun[]>();
  for (const run of runs) {
    const normalizedEnv = run.environment.trim().toUpperCase();
    const key = `${run.project}\0${run.team}\0${normalizedEnv}`;
    const existing = grouped.get(key);
    if (existing !== undefined) {
      existing.push(run);
    } else {
      grouped.set(key, [run]);
    }
  }

  const streams: TeamEnvironmentStream[] = [];
  const envSet = new Set<Environment>();

  const sortedKeys = Array.from(grouped.keys()).sort((a, b) =>
    a.localeCompare(b, 'en'),
  );

  for (const key of sortedKeys) {
    const rawStreamRuns = grouped.get(key);
    if (rawStreamRuns === undefined || rawStreamRuns.length === 0) {
      continue;
    }

    const windowRuns = sortRunsNewestFirst(rawStreamRuns).slice(
      0,
      effectiveMaxRuns,
    );
    const latestRaw = windowRuns[0]!;
    const previousRaw = windowRuns[1];

    const diffResult = computeRunDiff(latestRaw, previousRaw);
    const flakinessMap = computeTestFlakinessMap(windowRuns);
    const latestEnriched = attachFlakinessRates(diffResult.run, flakinessMap);

    const historyRuns = windowRuns.slice(1).map(toCompactHistoricalRun);
    const flakyTests = computeFlakyTestSummaries(windowRuns, flakinessMap);
    const trendSeries = computeTrendSeries(windowRuns);

    envSet.add(latestEnriched.environment);
    streams.push({
      streamKey: `${latestEnriched.project}::${latestEnriched.team}::${latestEnriched.environment}`,
      project: latestEnriched.project,
      team: latestEnriched.team,
      environment: latestEnriched.environment,
      latestRun: latestEnriched,
      diffCounts: diffResult.diffCounts,
      historyRuns,
      flakyTests,
      trendSeries,
    });
  }

  return {
    schemaVersion: '1.0',
    generatedAt,
    environments: sortDynamicEnvironments(envSet),
    globalSummary: computeGlobalSummary(streams),
    streams,
    warnings: [...(options.initialWarnings ?? [])],
  };
}

/**
 * Fault-isolated payload builder: validates every raw run inside try/catch,
 * logs structured warnings and skips corrupt/truncated entries without failing healthy teams.
 */
export function buildDashboardPayloadFromRawEntries(
  rawEntries: readonly RawBuildEntry[],
  options: DashboardBuildOptions = {},
): DashboardPayload {
  const validRuns: CanonicalRun[] = [];
  const warnings: BuildWarning[] = [...(options.initialWarnings ?? [])];

  for (const entry of rawEntries) {
    try {
      const parsed =
        typeof entry.payload === 'string'
          ? safeParseCanonicalRunJson(entry.payload)
          : safeParseCanonicalRun(entry.payload);

      if (!parsed.ok) {
        const message = parsed.error.message;
        warnings.push({ source: entry.source, message });
        emitStorageWarning(
          options.logger,
          'Skipping invalid run payload during dashboard build',
          { source: entry.source, reason: message },
        );
        continue;
      }

      validRuns.push(parsed.value);
    } catch (cause) {
      const message = getErrorMessage(cause);
      warnings.push({ source: entry.source, message });
      emitStorageWarning(
        options.logger,
        'Skipping corrupt run entry during dashboard build',
        { source: entry.source, reason: message },
      );
    }
  }

  return buildDashboardPayload(validRuns, {
    ...options,
    initialWarnings: warnings,
  });
}
