import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import { computeRunSummary, type CanonicalRun } from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';
import {
  REDACTED_PLACEHOLDER,
  createTextRedactor,
  redactCanonicalRun,
  redactText,
} from '../src/security/redactor.js';

describe('redactor', () => {
  it('masks Authorization Bearer and Basic credentials', () => {
    const input =
      'Request failed with Authorization: Bearer sk_live_9876543210abcdef and Authorization: Basic dXNlcjpzZWNyZXQ=';
    const output = redactText(input);

    expect(output).toBe(
      `Request failed with Authorization: Bearer ${REDACTED_PLACEHOLDER} and Authorization: Basic ${REDACTED_PLACEHOLDER}`,
    );
  });

  it('masks JWT tokens across multi-line stack traces', () => {
    const fakeJwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwicm9sZSI6ImFkbWluIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const input = `Auth error with token=${fakeJwt}\nHeader Bearer ${fakeJwt}`;
    const output = redactText(input);

    expect(output).not.toContain('eyJhbGci');
    expect(output).not.toContain('SflKxw');
    expect(output).toBe(
      `Auth error with token=${REDACTED_PLACEHOLDER}\nHeader Bearer ${REDACTED_PLACEHOLDER}`,
    );
  });

  it('masks api_key, password, and secret values in URLs, JSON payloads, and URL userinfo', () => {
    const input = [
      'GET https://qauser:TopSecretPass@api.example.com/v1/orders?api_key=ak_live_12345&password=MyP@ss123&page=2',
      'Payload: {"password":"hunter2","x-api-key":"key_abc_999","client_secret":"cs_444"}',
    ].join('\n');

    const output = redactText(input);

    expect(output).toBe([
      `GET https://qauser:${REDACTED_PLACEHOLDER}@api.example.com/v1/orders?api_key=${REDACTED_PLACEHOLDER}&password=${REDACTED_PLACEHOLDER}&page=2`,
      `Payload: {"password":"${REDACTED_PLACEHOLDER}","x-api-key":"${REDACTED_PLACEHOLDER}","client_secret":"${REDACTED_PLACEHOLDER}"}`,
    ].join('\n'));
  });

  it('applies customRedactPatterns from report.config.json globally without lastIndex bugs', () => {
    const custom = [
      {
        pattern: 'corp_secret_[A-Za-z0-9]{8}',
        flags: 'i',
        replacement: '[CORP_SECRET]',
      },
    ];
    const redactor = createTextRedactor(custom);

    expect(redactor('first corp_secret_ABCD1234 then corp_secret_WXYZ5678')).toBe(
      'first [CORP_SECRET] then [CORP_SECRET]',
    );
    expect(redactor('second call corp_secret_11223344')).toBe(
      'second call [CORP_SECRET]',
    );
  });

  it('is idempotent and rejects unsafe custom patterns', () => {
    const once = redactText('Authorization: Bearer secret_token_12345 api_key=key999');
    const twice = redactText(once);
    expect(twice).toBe(once);

    expect(() =>
      redactText('hello', [
        { pattern: '[broken', flags: 'gi', replacement: REDACTED_PLACEHOLDER },
      ]),
    ).toThrow(ValidationError);

    expect(() =>
      redactText('hello', [
        { pattern: 'a*', flags: 'g', replacement: REDACTED_PLACEHOLDER },
      ]),
    ).toThrow(ValidationError);
  });

  it('deep-redacts CanonicalRun immutably while preserving data:image base64 screenshots', () => {
    const testId = generateTestId('tests/auth.spec.ts', 'Auth', 'submits login');
    const screenshotUri = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4';
    const original: CanonicalRun = {
      runId: '2026-12-09T00-00-00-000Z-aaaa1111-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      project: 'portal',
      team: 'identity',
      environment: 'QA',
      timestamp: '2026-12-09T00:00:00.000Z',
      adapter: 'playwright',
      buildUrl: 'https://ci.example.com/build/99?token=ci_secret_888',
      tests: [
        {
          testId,
          title: 'submits login with api_key=testkey123',
          suite: 'Auth',
          filePath: 'tests/auth.spec.ts',
          status: 'FAILED',
          durationMs: 1200,
          retryCount: 1,
          failure: {
            category: 'APP_BUG',
            matchedRuleId: 'APP-001',
            summary: 'Failed calling https://svc:pw123@qa.local/login',
            suggestedAction: 'Do not use password=admin in smoke specs',
            rawError: 'Authorization: Bearer secret_bearer_token_999',
            stackTrace: 'at login.spec.ts:12 (eyJhbGciOiJIUzI1NiJ9.eyJhIjoxfQ.sig12345)',
            screenshot: screenshotUri,
            traceUrl: 'https://ci.example.com/artifacts/trace.zip?access_token=tok_xyz',
          },
        },
      ],
      summary: computeRunSummary([
        {
          testId,
          title: 'submits login',
          suite: 'Auth',
          filePath: 'tests/auth.spec.ts',
          status: 'FAILED',
          durationMs: 1200,
          retryCount: 1,
        },
      ]),
    };

    const redacted = redactCanonicalRun(original);

    // Original remains unmutated
    expect(original.buildUrl).toContain('ci_secret_888');
    expect(original.tests[0]!.failure!.rawError).toContain('secret_bearer_token_999');

    // Redacted output masks every secret while preserving image URI
    expect(redacted.buildUrl).toBe(
      `https://ci.example.com/build/99?token=${REDACTED_PLACEHOLDER}`,
    );
    expect(redacted.tests[0]!.title).toBe(
      `submits login with api_key=${REDACTED_PLACEHOLDER}`,
    );
    expect(redacted.tests[0]!.failure!.summary).toBe(
      `Failed calling https://svc:${REDACTED_PLACEHOLDER}@qa.local/login`,
    );
    expect(redacted.tests[0]!.failure!.suggestedAction).toBe(
      `Do not use password=${REDACTED_PLACEHOLDER} in smoke specs`,
    );
    expect(redacted.tests[0]!.failure!.rawError).toBe(
      `Authorization: Bearer ${REDACTED_PLACEHOLDER}`,
    );
    expect(redacted.tests[0]!.failure!.stackTrace).toBe(
      `at login.spec.ts:12 (${REDACTED_PLACEHOLDER})`,
    );
    expect(redacted.tests[0]!.failure!.screenshot).toBe(screenshotUri);
    expect(redacted.tests[0]!.failure!.traceUrl).toBe(
      `https://ci.example.com/artifacts/trace.zip?access_token=${REDACTED_PLACEHOLDER}`,
    );
  });
});
