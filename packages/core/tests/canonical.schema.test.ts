import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  parseCanonicalRun,
  parseCanonicalRunJson,
  safeParseCanonicalRun,
  safeParseCanonicalRunJson,
  type CanonicalRun,
  type CanonicalTestResult,
} from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';

function createSampleRun(): CanonicalRun {
  const tests: CanonicalTestResult[] = [
    {
      testId: generateTestId('tests/login.spec.ts', 'Auth', 'logs in'),
      title: 'logs in',
      suite: 'Auth',
      filePath: 'tests/login.spec.ts',
      status: 'PASSED',
      durationMs: 1200,
      retryCount: 0,
    },
    {
      testId: generateTestId('tests/checkout.spec.ts', 'Checkout', 'places order'),
      title: 'places order',
      suite: 'Checkout',
      filePath: 'tests/checkout.spec.ts',
      status: 'FAILED',
      durationMs: 4500,
      retryCount: 2,
      failure: {
        category: 'APP_BUG',
        matchedRuleId: 'APP-001',
        summary: 'Backend returned 500',
        suggestedAction: 'Inspect server logs',
        rawError: 'Error: HTTP 500 Internal Server Error',
        stackTrace: 'at checkout.spec.ts:42',
        screenshot: 'data:image/webp;base64,AAAA',
      },
    },
    {
      testId: generateTestId('tests/cart.spec.ts', 'Cart', 'updates quantity'),
      title: 'updates quantity',
      suite: 'Cart',
      filePath: 'tests/cart.spec.ts',
      status: 'FLAKY',
      durationMs: 2100,
      retryCount: 1,
    },
    {
      testId: generateTestId('tests/promo.spec.ts', 'Cart', 'applies seasonal coupon'),
      title: 'applies seasonal coupon',
      suite: 'Cart',
      filePath: 'tests/promo.spec.ts',
      status: 'SKIPPED',
      durationMs: 0,
      retryCount: 0,
    },
  ];

  return {
    runId: '2026-12-09T00-00-00-000Z-11111111-2222-4333-8444-555555555555',
    project: 'ecommerce-web',
    team: 'checkout-qa',
    environment: 'qa',
    timestamp: '2026-12-09T00:00:00.000+05:30',
    adapter: 'playwright',
    branch: 'main',
    commitSha: 'abc1234',
    summary: computeRunSummary(tests),
    tests,
  };
}

describe('canonical.schema', () => {
  it('computes accurate RunSummary metrics across PASSED, FAILED, FLAKY, and SKIPPED tests', () => {
    const run = createSampleRun();

    expect(run.summary).toEqual({
      total: 4,
      passed: 1,
      failed: 1,
      skipped: 1,
      flaky: 1,
      passRate: 66.67,
      durationMs: 7800,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: 1,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
    });
  });

  it('returns 0 passRate when no tests executed', () => {
    expect(computeRunSummary([])).toEqual({
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      flaky: 0,
      passRate: 0,
      durationMs: 0,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: 0,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
    });
  });

  it('validates CanonicalRun, normalizes environment to uppercase, and omits undefined optional keys', () => {
    const parsed = parseCanonicalRun(createSampleRun());

    expect(parsed.environment).toBe('QA');
    expect('buildUrl' in parsed).toBe(false);
    expect('failure' in parsed.tests[0]!).toBe(false);
    expect('traceUrl' in parsed.tests[1]!.failure!).toBe(false);
  });

  it('parses valid JSON strings and isolates corrupt JSON payloads safely', () => {
    const rawJson = JSON.stringify(createSampleRun());
    const parsed = parseCanonicalRunJson(rawJson);
    expect(parsed.project).toBe('ecommerce-web');
    expect(parsed.environment).toBe('QA');

    const badJson = safeParseCanonicalRunJson('{ truncated');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error).toBeInstanceOf(ValidationError);
      expect(badJson.error.message).toContain('Invalid CanonicalRun JSON syntax');
    }
  });

  it('rejects path traversal in project/team/runId and malformed timestamps', () => {
    const run = createSampleRun();

    const traversalProject = safeParseCanonicalRun({
      ...run,
      project: '../secrets',
    });
    expect(traversalProject.ok).toBe(false);

    const slashTeam = safeParseCanonicalRun({
      ...run,
      team: 'team/sub',
    });
    expect(slashTeam.ok).toBe(false);

    const badTimestamp = safeParseCanonicalRun({
      ...run,
      timestamp: 'not-a-date',
    });
    expect(badTimestamp.ok).toBe(false);

    expect(() =>
      parseCanonicalRun({
        ...run,
        unexpectedField: true,
      }),
    ).toThrow(ValidationError);
  });
});
