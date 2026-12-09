import { z } from 'zod';
import {
  ValidationError,
  err,
  getErrorMessage,
  ok,
  type Result,
} from '../errors.js';
import {
  EnvironmentIdentifierSchema,
  STANDARD_ENVIRONMENTS,
  type Environment,
  type MediaMode,
  type StandardEnvironment,
  type StorageType,
} from './report-config.schema.js';

export {
  STANDARD_ENVIRONMENTS,
  EnvironmentIdentifierSchema,
  type Environment,
  type MediaMode,
  type StandardEnvironment,
  type StorageType,
};

export type TestStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'FLAKY';
export type FailureCategory =
  | 'SCRIPT_ISSUE'
  | 'APP_BUG'
  | 'ENV_ISSUE'
  | 'UNKNOWN';
export type DiffStatus = 'NEW_FAIL' | 'FIXED' | 'EXISTING_FAIL' | 'STABLE';

export interface FailureDetail {
  category: FailureCategory;
  matchedRuleId: string;
  summary: string;
  suggestedAction: string;
  rawError: string;
  stackTrace: string;
  screenshot?: string;
  traceUrl?: string;
  videoUrl?: string;
}

export interface CanonicalTestResult {
  testId: string;
  title: string;
  suite: string;
  filePath: string;
  status: TestStatus;
  durationMs: number;
  retryCount: number;
  diffStatus?: DiffStatus;
  flakinessRate?: number;
  failure?: FailureDetail;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  passRate: number;
  durationMs: number;
  byCategory: Record<FailureCategory, number>;
}

export interface CanonicalRun {
  runId: string;
  project: string;
  team: string;
  environment: Environment;
  timestamp: string;
  adapter: string;
  branch?: string;
  commitSha?: string;
  buildUrl?: string;
  summary: RunSummary;
  tests: CanonicalTestResult[];
}

export interface ClassificationRule {
  id: string;
  priority: number;
  category: Exclude<FailureCategory, 'UNKNOWN'>;
  match: {
    errorRegex: string;
    flags?: string;
  };
  summary: string;
  suggestedAction: string;
}

export interface AdapterContext {
  project: string;
  team: string;
  environment: Environment;
  branch?: string;
  commitSha?: string;
  buildUrl?: string;
}

export interface IReportAdapter {
  readonly name: string;
  parse(rawInputs: unknown[], context: AdapterContext): CanonicalRun;
}

export interface IHistoryStore {
  saveRun(run: CanonicalRun): Promise<void>;
  getTeamRuns(
    project: string,
    team: string,
    limit: number,
  ): Promise<CanonicalRun[]>;
  getAllRuns(limitPerTeam: number): Promise<CanonicalRun[]>;
  pruneTeamRuns(
    project: string,
    team: string,
    maxRuns: number,
  ): Promise<number>;
  compact?(): Promise<void>;
}

const SAFE_IDENTIFIER_REGEX = /^(?!.*\.\.)[^/\\\0]+$/;

export const SafePathSegmentSchema = z
  .string()
  .trim()
  .min(1, 'Identifier must not be empty')
  .refine((value) => SAFE_IDENTIFIER_REGEX.test(value), {
    message: 'Identifier must not contain "/", "\\", null bytes, or ".."',
  });

export const TestStatusSchema = z.enum([
  'PASSED',
  'FAILED',
  'SKIPPED',
  'FLAKY',
]);

export const FailureCategorySchema = z.enum([
  'SCRIPT_ISSUE',
  'APP_BUG',
  'ENV_ISSUE',
  'UNKNOWN',
]);

export const DiffStatusSchema = z.enum([
  'NEW_FAIL',
  'FIXED',
  'EXISTING_FAIL',
  'STABLE',
]);

export const FailureDetailSchema: z.ZodType<
  FailureDetail,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    category: FailureCategorySchema,
    matchedRuleId: z.string().trim().min(1),
    summary: z.string().trim().min(1),
    suggestedAction: z.string().trim().min(1),
    rawError: z.string(),
    stackTrace: z.string(),
    screenshot: z.string().min(1).optional(),
    traceUrl: z.string().min(1).optional(),
    videoUrl: z.string().min(1).optional(),
  })
  .strict()
  .transform((detail): FailureDetail => ({
    category: detail.category,
    matchedRuleId: detail.matchedRuleId,
    summary: detail.summary,
    suggestedAction: detail.suggestedAction,
    rawError: detail.rawError,
    stackTrace: detail.stackTrace,
    ...(detail.screenshot !== undefined ? { screenshot: detail.screenshot } : {}),
    ...(detail.traceUrl !== undefined ? { traceUrl: detail.traceUrl } : {}),
    ...(detail.videoUrl !== undefined ? { videoUrl: detail.videoUrl } : {}),
  }));

export const CanonicalTestResultSchema: z.ZodType<
  CanonicalTestResult,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    testId: z.string().trim().min(1),
    title: z.string().trim().min(1),
    suite: z.string(),
    filePath: z.string().trim().min(1),
    status: TestStatusSchema,
    durationMs: z.number().finite().min(0),
    retryCount: z.number().int().min(0),
    diffStatus: DiffStatusSchema.optional(),
    flakinessRate: z.number().finite().min(0).max(100).optional(),
    failure: FailureDetailSchema.optional(),
  })
  .strict()
  .transform((test): CanonicalTestResult => ({
    testId: test.testId,
    title: test.title,
    suite: test.suite,
    filePath: test.filePath,
    status: test.status,
    durationMs: test.durationMs,
    retryCount: test.retryCount,
    ...(test.diffStatus !== undefined ? { diffStatus: test.diffStatus } : {}),
    ...(test.flakinessRate !== undefined
      ? { flakinessRate: test.flakinessRate }
      : {}),
    ...(test.failure !== undefined ? { failure: test.failure } : {}),
  }));

export const ByCategorySchema = z
  .object({
    SCRIPT_ISSUE: z.number().int().min(0),
    APP_BUG: z.number().int().min(0),
    ENV_ISSUE: z.number().int().min(0),
    UNKNOWN: z.number().int().min(0),
  })
  .strict();

export const RunSummarySchema: z.ZodType<RunSummary, z.ZodTypeDef, unknown> = z
  .object({
    total: z.number().int().min(0),
    passed: z.number().int().min(0),
    failed: z.number().int().min(0),
    skipped: z.number().int().min(0),
    flaky: z.number().int().min(0),
    passRate: z.number().finite().min(0).max(100),
    durationMs: z.number().finite().min(0),
    byCategory: ByCategorySchema,
  })
  .strict();

export const CanonicalRunSchema: z.ZodType<
  CanonicalRun,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    runId: SafePathSegmentSchema,
    project: SafePathSegmentSchema,
    team: SafePathSegmentSchema,
    environment: EnvironmentIdentifierSchema,
    timestamp: z.string().datetime({ offset: true }),
    adapter: z.string().trim().min(1),
    branch: z.string().trim().min(1).optional(),
    commitSha: z.string().trim().min(1).optional(),
    buildUrl: z.string().trim().min(1).optional(),
    summary: RunSummarySchema,
    tests: z.array(CanonicalTestResultSchema),
  })
  .strict()
  .transform((run): CanonicalRun => ({
    runId: run.runId,
    project: run.project,
    team: run.team,
    environment: run.environment,
    timestamp: run.timestamp,
    adapter: run.adapter,
    ...(run.branch !== undefined ? { branch: run.branch } : {}),
    ...(run.commitSha !== undefined ? { commitSha: run.commitSha } : {}),
    ...(run.buildUrl !== undefined ? { buildUrl: run.buildUrl } : {}),
    summary: run.summary,
    tests: run.tests,
  }));

/**
 * Compute aggregate RunSummary metrics from canonical test results.
 * Pass rate is computed over executed tests (PASSED + FLAKY over total - SKIPPED), rounded to 2 decimals.
 */
export function computeRunSummary(
  tests: readonly CanonicalTestResult[],
): RunSummary {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let flaky = 0;
  let durationMs = 0;

  const byCategory: Record<FailureCategory, number> = {
    SCRIPT_ISSUE: 0,
    APP_BUG: 0,
    ENV_ISSUE: 0,
    UNKNOWN: 0,
  };

  for (const test of tests) {
    durationMs += test.durationMs;
    switch (test.status) {
      case 'PASSED':
        passed += 1;
        break;
      case 'FAILED': {
        failed += 1;
        const category = test.failure?.category ?? 'UNKNOWN';
        byCategory[category] += 1;
        break;
      }
      case 'SKIPPED':
        skipped += 1;
        break;
      case 'FLAKY':
        flaky += 1;
        break;
    }
  }

  const total = tests.length;
  const executed = total - skipped;
  const passRate =
    executed > 0
      ? Math.round(((passed + flaky) / executed) * 10000) / 100
      : 0;

  return {
    total,
    passed,
    failed,
    skipped,
    flaky,
    passRate,
    durationMs,
    byCategory,
  };
}

/**
 * Validate an unknown object against CanonicalRunSchema and return a typed Result.
 */
export function safeParseCanonicalRun(
  input: unknown,
): Result<CanonicalRun, ValidationError> {
  const result = CanonicalRunSchema.safeParse(input);
  if (!result.success) {
    return err(ValidationError.fromIssues('CanonicalRun', result.error.issues));
  }
  return ok(result.data);
}

/**
 * Validate an unknown object against CanonicalRunSchema, throwing ValidationError on failure.
 */
export function parseCanonicalRun(input: unknown): CanonicalRun {
  const parsed = safeParseCanonicalRun(input);
  if (!parsed.ok) {
    throw parsed.error;
  }
  return parsed.value;
}

/**
 * Parse a JSON string and validate it against CanonicalRunSchema, returning a typed Result.
 */
export function safeParseCanonicalRunJson(
  rawJson: string,
): Result<CanonicalRun, ValidationError> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch (cause) {
    return err(
      new ValidationError(
        `Invalid CanonicalRun JSON syntax: ${getErrorMessage(cause)}`,
        { cause },
      ),
    );
  }
  return safeParseCanonicalRun(decoded);
}

/**
 * Parse a JSON string and validate it against CanonicalRunSchema, throwing ValidationError on failure.
 */
export function parseCanonicalRunJson(rawJson: string): CanonicalRun {
  const parsed = safeParseCanonicalRunJson(rawJson);
  if (!parsed.ok) {
    throw parsed.error;
  }
  return parsed.value;
}
