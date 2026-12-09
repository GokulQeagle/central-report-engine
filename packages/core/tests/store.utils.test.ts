import { describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
} from '../src/schema/canonical.schema.js';
import {
  assertNonNegativeInteger,
  assertSafeStorageSegment,
  computeRetryDelayMs,
  emitStorageWarning,
  groupAndLimitAllRuns,
  sleepMs,
  sortRunsNewestFirst,
  sortRunsOldestFirst,
  type StorageLogger,
} from '../src/storage/store.utils.js';

function makeRun(
  project: string,
  team: string,
  timestamp: string,
  runId: string,
): CanonicalRun {
  return {
    runId,
    project,
    team,
    environment: 'QA',
    timestamp,
    adapter: 'playwright',
    summary: computeRunSummary([]),
    tests: [],
  };
}

describe('store.utils', () => {
  it('validates safe storage segments and non-negative integer limits', () => {
    expect(assertSafeStorageSegment('  checkout-web ', 'project')).toBe(
      'checkout-web',
    );
    expect(() => assertSafeStorageSegment('../bad', 'project')).toThrow(
      ValidationError,
    );
    expect(() => assertSafeStorageSegment('a/b', 'team')).toThrow(
      ValidationError,
    );
    expect(() => assertSafeStorageSegment('   ', 'runId')).toThrow(
      ValidationError,
    );

    expect(assertNonNegativeInteger(0, 'limit')).toBe(0);
    expect(assertNonNegativeInteger(30, 'limit')).toBe(30);
    expect(() => assertNonNegativeInteger(-1, 'limit')).toThrow(
      ValidationError,
    );
    expect(() => assertNonNegativeInteger(1.5, 'limit')).toThrow(
      ValidationError,
    );
  });

  it('sorts runs deterministically newest-first and oldest-first without mutating inputs', () => {
    const r1 = makeRun('p1', 't1', '2026-12-08T10:00:00.000Z', 'run-a');
    const r2 = makeRun('p1', 't1', '2026-12-08T12:00:00.000Z', 'run-b');
    const r3 = makeRun('p1', 't1', '2026-12-08T12:00:00.000Z', 'run-c');
    const input = [r1, r3, r2];

    const newest = sortRunsNewestFirst(input);
    expect(newest.map((r) => r.runId)).toEqual(['run-c', 'run-b', 'run-a']);
    expect(input.map((r) => r.runId)).toEqual(['run-a', 'run-c', 'run-b']);

    const oldest = sortRunsOldestFirst(input);
    expect(oldest.map((r) => r.runId)).toEqual(['run-a', 'run-b', 'run-c']);
  });

  it('groups and limits runs per (project, team) cleanly', () => {
    const runs = [
      makeRun('alpha', 'web', '2026-12-08T01:00:00.000Z', 'a-1'),
      makeRun('alpha', 'web', '2026-12-08T02:00:00.000Z', 'a-2'),
      makeRun('alpha', 'web', '2026-12-08T03:00:00.000Z', 'a-3'),
      makeRun('beta', 'api', '2026-12-08T01:00:00.000Z', 'b-1'),
      makeRun('beta', 'api', '2026-12-08T04:00:00.000Z', 'b-2'),
    ];

    const limited = groupAndLimitAllRuns(runs, 2);
    expect(limited.map((r) => r.runId)).toEqual(['a-3', 'a-2', 'b-2', 'b-1']);
    expect(groupAndLimitAllRuns(runs, 0)).toEqual([]);
  });

  it('computes exponential backoff and emits structured warnings to custom/console loggers', async () => {
    expect(computeRetryDelayMs(1, 500, 0)).toBe(500);
    expect(computeRetryDelayMs(2, 500, 25)).toBe(1025);
    expect(computeRetryDelayMs(3, 500, 0)).toBe(2000);
    expect(computeRetryDelayMs(1, 0, 0)).toBe(0);

    await expect(sleepMs(0)).resolves.toBeUndefined();

    const warnings: Array<{ message: string; meta?: Readonly<Record<string, unknown>> }> = [];
    const customLogger: StorageLogger = {
      warn(message, meta) {
        warnings.push(meta !== undefined ? { message, meta } : { message });
      },
    };
    emitStorageWarning(customLogger, 'Corrupt run JSON', { file: 'bad.json' });
    emitStorageWarning(customLogger, 'Fallback warning');
    expect(warnings).toEqual([
      { message: 'Corrupt run JSON', meta: { file: 'bad.json' } },
      { message: 'Fallback warning' },
    ]);

    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    emitStorageWarning(undefined, 'Console warning', { team: 'payments' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toContain('"team":"payments"');
  });
});
