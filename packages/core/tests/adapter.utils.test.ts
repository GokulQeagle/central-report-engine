import { describe, expect, it } from 'vitest';
import { IngestionError, ValidationError } from '../src/errors.js';
import {
  assertNonEmptyRawInputs,
  formatFilenameTimestamp,
  generateRunId,
  mergeShardedTests,
  parseAdapterContext,
} from '../src/adapters/adapter.utils.js';
import type { CanonicalTestResult } from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';

describe('adapter.utils', () => {
  it('validates AdapterContext, normalizes environment to uppercase, and omits undefined optional keys', () => {
    const ctx = parseAdapterContext({
      project: 'checkout-portal',
      team: 'payments',
      environment: '  uat ',
      branch: 'main',
    });

    expect(ctx).toEqual({
      project: 'checkout-portal',
      team: 'payments',
      environment: 'UAT',
      branch: 'main',
    });
    expect('commitSha' in ctx).toBe(false);
    expect('buildUrl' in ctx).toBe(false);
  });

  it('rejects invalid AdapterContext identifiers and unknown fields', () => {
    expect(() =>
      parseAdapterContext({
        project: '../escape',
        team: 'payments',
        environment: 'QA',
      }),
    ).toThrow(ValidationError);

    expect(() =>
      parseAdapterContext({
        project: 'ok',
        team: 'payments',
        environment: 'QA',
        extra: 'nope',
      }),
    ).toThrow(ValidationError);
  });

  it('throws IngestionError when rawInputs array is empty', () => {
    expect(() => assertNonEmptyRawInputs([], 'playwright')).toThrow(
      IngestionError,
    );
    expect(() => assertNonEmptyRawInputs([{}], 'playwright')).not.toThrow();
  });

  it('formats cross-platform filename-safe timestamps and deterministic runIds', () => {
    expect(formatFilenameTimestamp('2026-12-09T00:15:30.250Z')).toBe(
      '2026-12-09T00-15-30-250Z',
    );
    expect(
      generateRunId(
        '2026-12-09T00:15:30.250+05:30',
        '11111111-2222-4333-8444-555555555555',
      ),
    ).toBe('2026-12-08T18-45-30-250Z-11111111-2222-4333-8444-555555555555');

    const autoRunId = generateRunId('2026-12-09T00:15:30.000Z');
    expect(autoRunId).toMatch(
      /^2026-12-09T00-15-30-000Z-[0-9a-f-]{36}$/i,
    );
    expect(() => formatFilenameTimestamp('not-a-date')).toThrow(ValidationError);
  });

  it('merges sharded tests deterministically regardless of shard input order and preserves worst severity on collision', () => {
    const idA = generateTestId('tests/a.spec.ts', 'Suite', 'first');
    const idB = generateTestId('tests/b.spec.ts', 'Suite', 'second');

    const shard1: CanonicalTestResult[] = [
      {
        testId: idB,
        title: 'second',
        suite: 'Suite',
        filePath: 'tests/b.spec.ts',
        status: 'PASSED',
        durationMs: 300,
        retryCount: 0,
      },
    ];
    const shard2: CanonicalTestResult[] = [
      {
        testId: idA,
        title: 'first',
        suite: 'Suite',
        filePath: 'tests/a.spec.ts',
        status: 'PASSED',
        durationMs: 100,
        retryCount: 0,
      },
      {
        testId: idB,
        title: 'second',
        suite: 'Suite',
        filePath: 'tests/b.spec.ts',
        status: 'FAILED',
        durationMs: 900,
        retryCount: 1,
        failure: {
          category: 'UNKNOWN',
          matchedRuleId: 'UNMATCHED',
          summary: 'Unmatched',
          suggestedAction: 'Inspect',
          rawError: 'Timeout',
          stackTrace: '',
        },
      },
    ];

    const forward = mergeShardedTests([...shard1, ...shard2]);
    const reversed = mergeShardedTests([...shard2, ...shard1]);

    expect(forward).toHaveLength(2);
    expect(forward[0]!.testId).toBe(idA);
    expect(forward[1]!.testId).toBe(idB);
    expect(forward[1]!.status).toBe('FAILED');
    expect(reversed).toEqual(forward);
  });
});
