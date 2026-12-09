import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { getErrorMessage } from '../errors.js';
import type {
  CanonicalRun,
  CanonicalTestResult,
  FailureDetail,
} from '../schema/canonical.schema.js';
import type { MediaMode, ReportConfig } from '../schema/report-config.schema.js';
import { emitStorageWarning, type StorageLogger } from '../storage/store.utils.js';

export interface MediaProcessOptions {
  readonly mediaMode?: MediaMode;
  readonly maxScreenshotWidth?: number;
  readonly webpQuality?: number;
  readonly baseDir?: string;
  readonly artifactBaseUrl?: string;
  readonly logger?: StorageLogger;
}

const HTTP_URL_REGEX = /^https?:\/\//i;
const DATA_IMAGE_REGEX = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Derive MediaProcessOptions directly from a validated ReportConfig.
 */
export function mediaOptionsFromConfig(
  config: Pick<ReportConfig, 'mediaMode' | 'media'>,
  overrides: Omit<
    MediaProcessOptions,
    'mediaMode' | 'maxScreenshotWidth' | 'webpQuality'
  > = {},
): MediaProcessOptions {
  return {
    mediaMode: config.mediaMode,
    maxScreenshotWidth: config.media.maxScreenshotWidth,
    webpQuality: config.media.webpQuality,
    ...overrides,
  };
}

function isHttpUrl(value: string): boolean {
  return HTTP_URL_REGEX.test(value.trim());
}

function resolveArtifactUrl(
  rawUrlOrPath: string | undefined,
  artifactBaseUrl: string | undefined,
): string | undefined {
  if (rawUrlOrPath === undefined) {
    return undefined;
  }
  const trimmed = rawUrlOrPath.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (isHttpUrl(trimmed)) {
    return trimmed;
  }
  if (artifactBaseUrl === undefined || artifactBaseUrl.trim().length === 0) {
    return trimmed;
  }

  const normalizedPosix = path.posix
    .normalize(trimmed.replace(/\\/g, '/'))
    .replace(/^(\.\/)+/, '');
  if (
    normalizedPosix.startsWith('../') ||
    normalizedPosix === '..' ||
    path.posix.isAbsolute(normalizedPosix) ||
    /^[A-Za-z]:\//.test(normalizedPosix)
  ) {
    const baseName = path.posix.basename(normalizedPosix);
    const base = artifactBaseUrl.trim().replace(/\/+$/, '');
    return `${base}/${encodeURIComponent(baseName)}`;
  }

  const base = artifactBaseUrl.trim().replace(/\/+$/, '');
  const encodedSegments = normalizedPosix
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return encodedSegments.length > 0 ? `${base}/${encodedSegments}` : base;
}

async function compressImageBufferToWebpDataUri(
  inputBuffer: Buffer,
  maxScreenshotWidth: number,
  webpQuality: number,
): Promise<string> {
  const webpBuffer = await sharp(inputBuffer)
    .rotate()
    .resize({
      width: maxScreenshotWidth,
      withoutEnlargement: true,
    })
    .webp({ quality: webpQuality })
    .toBuffer();

  return `data:image/webp;base64,${webpBuffer.toString('base64')}`;
}

async function resolveAndCompressScreenshot(
  rawScreenshot: string | undefined,
  options: Required<
    Pick<MediaProcessOptions, 'maxScreenshotWidth' | 'webpQuality' | 'baseDir'>
  > &
    Pick<MediaProcessOptions, 'logger'>,
): Promise<string | undefined> {
  if (rawScreenshot === undefined) {
    return undefined;
  }
  const trimmed = rawScreenshot.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  if (isHttpUrl(trimmed)) {
    return trimmed;
  }

  const dataMatch = DATA_IMAGE_REGEX.exec(trimmed);
  if (dataMatch !== null) {
    const base64Body = dataMatch[1]?.replace(/\s+/g, '') ?? '';
    if (base64Body.length === 0) {
      return undefined;
    }
    try {
      const decoded = Buffer.from(base64Body, 'base64');
      return await compressImageBufferToWebpDataUri(
        decoded,
        options.maxScreenshotWidth,
        options.webpQuality,
      );
    } catch (cause) {
      emitStorageWarning(
        options.logger,
        'Failed to re-encode inline screenshot data URI; dropping corrupt image',
        { reason: getErrorMessage(cause) },
      );
      return undefined;
    }
  }

  const resolvedBase = path.resolve(options.baseDir);
  const resolvedPath = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(resolvedBase, trimmed);

  if (!path.isAbsolute(trimmed)) {
    const relFromBase = path.relative(resolvedBase, resolvedPath);
    if (relFromBase.startsWith('..') || path.isAbsolute(relFromBase)) {
      emitStorageWarning(
        options.logger,
        'Rejected relative screenshot path escaping baseDir',
        { screenshotPath: trimmed, baseDir: resolvedBase },
      );
      return undefined;
    }
  }

  try {
    const fileBytes = await readFile(resolvedPath);
    return await compressImageBufferToWebpDataUri(
      fileBytes,
      options.maxScreenshotWidth,
      options.webpQuality,
    );
  } catch (cause) {
    emitStorageWarning(
      options.logger,
      'Failed to read or compress failure screenshot; omitting attachment',
      {
        screenshotPath: resolvedPath,
        reason: getErrorMessage(cause),
      },
    );
    return undefined;
  }
}

/**
 * Process a single FailureDetail's screenshot and trace/video artifact links
 * according to hybrid or offline mediaMode.
 */
export async function processFailureMedia(
  failure: FailureDetail,
  options: MediaProcessOptions = {},
): Promise<FailureDetail> {
  const mediaMode = options.mediaMode ?? 'hybrid';
  const maxScreenshotWidth = options.maxScreenshotWidth ?? 1024;
  const webpQuality = options.webpQuality ?? 75;
  const baseDir = options.baseDir ?? process.cwd();

  const screenshot = await resolveAndCompressScreenshot(failure.screenshot, {
    maxScreenshotWidth,
    webpQuality,
    baseDir,
    ...(options.logger !== undefined ? { logger: options.logger } : {}),
  });

  const artifactBaseUrl =
    mediaMode === 'hybrid' ? options.artifactBaseUrl : undefined;
  const traceUrl = resolveArtifactUrl(failure.traceUrl, artifactBaseUrl);
  const videoUrl = resolveArtifactUrl(failure.videoUrl, artifactBaseUrl);

  return {
    category: failure.category,
    matchedRuleId: failure.matchedRuleId,
    summary: failure.summary,
    suggestedAction: failure.suggestedAction,
    rawError: failure.rawError,
    stackTrace: failure.stackTrace,
    ...(screenshot !== undefined ? { screenshot } : {}),
    ...(traceUrl !== undefined ? { traceUrl } : {}),
    ...(videoUrl !== undefined ? { videoUrl } : {}),
  };
}

/**
 * Process a single CanonicalTestResult's media attachments immutably.
 */
export async function processTestMedia(
  test: CanonicalTestResult,
  options: MediaProcessOptions = {},
): Promise<CanonicalTestResult> {
  if (test.failure === undefined) {
    return { ...test };
  }

  const processedFailure = await processFailureMedia(test.failure, options);
  return {
    testId: test.testId,
    title: test.title,
    suite: test.suite,
    filePath: test.filePath,
    status: test.status,
    durationMs: test.durationMs,
    retryCount: test.retryCount,
    ...(test.diffStatus !== undefined ? { diffStatus: test.diffStatus } : {}),
    ...(test.flakinessRate !== undefined
      ? { flakinessRate: test.flakinessRate }
      : {}),
    failure: processedFailure,
  };
}

/**
 * Immutably compress failure screenshots and resolve trace/video artifact links across a CanonicalRun.
 */
export async function processRunMedia(
  run: CanonicalRun,
  options: MediaProcessOptions = {},
): Promise<CanonicalRun> {
  const tests = await Promise.all(
    run.tests.map((test) => processTestMedia(test, options)),
  );

  return {
    runId: run.runId,
    project: run.project,
    team: run.team,
    environment: run.environment,
    timestamp: run.timestamp,
    adapter: run.adapter,
    ...(run.branch !== undefined ? { branch: run.branch } : {}),
    ...(run.commitSha !== undefined ? { commitSha: run.commitSha } : {}),
    ...(run.buildUrl !== undefined ? { buildUrl: run.buildUrl } : {}),
    summary: {
      ...run.summary,
      byCategory: { ...run.summary.byCategory },
    },
    tests,
  };
}
