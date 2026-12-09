import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { IngestionError, ValidationError } from '../errors.js';
import {
  SafePathSegmentSchema,
  type AdapterContext,
  type CanonicalTestResult,
  type TestStatus,
} from '../schema/canonical.schema.js';
import { EnvironmentIdentifierSchema } from '../schema/report-config.schema.js';

const AdapterContextSchema: z.ZodType<AdapterContext, z.ZodTypeDef, unknown> = z
  .object({
    project: SafePathSegmentSchema,
    team: SafePathSegmentSchema,
    environment: EnvironmentIdentifierSchema,
    branch: z.string().trim().min(1).optional(),
    commitSha: z.string().trim().min(1).optional(),
    buildUrl: z.string().trim().min(1).optional(),
  })
  .strict()
  .transform((ctx): AdapterContext => ({
    project: ctx.project,
    team: ctx.team,
    environment: ctx.environment,
    ...(ctx.branch !== undefined ? { branch: ctx.branch } : {}),
    ...(ctx.commitSha !== undefined ? { commitSha: ctx.commitSha } : {}),
    ...(ctx.buildUrl !== undefined ? { buildUrl: ctx.buildUrl } : {}),
  }));

const STATUS_SEVERITY: Record<TestStatus, number> = {
  FAILED: 4,
  FLAKY: 3,
  PASSED: 2,
  SKIPPED: 1,
};

/**
 * Purely validate and normalize AdapterContext (uppercasing environment and rejecting path traversal).
 */
export function parseAdapterContext(input: unknown): AdapterContext {
  const result = AdapterContextSchema.safeParse(input);
  if (!result.success) {
    throw ValidationError.fromIssues('AdapterContext', result.error.issues);
  }
  return result.data;
}

/**
 * Validate that an adapter received at least one raw payload.
 */
export function assertNonEmptyRawInputs(
  rawInputs: readonly unknown[],
  adapterName: string,
): void {
  if (rawInputs.length === 0) {
    throw new IngestionError(
      `Adapter "${adapterName}" received zero input payloads.`,
      { adapter: adapterName },
    );
  }
}

/**
 * Convert an ISO 8601 timestamp into a cross-platform filename-safe token.
 */
export function formatFilenameTimestamp(isoTimestamp: string): string {
  const parsedMs = Date.parse(isoTimestamp);
  if (Number.isNaN(parsedMs)) {
    throw new ValidationError(`Invalid ISO timestamp "${isoTimestamp}"`, {
      issues: [{ path: 'timestamp', message: 'Expected valid ISO 8601 date' }],
    });
  }
  return new Date(parsedMs).toISOString().replace(/[:.]/g, '-');
}

/**
 * Generate a filesystem-safe canonical runId in <ISO-timestamp>-<uuid> format.
 */
export function generateRunId(timestamp: string, uuid?: string): string {
  const prefix = formatFilenameTimestamp(timestamp);
  const id = (uuid ?? randomUUID()).trim();
  if (id.length === 0 || /[/\\\0]|\.\./.test(id)) {
    throw new ValidationError(`Invalid UUID token "${id}" for runId`);
  }
  return `${prefix}-${id}`;
}

/**
 * Deduplicate and deterministically sort test results merged across shards/workers.
 * On duplicate testId collisions, keeps the higher-severity outcome (FAILED > FLAKY > PASSED > SKIPPED).
 */
export function mergeShardedTests(
  tests: readonly CanonicalTestResult[],
): CanonicalTestResult[] {
  const byId = new Map<string, CanonicalTestResult>();

  for (const candidate of tests) {
    const existing = byId.get(candidate.testId);
    if (existing === undefined) {
      byId.set(candidate.testId, candidate);
      continue;
    }

    const existingSeverity = STATUS_SEVERITY[existing.status];
    const candidateSeverity = STATUS_SEVERITY[candidate.status];

    if (candidateSeverity > existingSeverity) {
      byId.set(candidate.testId, candidate);
    } else if (
      candidateSeverity === existingSeverity &&
      candidate.durationMs > existing.durationMs
    ) {
      byId.set(candidate.testId, candidate);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const fileCmp = a.filePath.localeCompare(b.filePath, 'en');
    if (fileCmp !== 0) {
      return fileCmp;
    }
    const suiteCmp = a.suite.localeCompare(b.suite, 'en');
    if (suiteCmp !== 0) {
      return suiteCmp;
    }
    const titleCmp = a.title.localeCompare(b.title, 'en');
    if (titleCmp !== 0) {
      return titleCmp;
    }
    return a.testId.localeCompare(b.testId, 'en');
  });
}
