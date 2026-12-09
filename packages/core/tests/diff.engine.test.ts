import { describe, expect, it } from 'vitest';
import {
  classifyTestDiffStatus,
  computeRunDiff,
} from '../src/analytics/diff.engine.js';
import { ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
  type Environment,
  type TestStatus,
} from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';

function makeTest(
  name: string,
  status: TestStatus,
): CanonicalTestResult {
  const testId = generateTestId(`tests/${name}.spec.ts`, 'Suite', name);
  return {
    testId,
    title: name,
    suite: 'Suite',
    filePath: `tests/${name}.spec.ts`,
    status,
    durationMs: 500,
    retryCount: status === 'FLAKY' ? 1 : 0,
    ...(status === 'FAILED'
      ? {
          failure: {
            category: 'APP_BUG',
            matchedRuleId: 'APP-001',
            summary: '500',
            suggestedAction: 'Fix API',
            rawError: 'HTTP 500',
            stackTrace: '',
          },
        }
      : {}),
  };
}

function makeRun(
  runId: string,
  environment: Environment,
  tests: CanonicalTestResult[],
): CanonicalRun {
  return {
    runId,
    project: 'commerce',
    team: 'checkout',
    environment,
    timestamp: '2026-12-08T10:00:00.000Z',
    adapter: 'playwright',
    summary: computeRunSummary(tests),
    tests,
  };
}

describe('diff.engine', () => {
  it('assigns NEW_FAIL, FIXED, EXISTING_FAIL, and STABLE accurately between consecutive runs', () => {
    const prev = makeRun('run-1', 'QA', [
      makeTest('new-regression', 'PASSED'),
      makeTest('fixed-bug', 'FAILED'),
      makeTest('chronic-bug', 'FAILED'),
      makeTest('steady-pass', 'PASSED'),
      makeTest('skip-stay', 'FAILED'),
    ]);

    const latest = makeRun('run-2', 'QA', [
      makeTest('new-regression', 'FAILED'),
      makeTest('fixed-bug', 'PASSED'),
      makeTest('chronic-bug', 'FAILED'),
      makeTest('steady-pass', 'PASSED'),
      makeTest('brand-new-fail', 'FAILED'),
      makeTest('brand-new-pass', 'PASSED'),
      makeTest('skip-stay', 'SKIPPED'),
    ]);

    const result = computeRunDiff(latest, prev);

    // Original run remains untouched
    expect('diffStatus' in latest.tests[0]!).toBe(false);

    const byTitle = new Map(
      result.run.tests.map((t) => [t.title, t.diffStatus]),
    );
    expect(byTitle.get('new-regression')).toBe('NEW_FAIL');
    expect(byTitle.get('brand-new-fail')).toBe('NEW_FAIL');
    expect(byTitle.get('fixed-bug')).toBe('FIXED');
    expect(byTitle.get('chronic-bug')).toBe('EXISTING_FAIL');
    expect(byTitle.get('steady-pass')).toBe('STABLE');
    expect(byTitle.get('brand-new-pass')).toBe('STABLE');
    expect(byTitle.get('skip-stay')).toBe('STABLE');

    expect(result.diffCounts).toEqual({
      NEW_FAIL: 2,
      FIXED: 1,
      EXISTING_FAIL: 1,
      STABLE: 3,
    });
  });

  it('handles baseline first runs without previousRun cleanly', () => {
    const first = makeRun('run-1', 'SIT', [
      makeTest('first-pass', 'PASSED'),
      makeTest('first-fail', 'FAILED'),
      makeTest('first-flaky', 'FLAKY'),
    ]);

    const result = computeRunDiff(first);
    expect(result.run.tests.map((t) => t.diffStatus)).toEqual([
      'STABLE',
      'NEW_FAIL',
      'STABLE',
    ]);
    expect(result.diffCounts).toEqual({
      NEW_FAIL: 1,
      FIXED: 0,
      EXISTING_FAIL: 0,
      STABLE: 2,
    });
  });

  it('throws ValidationError when comparing runs from different projects, teams, or environments', () => {
    const qaRun = makeRun('run-qa', 'QA', [makeTest('a', 'PASSED')]);
    const uatRun = makeRun('run-uat', 'UAT', [makeTest('a', 'FAILED')]);

    expect(() => computeRunDiff(uatRun, qaRun)).toThrow(ValidationError);
    expect(classifyTestDiffStatus('FLAKY', 'FAILED')).toBe('FIXED');
  });
});
