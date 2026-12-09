// @vitest-environment jsdom
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  buildDashboardPayload,
  embedGzipPayloadInHtml,
  serializeDashboardPayloadToGzipBase64,
  type CanonicalRun,
} from '@org/central-report-core';
import {
  PAYLOAD_SCRIPT_ELEMENT_ID,
  PayloadDecodeError,
  decompressDashboardPayload,
  formatDurationMs,
  formatPercent,
  formatTimestamp,
  loadDashboardPayloadFromDocument,
  sanitizeHttpUrl,
  sanitizeImageSrc,
} from '../src/utils/decompress.js';

function makeSampleRun(
  runId: string,
  timestamp: string,
  failed: boolean,
): CanonicalRun {
  return {
    runId,
    project: 'checkout',
    team: 'payments',
    environment: 'PREPROD',
    timestamp,
    adapter: 'playwright',
    branch: 'main',
    buildUrl: 'https://ci.example.com/builds/42',
    summary: {
      total: 2,
      passed: failed ? 1 : 2,
      failed: failed ? 1 : 0,
      skipped: 0,
      flaky: 0,
      passRate: failed ? 50 : 100,
      durationMs: 1250,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: failed ? 1 : 0,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
    },
    tests: [
      {
        testId: 't-pass',
        title: 'renders cart',
        suite: 'Cart',
        filePath: 'tests/cart.spec.ts',
        status: 'PASSED',
        durationMs: 250,
        retryCount: 0,
      },
      failed
        ? {
            testId: 't-pay',
            title: 'charges card',
            suite: 'Payments',
            filePath: 'tests/pay.spec.ts',
            status: 'FAILED',
            durationMs: 1000,
            retryCount: 1,
            failure: {
              category: 'APP_BUG',
              matchedRuleId: 'APP-001',
              summary: 'Payment gateway 500',
              suggestedAction: 'Inspect API logs',
              rawError: 'HTTP 500 Internal Server Error',
              stackTrace: 'Error: HTTP 500\n  at pay.spec.ts:12',
              screenshot: 'data:image/webp;base64,AAAA',
              traceUrl: 'https://ci.example.com/trace.zip',
            },
          }
        : {
            testId: 't-pay',
            title: 'charges card',
            suite: 'Payments',
            filePath: 'tests/pay.spec.ts',
            status: 'PASSED',
            durationMs: 900,
            retryCount: 0,
          },
    ],
  };
}

describe('browser gzip payload decompressor & formatters', () => {
  it('decompresses serialized Tier 1/2 payloads and loads directly from injected DOM script tags', async () => {
    const run1 = makeSampleRun('run-1', '2026-12-08T10:00:00.000Z', true);
    const run2 = makeSampleRun('run-2', '2026-12-08T11:00:00.000Z', false);
    const payload = buildDashboardPayload([run1, run2], {
      maxRunsPerTeam: 30,
      generatedAt: '2026-12-08T12:00:00.000Z',
    });

    const serialized = serializeDashboardPayloadToGzipBase64(payload);
    const directDecoded = await decompressDashboardPayload(serialized.base64);
    expect(directDecoded).toEqual(payload);
    expect(directDecoded.environments).toEqual(['PREPROD']);
    expect(directDecoded.streams[0]?.diffCounts.FIXED).toBe(1);

    const template = `<!doctype html><html><head><script id="${PAYLOAD_SCRIPT_ELEMENT_ID}" type="application/x-central-report-gzip"></script></head><body><div id="root"></div></body></html>`;
    const html = embedGzipPayloadInHtml(template, serialized.base64);
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const domDecoded = await loadDashboardPayloadFromDocument(doc);
    expect(domDecoded).toEqual(payload);
  });

  it('rejects missing tags, empty payloads, invalid base64, bad gzip bytes, bad JSON, and bad schemas', async () => {
    const emptyDoc = new DOMParser().parseFromString(
      '<html><body></body></html>',
      'text/html',
    );
    await expect(loadDashboardPayloadFromDocument(emptyDoc)).rejects.toMatchObject({
      name: 'PayloadDecodeError',
      code: 'MISSING_ELEMENT',
    });

    const placeholderDoc = new DOMParser().parseFromString(
      `<html><head><script id="${PAYLOAD_SCRIPT_ELEMENT_ID}" type="application/x-central-report-gzip">   </script></head><body></body></html>`,
      'text/html',
    );
    await expect(
      loadDashboardPayloadFromDocument(placeholderDoc),
    ).rejects.toMatchObject({
      code: 'EMPTY_PAYLOAD',
    });

    await expect(decompressDashboardPayload('not*valid!base64')).rejects.toMatchObject({
      code: 'INVALID_BASE64',
    });

    const corruptGzip = Buffer.from('not-a-gzip-stream', 'utf8').toString('base64');
    await expect(decompressDashboardPayload(corruptGzip)).rejects.toMatchObject({
      code: 'DECOMPRESS_FAILED',
    });

    const badJsonGzip = gzipSync(Buffer.from('{broken-json', 'utf8')).toString('base64');
    await expect(decompressDashboardPayload(badJsonGzip)).rejects.toMatchObject({
      code: 'INVALID_JSON',
    });

    const badSchemaGzip = gzipSync(
      Buffer.from(JSON.stringify({ schemaVersion: '2.0', streams: [] }), 'utf8'),
    ).toString('base64');
    await expect(
      decompressDashboardPayload(badSchemaGzip),
    ).rejects.toBeInstanceOf(PayloadDecodeError);
    await expect(decompressDashboardPayload(badSchemaGzip)).rejects.toMatchObject({
      code: 'INVALID_SCHEMA',
    });
  });

  it('enforces byte safety limits during decompression', async () => {
    const oversizedText = gzipSync(
      Buffer.from(JSON.stringify({ data: 'x'.repeat(2048) }), 'utf8'),
    ).toString('base64');

    await expect(decompressDashboardPayload(oversizedText, 64)).rejects.toMatchObject({
      code: 'DECOMPRESS_FAILED',
    });
  });

  it('formats durations, percentages, timestamps, and sanitizes external URLs and image URIs', () => {
    expect(formatDurationMs(-5)).toBe('0ms');
    expect(formatDurationMs(425)).toBe('425ms');
    expect(formatDurationMs(3456)).toBe('3.46s');
    expect(formatDurationMs(125_000)).toBe('2m 5s');

    expect(formatPercent(100)).toBe('100%');
    expect(formatPercent(94.24)).toBe('94.2%');
    expect(formatPercent(150)).toBe('100%');

    expect(formatTimestamp('2026-12-08T10:15:30.000Z')).toBe('2026-12-08 10:15 UTC');
    expect(formatTimestamp('not-a-date')).toBe('not-a-date');

    expect(sanitizeHttpUrl('https://ci.example.com/build/1')).toBe(
      'https://ci.example.com/build/1',
    );
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();

    expect(sanitizeImageSrc('data:image/webp;base64,UklGRh4=')).toBe(
      'data:image/webp;base64,UklGRh4=',
    );
    expect(sanitizeImageSrc('https://artifacts.example.com/fail.png')).toBe(
      'https://artifacts.example.com/fail.png',
    );
    expect(sanitizeImageSrc('data:image/svg+xml;base64,PHN2Zz4=')).toBeUndefined();
    expect(sanitizeImageSrc('javascript:alert(1)')).toBeUndefined();
  });
});
