import { z } from 'zod';
import type {
  BuildWarning,
  CanonicalRun,
  CanonicalTestResult,
  DashboardPayload,
  FailureDetail,
  GlobalDashboardSummary,
  HistoricalRunCompact,
  TeamEnvironmentStream,
} from '@org/central-report-core';
import type { FlakyTestSummary, TrendPoint } from '@org/central-report-core';

export const PAYLOAD_SCRIPT_ELEMENT_ID = 'central-report-data';
const MAX_DECOMPRESSED_BYTES = 128 * 1024 * 1024;
const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

export type PayloadDecodeErrorCode =
  | 'MISSING_ELEMENT'
  | 'EMPTY_PAYLOAD'
  | 'INVALID_BASE64'
  | 'UNSUPPORTED_STREAM_API'
  | 'DECOMPRESS_FAILED'
  | 'INVALID_JSON'
  | 'INVALID_SCHEMA';

export class PayloadDecodeError extends Error {
  readonly code: PayloadDecodeErrorCode;

  constructor(
    code: PayloadDecodeErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'PayloadDecodeError';
    this.code = code;
  }
}

const EnvironmentSchema = z
  .string()
  .trim()
  .min(1)
  .transform((val) => val.toUpperCase());

const TestStatusSchema = z.enum(['PASSED', 'FAILED', 'SKIPPED', 'FLAKY']);
const FailureCategorySchema = z.enum([
  'SCRIPT_ISSUE',
  'APP_BUG',
  'ENV_ISSUE',
  'UNKNOWN',
]);
const DiffStatusSchema = z.enum([
  'NEW_FAIL',
  'FIXED',
  'EXISTING_FAIL',
  'STABLE',
]);

const ByCategorySchema = z
  .object({
    SCRIPT_ISSUE: z.number().int().min(0),
    APP_BUG: z.number().int().min(0),
    ENV_ISSUE: z.number().int().min(0),
    UNKNOWN: z.number().int().min(0),
  })
  .strict();

const RunSummarySchema = z
  .object({
    total: z.number().int().min(0),
    passed: z.number().int().min(0),
    failed: z.number().int().min(0),
    skipped: z.number().int().min(0),
    flaky: z.number().int().min(0),
    passRate: z.number().finite().min(0).max(100),
    durationMs: z.number().finite().min(0),
    byCategory: ByCategorySchema,
  })
  .strict();

const DiffCountsSchema = z
  .object({
    NEW_FAIL: z.number().int().min(0),
    FIXED: z.number().int().min(0),
    EXISTING_FAIL: z.number().int().min(0),
    STABLE: z.number().int().min(0),
  })
  .strict();

const FailureDetailSchema: z.ZodType<FailureDetail, z.ZodTypeDef, unknown> = z
  .object({
    category: FailureCategorySchema,
    matchedRuleId: z.string().min(1),
    summary: z.string(),
    suggestedAction: z.string(),
    rawError: z.string(),
    stackTrace: z.string(),
    screenshot: z.string().min(1).optional(),
    traceUrl: z.string().min(1).optional(),
    videoUrl: z.string().min(1).optional(),
  })
  .strict()
  .transform(
    (entry): FailureDetail => ({
      category: entry.category,
      matchedRuleId: entry.matchedRuleId,
      summary: entry.summary,
      suggestedAction: entry.suggestedAction,
      rawError: entry.rawError,
      stackTrace: entry.stackTrace,
      ...(entry.screenshot !== undefined
        ? { screenshot: entry.screenshot }
        : {}),
      ...(entry.traceUrl !== undefined ? { traceUrl: entry.traceUrl } : {}),
      ...(entry.videoUrl !== undefined ? { videoUrl: entry.videoUrl } : {}),
    }),
  );

const CanonicalTestResultSchema: z.ZodType<
  CanonicalTestResult,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    testId: z.string().min(1),
    title: z.string().min(1),
    suite: z.string(),
    filePath: z.string().min(1),
    status: TestStatusSchema,
    durationMs: z.number().finite().min(0),
    retryCount: z.number().int().min(0),
    diffStatus: DiffStatusSchema.optional(),
    flakinessRate: z.number().finite().min(0).max(100).optional(),
    failure: FailureDetailSchema.optional(),
  })
  .strict()
  .transform(
    (entry): CanonicalTestResult => ({
      testId: entry.testId,
      title: entry.title,
      suite: entry.suite,
      filePath: entry.filePath,
      status: entry.status,
      durationMs: entry.durationMs,
      retryCount: entry.retryCount,
      ...(entry.diffStatus !== undefined
        ? { diffStatus: entry.diffStatus }
        : {}),
      ...(entry.flakinessRate !== undefined
        ? { flakinessRate: entry.flakinessRate }
        : {}),
      ...(entry.failure !== undefined ? { failure: entry.failure } : {}),
    }),
  );

const CanonicalRunSchema: z.ZodType<CanonicalRun, z.ZodTypeDef, unknown> = z
  .object({
    runId: z.string().min(1),
    project: z.string().min(1),
    team: z.string().min(1),
    environment: EnvironmentSchema,
    timestamp: z.string().min(1),
    adapter: z.string().min(1),
    branch: z.string().min(1).optional(),
    commitSha: z.string().min(1).optional(),
    buildUrl: z.string().min(1).optional(),
    summary: RunSummarySchema,
    tests: z.array(CanonicalTestResultSchema),
  })
  .strict()
  .transform(
    (entry): CanonicalRun => ({
      runId: entry.runId,
      project: entry.project,
      team: entry.team,
      environment: entry.environment,
      timestamp: entry.timestamp,
      adapter: entry.adapter,
      ...(entry.branch !== undefined ? { branch: entry.branch } : {}),
      ...(entry.commitSha !== undefined ? { commitSha: entry.commitSha } : {}),
      ...(entry.buildUrl !== undefined ? { buildUrl: entry.buildUrl } : {}),
      summary: entry.summary,
      tests: entry.tests,
    }),
  );

const HistoricalRunCompactSchema: z.ZodType<
  HistoricalRunCompact,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    runId: z.string().min(1),
    timestamp: z.string().min(1),
    branch: z.string().min(1).optional(),
    commitSha: z.string().min(1).optional(),
    buildUrl: z.string().min(1).optional(),
    summary: RunSummarySchema,
    failedTestIds: z.array(z.string().min(1)),
    flakyTestIds: z.array(z.string().min(1)),
  })
  .strict()
  .transform(
    (entry): HistoricalRunCompact => ({
      runId: entry.runId,
      timestamp: entry.timestamp,
      ...(entry.branch !== undefined ? { branch: entry.branch } : {}),
      ...(entry.commitSha !== undefined ? { commitSha: entry.commitSha } : {}),
      ...(entry.buildUrl !== undefined ? { buildUrl: entry.buildUrl } : {}),
      summary: entry.summary,
      failedTestIds: entry.failedTestIds,
      flakyTestIds: entry.flakyTestIds,
    }),
  );

const FlakyTestSummarySchema: z.ZodType<
  FlakyTestSummary,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    testId: z.string().min(1),
    title: z.string().min(1),
    suite: z.string(),
    filePath: z.string().min(1),
    flakinessRate: z.number().finite().min(0).max(100),
  })
  .strict();

const TrendPointSchema: z.ZodType<TrendPoint, z.ZodTypeDef, unknown> = z
  .object({
    runId: z.string().min(1),
    timestamp: z.string().min(1),
    passRate: z.number().finite().min(0).max(100),
    total: z.number().int().min(0),
    passed: z.number().int().min(0),
    failed: z.number().int().min(0),
    skipped: z.number().int().min(0),
    flaky: z.number().int().min(0),
    durationMs: z.number().finite().min(0),
    byCategory: ByCategorySchema,
  })
  .strict();

const TeamEnvironmentStreamSchema: z.ZodType<
  TeamEnvironmentStream,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    streamKey: z.string().min(1),
    project: z.string().min(1),
    team: z.string().min(1),
    environment: EnvironmentSchema,
    latestRun: CanonicalRunSchema,
    diffCounts: DiffCountsSchema,
    historyRuns: z.array(HistoricalRunCompactSchema),
    flakyTests: z.array(FlakyTestSummarySchema),
    trendSeries: z.array(TrendPointSchema),
  })
  .strict();

const GlobalDashboardSummarySchema: z.ZodType<
  GlobalDashboardSummary,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    totalStreams: z.number().int().min(0),
    totalProjects: z.number().int().min(0),
    totalTeams: z.number().int().min(0),
    totalTests: z.number().int().min(0),
    passed: z.number().int().min(0),
    failed: z.number().int().min(0),
    skipped: z.number().int().min(0),
    flaky: z.number().int().min(0),
    passRate: z.number().finite().min(0).max(100),
    byCategory: ByCategorySchema,
    diffCounts: DiffCountsSchema,
  })
  .strict();

const BuildWarningSchema: z.ZodType<BuildWarning, z.ZodTypeDef, unknown> = z
  .object({
    source: z.string().min(1),
    message: z.string().min(1),
  })
  .strict();

export const BrowserDashboardPayloadSchema: z.ZodType<
  DashboardPayload,
  z.ZodTypeDef,
  unknown
> = z
  .object({
    schemaVersion: z.literal('1.0'),
    generatedAt: z.string().min(1),
    environments: z.array(EnvironmentSchema),
    globalSummary: GlobalDashboardSummarySchema,
    streams: z.array(TeamEnvironmentStreamSchema),
    warnings: z.array(BuildWarningSchema),
  })
  .strict();

/**
 * Decode a strict Base64 string into bytes without recursion or spread stack overflows.
 */
export function decodeBase64ToBytes(base64: string): Uint8Array {
  const normalized = base64.replace(/\s+/g, '');
  if (
    normalized.length === 0 ||
    normalized.length % 4 !== 0 ||
    !STRICT_BASE64_REGEX.test(normalized)
  ) {
    throw new PayloadDecodeError(
      'INVALID_BASE64',
      'Embedded report payload is not valid Base64 data.',
    );
  }

  let binary: string;
  try {
    binary = globalThis.atob(normalized);
  } catch (cause) {
    throw new PayloadDecodeError(
      'INVALID_BASE64',
      'Failed to decode Base64 report payload.',
      { cause },
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Decompress a Base64-encoded gzip payload into a UTF-8 JSON string using native DecompressionStream.
 */
export async function decompressGzipBase64ToText(
  base64: string,
  maxDecompressedBytes: number = MAX_DECOMPRESSED_BYTES,
): Promise<string> {
  if (typeof globalThis.DecompressionStream !== 'function') {
    throw new PayloadDecodeError(
      'UNSUPPORTED_STREAM_API',
      'This browser does not support native DecompressionStream("gzip"). Please use a modern Chromium, Firefox, or Safari browser.',
    );
  }

  const compressedBytes = decodeBase64ToBytes(base64);
  const ownedBytes = new Uint8Array(compressedBytes.byteLength);
  ownedBytes.set(compressedBytes);

  const sourceStream = new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(ownedBytes);
      controller.close();
    },
  });

  const decompressedStream = sourceStream.pipeThrough(
    new globalThis.DecompressionStream('gzip'),
  );
  const reader = decompressedStream.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });

  const parts: string[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxDecompressedBytes) {
        await reader.cancel();
        throw new PayloadDecodeError(
          'DECOMPRESS_FAILED',
          `Decompressed payload exceeds safety limit of ${maxDecompressedBytes} bytes.`,
        );
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join('');
  } catch (cause) {
    if (cause instanceof PayloadDecodeError) {
      throw cause;
    }
    throw new PayloadDecodeError(
      'DECOMPRESS_FAILED',
      'Failed to decompress gzip report payload. The embedded archive may be corrupt or truncated.',
      { cause },
    );
  } finally {
    reader.releaseLock();
  }
}

/**
 * Validate an unknown parsed object against the canonical DashboardPayload v1.0 contract.
 */
export function parseDashboardPayload(raw: unknown): DashboardPayload {
  const parsed = BrowserDashboardPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const detail = firstIssue
      ? `${firstIssue.path.join('.') || '<root>'}: ${firstIssue.message}`
      : 'Schema mismatch';
    throw new PayloadDecodeError(
      'INVALID_SCHEMA',
      `Invalid dashboard payload format (${detail}).`,
    );
  }
  return parsed.data;
}

/**
 * Decode, decompress, JSON-parse, and Zod-validate a Base64-encoded gzip dashboard payload.
 */
export async function decompressDashboardPayload(
  base64: string,
  maxDecompressedBytes: number = MAX_DECOMPRESSED_BYTES,
): Promise<DashboardPayload> {
  const jsonText = await decompressGzipBase64ToText(
    base64,
    maxDecompressedBytes,
  );

  let decoded: unknown;
  try {
    decoded = JSON.parse(jsonText);
  } catch (cause) {
    throw new PayloadDecodeError(
      'INVALID_JSON',
      'Decompressed report payload is not valid JSON.',
      { cause },
    );
  }

  return parseDashboardPayload(decoded);
}

/**
 * Locate the injected script tag inside the HTML document and return the validated DashboardPayload.
 */
export async function loadDashboardPayloadFromDocument(
  doc: Document = document,
  elementId: string = PAYLOAD_SCRIPT_ELEMENT_ID,
): Promise<DashboardPayload> {
  const scriptEl = doc.getElementById(elementId);
  if (scriptEl === null) {
    throw new PayloadDecodeError(
      'MISSING_ELEMENT',
      `Could not find payload container <script id="${elementId}"> in HTML document.`,
    );
  }

  const base64 = (scriptEl.textContent ?? '').trim();
  if (base64.length === 0) {
    throw new PayloadDecodeError(
      'EMPTY_PAYLOAD',
      'No embedded test execution payload found in this HTML shell. Run "central-report build" to populate report data.',
    );
  }

  return decompressDashboardPayload(base64);
}

/**
 * Format duration milliseconds into human-readable units (ms, s, or m/s).
 */
export function formatDurationMs(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return '0ms';
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)}ms`;
  }
  const totalSeconds = durationMs / 1000;
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(totalSeconds < 10 ? 2 : 1)}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  if (seconds === 60) {
    return `${minutes + 1}m 0s`;
  }
  return `${minutes}m ${seconds}s`;
}

/**
 * Format a numeric percentage cleanly with up to 1 decimal place.
 */
export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) {
    return '0%';
  }
  const clamped = Math.min(100, Math.max(0, value));
  return Number.isInteger(clamped) ? `${clamped}%` : `${clamped.toFixed(1)}%`;
}

/**
 * Format an ISO-8601 timestamp into concise human-readable UTC format.
 */
export function formatTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  return parsed.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

/**
 * Allow only explicit http:// or https:// external links to neutralize javascript: or data: link payloads.
 */
export function sanitizeHttpUrl(url: string | undefined): string | undefined {
  if (url === undefined) {
    return undefined;
  }
  const trimmed = url.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * Allow WebP/PNG/JPEG Base64 data URIs or safe HTTP(S) URLs for embedded screenshot rendering.
 */
export function sanitizeImageSrc(src: string | undefined): string | undefined {
  if (src === undefined) {
    return undefined;
  }
  const trimmed = src.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  if (/^data:image\/(?:webp|png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}
