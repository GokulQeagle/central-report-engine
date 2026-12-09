import { describe, expect, it } from 'vitest';
import {
  PAYLOAD_SCRIPT_PLACEHOLDER,
  deserializeDashboardPayloadFromGzipBase64,
  embedGzipPayloadInHtml,
  serializeDashboardPayloadToGzipBase64,
} from '../src/analytics/gzip.serializer.js';
import { buildDashboardPayload } from '../src/analytics/payload.builder.js';
import { ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
} from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';
import type { StorageLogger } from '../src/storage/store.utils.js';

function createRunForCompression(): CanonicalRun {
  const tests: CanonicalTestResult[] = Array.from({ length: 50 }, (_, i) => ({
    testId: generateTestId(`tests/spec-${i}.spec.ts`, 'Suite', `test ${i}`),
    title: `test ${i}`,
    suite: 'Suite',
    filePath: `tests/spec-${i}.spec.ts`,
    status: i % 10 === 0 ? 'FAILED' : 'PASSED',
    durationMs: 300 + i,
    retryCount: 0,
    ...(i % 10 === 0
      ? {
          failure: {
            category: 'SCRIPT_ISSUE',
            matchedRuleId: 'SCR-002',
            summary: 'Locator timeout waiting for submit button',
            suggestedAction: 'Inspect trace',
            rawError: 'locator.click: Timeout 30000ms exceeded',
            stackTrace: 'at checkout.spec.ts:24\n    at runner.ts:100',
          },
        }
      : {}),
  }));

  return {
    runId: '2026-12-08T12-00-00-000Z-11111111-2222-4333-8444-555555555555',
    project: 'commerce',
    team: 'checkout',
    environment: 'QA',
    timestamp: '2026-12-08T12:00:00.000Z',
    adapter: 'playwright',
    summary: computeRunSummary(tests),
    tests,
  };
}

describe('gzip.serializer', () => {
  it('compresses DashboardPayload via gzipSync -> Base64 and round-trips losslessly', () => {
    const payload = buildDashboardPayload([createRunForCompression()], {
      generatedAt: '2026-12-08T12:05:00.000Z',
    });

    const serialized = serializeDashboardPayloadToGzipBase64(payload);
    expect(serialized.rawJsonBytes).toBeGreaterThan(5000);
    expect(serialized.gzipBytes).toBeLessThan(serialized.rawJsonBytes);
    expect(serialized.compressionRatio).toBeLessThan(0.5);
    expect(serialized.exceedsBudget).toBe(false);

    const restored = deserializeDashboardPayloadFromGzipBase64(serialized.base64);
    expect(restored).toEqual(payload);
  });

  it('emits structured warning when compressed payload exceeds configured HTML budget', () => {
    const payload = buildDashboardPayload([createRunForCompression()]);
    const warnings: string[] = [];
    const logger: StorageLogger = {
      warn: (msg) => warnings.push(msg),
    };

    const result = serializeDashboardPayloadToGzipBase64(payload, {
      budgetBytes: 100,
      logger,
    });

    expect(result.exceedsBudget).toBe(true);
    expect(warnings).toHaveLength(1);
  });

  it('embeds Base64 payload safely into HTML templates and rejects non-Base64 injection', () => {
    const payload = buildDashboardPayload([]);
    const { base64 } = serializeDashboardPayloadToGzipBase64(payload);

    const template = `<!doctype html><html><head>${PAYLOAD_SCRIPT_PLACEHOLDER}</head><body><div id="root"></div></body></html>`;
    const outputHtml = embedGzipPayloadInHtml(template, base64);

    expect(outputHtml).toContain(
      `<script id="central-report-data" type="application/x-central-report-gzip">${base64}</script>`,
    );
    expect(outputHtml).not.toContain(PAYLOAD_SCRIPT_PLACEHOLDER);

    const fallbackTemplate = '<html><body><div id="root"></div></body></html>';
    const fallbackOutput = embedGzipPayloadInHtml(fallbackTemplate, base64);
    expect(fallbackOutput).toContain(`${base64}</script>\n</body>`);

    expect(() =>
      embedGzipPayloadInHtml(template, '</script><script>alert(1)</script>'),
    ).toThrow(ValidationError);

    expect(() => embedGzipPayloadInHtml('<html>no body</html>', base64)).toThrow(
      ValidationError,
    );
  });

  it('rejects corrupt Base64, invalid gzip bytes, and invalid payload JSON on deserialization', () => {
    expect(() => deserializeDashboardPayloadFromGzipBase64('')).toThrow(
      ValidationError,
    );
    expect(() =>
      deserializeDashboardPayloadFromGzipBase64('not!valid@base64'),
    ).toThrow(ValidationError);
    expect(() =>
      deserializeDashboardPayloadFromGzipBase64(
        Buffer.from('not-gzip-bytes').toString('base64'),
      ),
    ).toThrow(ValidationError);
  });
});
