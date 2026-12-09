import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PlaywrightAdapter } from '../src/adapters/playwright.adapter.js';
import { classifyCanonicalRun } from '../src/classifier/rule-engine.js';
import { parseClassificationRulesJson } from '../src/classifier/rule-validator.js';
import { IngestionError, ValidationError } from '../src/errors.js';
import { parseCanonicalRun } from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';

function readFixture(filename: string): unknown {
  const url = new URL(`./fixtures/${filename}`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8'));
}

describe('PlaywrightAdapter', () => {
  const adapter = new PlaywrightAdapter();

  it('merges multi-shard parallel worker reports, preserves nested suites, inspects retries, and extracts final failed attempts', () => {
    const shard1 = readFixture('playwright-shard-1.json');
    const shard2 = readFixture('playwright-shard-2.json');

    const run = adapter.parse([shard1, shard2], {
      project: 'commerce',
      team: 'checkout',
      environment: 'sit',
      branch: 'release/2026.12',
      commitSha: 'deadbeef',
      buildUrl: 'https://ci.example.com/job/101',
    });

    // Validates cleanly against CanonicalRunSchema
    const validated = parseCanonicalRun(run);
    expect(validated.adapter).toBe('playwright');
    expect(validated.environment).toBe('SIT');
    // Earliest shard startTime wins deterministically
    expect(validated.timestamp).toBe('2026-12-08T14:19:45.000Z');
    expect(validated.runId).toMatch(
      /^2026-12-08T14-19-45-000Z-[0-9a-f-]{36}$/i,
    );

    expect(validated.summary).toEqual({
      total: 5,
      passed: 1,
      failed: 2,
      skipped: 1,
      flaky: 1,
      passRate: 50,
      durationMs: 42925,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: 0,
        ENV_ISSUE: 0,
        UNKNOWN: 2,
      },
    });

    const flakyTest = validated.tests.find(
      (t) => t.title === 'recovers after transient inventory toast',
    );
    expect(flakyTest).toBeDefined();
    expect(flakyTest!.suite).toBe('Checkout Flow > Promo Coupons');
    expect(flakyTest!.status).toBe('FLAKY');
    expect(flakyTest!.retryCount).toBe(1);
    expect(flakyTest!.failure!.rawError).toBe(
      'locator.click: Timeout 30000ms exceeded.',
    );

    const retriedFail = validated.tests.find(
      (t) => t.title === 'submits order with expired card',
    );
    expect(retriedFail).toBeDefined();
    expect(retriedFail!.suite).toBe('Checkout Flow');
    expect(retriedFail!.status).toBe('FAILED');
    expect(retriedFail!.retryCount).toBe(1);
    expect(retriedFail!.failure!.rawError).toBe(
      'Error: HTTP 500 Internal Server Error',
    );
    expect(retriedFail!.failure!.stackTrace).toBe('at checkout/cart.spec.ts:82:9');
    expect(retriedFail!.failure!.screenshot).toBe(
      'test-results/cart-attempt-1-final.png',
    );
    expect(retriedFail!.failure!.traceUrl).toBe(
      'test-results/cart-attempt-1-trace.zip',
    );
    expect(retriedFail!.failure!.videoUrl).toBe(
      'test-results/cart-attempt-1-video.webm',
    );

    // Windows backslash file path in shard-2 is normalized identically to POSIX
    const refundTest = validated.tests.find(
      (t) => t.title === 'displays refund confirmation banner',
    );
    expect(refundTest).toBeDefined();
    expect(refundTest!.filePath).toBe('payments/refund.spec.ts');
    expect(refundTest!.testId).toBe(
      generateTestId(
        'payments/refund.spec.ts',
        'Refund API',
        'displays refund confirmation banner',
      ),
    );
    expect(refundTest!.failure!.screenshot).toBe(
      'data:image/webp;base64,UklGRh4AAABXRUJQVlA4',
    );

    // Integrating with starter rule engine classifies both failures deterministically
    const starterRules = parseClassificationRulesJson(
      readFileSync(
        new URL('../../../rules/classification.rules.json', import.meta.url),
        'utf8',
      ),
    );
    const classified = classifyCanonicalRun(validated, starterRules);
    expect(classified.summary.byCategory).toEqual({
      SCRIPT_ISSUE: 0,
      APP_BUG: 2,
      ENV_ISSUE: 0,
      UNKNOWN: 0,
    });
  });

  it('produces identical test ordering regardless of shard order and handles multiple Playwright projects per spec', () => {
    const shard1 = readFixture('playwright-shard-1.json');
    const shard2 = readFixture('playwright-shard-2.json');

    const forward = adapter.parse([shard1, shard2], {
      project: 'commerce',
      team: 'checkout',
      environment: 'QA',
    });
    const reversed = adapter.parse([shard2, shard1], {
      project: 'commerce',
      team: 'checkout',
      environment: 'QA',
    });

    expect(reversed.tests).toEqual(forward.tests);

    // Multi-browser spec entries under one spec produce distinct testIds
    const multiBrowser = adapter.parse(
      [
        {
          suites: [
            {
              title: 'auth.spec.ts',
              file: 'auth.spec.ts',
              suites: [],
              specs: [
                {
                  title: 'logs in',
                  file: 'auth.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [{ retry: 0, status: 'passed', duration: 100 }],
                    },
                    {
                      projectName: 'firefox',
                      results: [{ retry: 0, status: 'passed', duration: 150 }],
                    },
                  ],
                },
              ],
            },
          ],
          stats: { startTime: '2026-12-08T15:00:00.000Z' },
        },
      ],
      { project: 'commerce', team: 'auth', environment: 'QA' },
    );

    expect(multiBrowser.tests).toHaveLength(2);
    expect(
      new Set(multiBrowser.tests.map((t) => t.testId)).size,
    ).toBe(2);
  });

  it('handles empty test runs and surfaces global Playwright setup errors', () => {
    const emptyRun = adapter.parse(
      [
        {
          suites: [],
          errors: [],
          stats: { startTime: '2026-12-08T16:00:00.000Z' },
        },
      ],
      { project: 'commerce', team: 'checkout', environment: 'QA' },
    );

    expect(emptyRun.summary.total).toBe(0);
    expect(emptyRun.summary.passRate).toBe(0);
    expect(emptyRun.tests).toEqual([]);

    const globalCrash = adapter.parse(
      [
        {
          suites: [],
          errors: [{ message: 'Global setup failed: ECONNREFUSED 127.0.0.1:5432' }],
          stats: { startTime: '2026-12-08T16:05:00.000Z' },
        },
      ],
      { project: 'commerce', team: 'checkout', environment: 'QA' },
    );
    expect(globalCrash.summary.failed).toBe(1);
    expect(globalCrash.tests[0]!.failure!.rawError).toContain('ECONNREFUSED');
  });

  it('rejects empty rawInputs, corrupt JSON strings, malformed Playwright payloads, and bad context', () => {
    const validContext = {
      project: 'commerce',
      team: 'checkout',
      environment: 'QA',
    };

    expect(() => adapter.parse([], validContext)).toThrow(IngestionError);
    expect(() => adapter.parse(['{ corrupt json'], validContext)).toThrow(
      IngestionError,
    );
    expect(() => adapter.parse([{ notSuites: true }], validContext)).toThrow(
      IngestionError,
    );
    expect(() =>
      adapter.parse([readFixture('playwright-shard-1.json')], {
        project: '../bad',
        team: 'checkout',
        environment: 'QA',
      }),
    ).toThrow(ValidationError);
  });
});
