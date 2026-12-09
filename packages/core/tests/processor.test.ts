import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  mediaOptionsFromConfig,
  processRunMedia,
} from '../src/media/processor.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
} from '../src/schema/canonical.schema.js';
import { parseReportConfig } from '../src/schema/report-config.schema.js';
import { generateTestId } from '../src/schema/test-id.js';
import type { StorageLogger } from '../src/storage/store.utils.js';

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'cre-media-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('media/processor', () => {
  it('resizes wide PNG failure screenshots to <=1024px WebP Base64 URIs and links hybrid CI artifacts', async () => {
    const workDir = await createTempDir();
    const screenshotRel = 'test-results/checkout-fail.png';
    const screenshotFull = path.join(workDir, screenshotRel);
    await mkdir(path.dirname(screenshotFull), { recursive: true });

    await writeFile(
      screenshotFull,
      await sharp({
        create: {
          width: 1920,
          height: 1080,
          channels: 3,
          background: { r: 210, g: 45, b: 45 },
        },
      })
        .png()
        .toBuffer(),
    );

    const testId = generateTestId('tests/checkout.spec.ts', 'Checkout', 'pays');
    const tests: CanonicalTestResult[] = [
      {
        testId,
        title: 'pays',
        suite: 'Checkout',
        filePath: 'tests/checkout.spec.ts',
        status: 'FAILED',
        durationMs: 2500,
        retryCount: 1,
        failure: {
          category: 'APP_BUG',
          matchedRuleId: 'APP-001',
          summary: '500 error',
          suggestedAction: 'Inspect API logs',
          rawError: 'HTTP 500',
          stackTrace: 'at checkout.spec.ts:15',
          screenshot: screenshotRel,
          traceUrl: 'test-results/trace.zip',
          videoUrl: 'test-results/video.webm',
        },
      },
    ];

    const run: CanonicalRun = {
      runId: '2026-12-08T12-00-00-000Z-11111111-2222-4333-8444-555555555555',
      project: 'commerce',
      team: 'checkout',
      environment: 'QA',
      timestamp: '2026-12-08T12:00:00.000Z',
      adapter: 'playwright',
      buildUrl: 'https://ci.example.com/builds/42',
      summary: computeRunSummary(tests),
      tests,
    };

    const config = parseReportConfig({ mediaMode: 'hybrid' });
    const processed = await processRunMedia(
      run,
      mediaOptionsFromConfig(config, {
        baseDir: workDir,
        artifactBaseUrl: 'https://ci.example.com/builds/42/artifacts',
      }),
    );

    // Original remains immutable
    expect(run.tests[0]!.failure!.screenshot).toBe(screenshotRel);

    const processedFailure = processed.tests[0]!.failure!;
    expect(processedFailure.screenshot).toMatch(
      /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/,
    );

    const base64Body = processedFailure.screenshot!.split(',')[1]!;
    const meta = await sharp(Buffer.from(base64Body, 'base64')).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(1024);
    expect(meta.height).toBe(576);

    expect(processedFailure.traceUrl).toBe(
      'https://ci.example.com/builds/42/artifacts/test-results/trace.zip',
    );
    expect(processedFailure.videoUrl).toBe(
      'https://ci.example.com/builds/42/artifacts/test-results/video.webm',
    );
  });

  it('re-encodes inline PNG data URIs in offline mode without enlarging small images', async () => {
    const smallPng = await sharp({
      create: {
        width: 400,
        height: 300,
        channels: 3,
        background: { r: 20, g: 120, b: 220 },
      },
    })
      .png()
      .toBuffer();

    const testId = generateTestId('tests/ui.spec.ts', 'UI', 'renders');
    const run: CanonicalRun = {
      runId: '2026-12-08T12-30-00-000Z-11111111-2222-4333-8444-555555555555',
      project: 'portal',
      team: 'ui',
      environment: 'UAT',
      timestamp: '2026-12-08T12:30:00.000Z',
      adapter: 'playwright',
      summary: computeRunSummary([]),
      tests: [
        {
          testId,
          title: 'renders',
          suite: 'UI',
          filePath: 'tests/ui.spec.ts',
          status: 'FAILED',
          durationMs: 1000,
          retryCount: 0,
          failure: {
            category: 'APP_BUG',
            matchedRuleId: 'APP-002',
            summary: 'Assertion mismatch',
            suggestedAction: 'Compare UI state',
            rawError: 'expect failed',
            stackTrace: '',
            screenshot: `data:image/png;base64,${smallPng.toString('base64')}`,
            traceUrl: 'https://ci.example.com/trace.zip',
          },
        },
      ],
    };

    const processed = await processRunMedia(run, {
      mediaMode: 'offline',
      maxScreenshotWidth: 1024,
      webpQuality: 75,
    });

    const uri = processed.tests[0]!.failure!.screenshot!;
    expect(uri.startsWith('data:image/webp;base64,')).toBe(true);

    const meta = await sharp(Buffer.from(uri.split(',')[1]!, 'base64')).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(400);
    expect(meta.height).toBe(300);
    expect(processed.tests[0]!.failure!.traceUrl).toBe(
      'https://ci.example.com/trace.zip',
    );
  });

  it('gracefully warns and omits missing files or relative path-traversal screenshots', async () => {
    const workDir = await createTempDir();
    const warnings: string[] = [];
    const logger: StorageLogger = {
      warn: (msg) => warnings.push(msg),
    };

    const id1 = generateTestId('a.spec.ts', 'S', 'missing');
    const id2 = generateTestId('b.spec.ts', 'S', 'traversal');
    const run: CanonicalRun = {
      runId: '2026-12-08T13-00-00-000Z-11111111-2222-4333-8444-555555555555',
      project: 'portal',
      team: 'qa',
      environment: 'QA',
      timestamp: '2026-12-08T13:00:00.000Z',
      adapter: 'playwright',
      summary: computeRunSummary([]),
      tests: [
        {
          testId: id1,
          title: 'missing',
          suite: 'S',
          filePath: 'a.spec.ts',
          status: 'FAILED',
          durationMs: 100,
          retryCount: 0,
          failure: {
            category: 'UNKNOWN',
            matchedRuleId: 'UNMATCHED',
            summary: 'Unmatched',
            suggestedAction: 'Inspect',
            rawError: 'Err',
            stackTrace: '',
            screenshot: 'nonexistent/missing.png',
          },
        },
        {
          testId: id2,
          title: 'traversal',
          suite: 'S',
          filePath: 'b.spec.ts',
          status: 'FAILED',
          durationMs: 100,
          retryCount: 0,
          failure: {
            category: 'UNKNOWN',
            matchedRuleId: 'UNMATCHED',
            summary: 'Unmatched',
            suggestedAction: 'Inspect',
            rawError: 'Err',
            stackTrace: '',
            screenshot: '../../../etc/passwd',
          },
        },
      ],
    };

    const processed = await processRunMedia(run, {
      baseDir: workDir,
      logger,
    });

    expect('screenshot' in processed.tests[0]!.failure!).toBe(false);
    expect('screenshot' in processed.tests[1]!.failure!).toBe(false);
    expect(warnings).toHaveLength(2);
  });
});
