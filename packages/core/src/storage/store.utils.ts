import { ValidationError } from '../errors.js';
import {
  SafePathSegmentSchema,
  type CanonicalRun,
} from '../schema/canonical.schema.js';

export interface StorageLogger {
  warn(message: string, meta?: Readonly<Record<string, unknown>>): void;
}

export const CONSOLE_STORAGE_LOGGER: StorageLogger = {
  warn(message: string, meta?: Readonly<Record<string, unknown>>): void {
    console.warn(
      JSON.stringify({
        level: 'warn',
        component: 'history-store',
        message,
        ...(meta !== undefined ? meta : {}),
      }),
    );
  },
};

/**
 * Emit a structured warning using the provided StorageLogger (or fallback console logger).
 */
export function emitStorageWarning(
  logger: StorageLogger | undefined,
  message: string,
  meta?: Readonly<Record<string, unknown>>,
): void {
  const target = logger ?? CONSOLE_STORAGE_LOGGER;
  if (meta !== undefined) {
    target.warn(message, meta);
  } else {
    target.warn(message);
  }
}

/**
 * Validate a storage path segment (project, team, or runId) against traversal or empty values.
 */
export function assertSafeStorageSegment(
  value: string,
  fieldName: string,
): string {
  const parsed = SafePathSegmentSchema.safeParse(value);
  if (!parsed.success) {
    throw ValidationError.fromIssues(fieldName, parsed.error.issues);
  }
  return parsed.data;
}

/**
 * Validate that a limit or retention count is a finite non-negative integer.
 */
export function assertNonNegativeInteger(
  value: number,
  fieldName: string,
): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new ValidationError(
      `Invalid ${fieldName}: expected a non-negative integer, received ${String(value)}`,
      {
        issues: [
          {
            path: fieldName,
            message: 'Expected a non-negative integer',
          },
        ],
      },
    );
  }
  return value;
}

function compareRunsOldestFirst(a: CanonicalRun, b: CanonicalRun): number {
  const timeA = Date.parse(a.timestamp);
  const timeB = Date.parse(b.timestamp);
  const validA = Number.isNaN(timeA) ? 0 : timeA;
  const validB = Number.isNaN(timeB) ? 0 : timeB;

  if (validA !== validB) {
    return validA - validB;
  }
  return a.runId.localeCompare(b.runId, 'en');
}

/**
 * Purely return runs sorted newest-first without mutating the input array.
 */
export function sortRunsNewestFirst(
  runs: readonly CanonicalRun[],
): CanonicalRun[] {
  return [...runs].sort((a, b) => compareRunsOldestFirst(b, a));
}

/**
 * Purely return runs sorted oldest-first without mutating the input array.
 */
export function sortRunsOldestFirst(
  runs: readonly CanonicalRun[],
): CanonicalRun[] {
  return [...runs].sort(compareRunsOldestFirst);
}

/**
 * Group runs by (project, team), retain up to limitPerTeam newest runs per team,
 * and sort deterministically by project, team, and newest timestamp first.
 */
export function groupAndLimitAllRuns(
  runs: readonly CanonicalRun[],
  limitPerTeam: number,
): CanonicalRun[] {
  assertNonNegativeInteger(limitPerTeam, 'limitPerTeam');
  if (limitPerTeam === 0) {
    return [];
  }

  const grouped = new Map<string, CanonicalRun[]>();
  for (const run of runs) {
    const key = `${run.project}\0${run.team}`;
    const existing = grouped.get(key);
    if (existing !== undefined) {
      existing.push(run);
    } else {
      grouped.set(key, [run]);
    }
  }

  const result: CanonicalRun[] = [];
  const sortedKeys = Array.from(grouped.keys()).sort((a, b) =>
    a.localeCompare(b, 'en'),
  );

  for (const key of sortedKeys) {
    const teamRuns = grouped.get(key);
    if (teamRuns !== undefined) {
      result.push(...sortRunsNewestFirst(teamRuns).slice(0, limitPerTeam));
    }
  }

  return result;
}

/**
 * Compute exponential backoff delay in milliseconds for 1-based retry attempt numbers.
 */
export function computeRetryDelayMs(
  attempt: number,
  baseBackoffMs: number,
  jitterMs = 0,
): number {
  if (attempt < 1 || baseBackoffMs <= 0) {
    return Math.max(0, Math.round(jitterMs));
  }
  const exponential = baseBackoffMs * 2 ** (attempt - 1);
  return Math.max(0, Math.round(exponential + jitterMs));
}

/**
 * Asynchronous sleep helper returning immediately for non-positive durations.
 */
export async function sleepMs(durationMs: number): Promise<void> {
  if (durationMs <= 0) {
    return;
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, durationMs);
  });
}
