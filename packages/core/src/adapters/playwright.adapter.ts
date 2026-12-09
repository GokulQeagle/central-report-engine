import { z } from 'zod';
import {
  DEFAULT_UNKNOWN_ACTION,
  DEFAULT_UNKNOWN_SUMMARY,
  UNMATCHED_RULE_ID,
} from '../classifier/rule-engine.js';
import { IngestionError, getErrorMessage } from '../errors.js';
import {
  computeRunSummary,
  type AdapterContext,
  type CanonicalRun,
  type CanonicalTestResult,
  type FailureDetail,
  type IReportAdapter,
  type TestStatus,
} from '../schema/canonical.schema.js';
import {
  computeTestIdentity,
  normalizeFilePath,
} from '../schema/test-id.js';
import {
  assertNonEmptyRawInputs,
  generateRunId,
  mergeShardedTests,
  parseAdapterContext,
} from './adapter.utils.js';

const ANSI_ESCAPE_REGEX = /\u001b\[[0-9;]*[A-Za-z]/g;

const PlaywrightErrorSchema = z
  .object({
    message: z.string().optional(),
    stack: z.string().optional(),
    value: z.string().optional(),
    snippet: z.string().optional(),
  })
  .passthrough();

const PlaywrightAttachmentSchema = z
  .object({
    name: z.string().default('attachment'),
    contentType: z.string().default('application/octet-stream'),
    path: z.string().optional(),
    body: z.string().optional(),
  })
  .passthrough();

const PlaywrightResultStatusSchema = z.enum([
  'passed',
  'failed',
  'timedOut',
  'skipped',
  'interrupted',
]);

const PlaywrightTestResultSchema = z
  .object({
    workerIndex: z.number().int().min(0).optional(),
    retry: z.number().int().min(0).default(0),
    status: PlaywrightResultStatusSchema,
    duration: z.number().finite().min(0).default(0),
    error: PlaywrightErrorSchema.optional(),
    errors: z.array(PlaywrightErrorSchema).optional(),
    attachments: z.array(PlaywrightAttachmentSchema).optional(),
  })
  .passthrough();

const PlaywrightSpecTestSchema = z
  .object({
    projectName: z.string().optional(),
    expectedStatus: z.string().optional(),
    status: z.enum(['expected', 'unexpected', 'flaky', 'skipped']).optional(),
    results: z.array(PlaywrightTestResultSchema).default([]),
  })
  .passthrough();

const PlaywrightSpecSchema = z
  .object({
    title: z.string().min(1, 'Playwright spec title must not be empty'),
    file: z.string().optional(),
    tests: z.array(PlaywrightSpecTestSchema).default([]),
  })
  .passthrough();

interface PlaywrightSuite {
  title: string;
  file?: string | undefined;
  specs: z.infer<typeof PlaywrightSpecSchema>[];
  suites: PlaywrightSuite[];
}

const PlaywrightSuiteSchema: z.ZodType<
  PlaywrightSuite,
  z.ZodTypeDef,
  unknown
> = z.lazy(() =>
  z
    .object({
      title: z.string().default(''),
      file: z.string().optional(),
      specs: z.array(PlaywrightSpecSchema).default([]),
      suites: z.array(PlaywrightSuiteSchema).default([]),
    })
    .passthrough(),
);

const PlaywrightReportSchema = z
  .object({
    suites: z.array(PlaywrightSuiteSchema),
    errors: z.array(PlaywrightErrorSchema).optional(),
    stats: z
      .object({
        startTime: z.string().optional(),
        duration: z.number().finite().min(0).optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

type PlaywrightReport = z.infer<typeof PlaywrightReportSchema>;
type PlaywrightResult = z.infer<typeof PlaywrightTestResultSchema>;
type PlaywrightErrorEntry = z.infer<typeof PlaywrightErrorSchema>;
type PlaywrightAttachment = z.infer<typeof PlaywrightAttachmentSchema>;

function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPE_REGEX, '');
}

function isFailureResultStatus(
  status: z.infer<typeof PlaywrightResultStatusSchema>,
): boolean {
  return status === 'failed' || status === 'timedOut' || status === 'interrupted';
}

function tryNormalizeFile(rawPath: string): string | undefined {
  if (rawPath.trim().length === 0) {
    return undefined;
  }
  try {
    return normalizeFilePath(rawPath);
  } catch {
    return undefined;
  }
}

function collectErrorsFromResult(result: PlaywrightResult): PlaywrightErrorEntry[] {
  if (result.errors !== undefined && result.errors.length > 0) {
    return result.errors;
  }
  if (result.error !== undefined) {
    return [result.error];
  }
  return [];
}

function extractFailureAttachments(
  attachments: readonly PlaywrightAttachment[],
): {
  screenshot?: string;
  traceUrl?: string;
  videoUrl?: string;
} {
  let screenshot: string | undefined;
  let traceUrl: string | undefined;
  let videoUrl: string | undefined;

  for (const attachment of attachments) {
    const nameLower = attachment.name.toLowerCase();
    const contentTypeLower = attachment.contentType.toLowerCase();
    const pathLower = attachment.path?.toLowerCase() ?? '';

    if (
      screenshot === undefined &&
      (nameLower.includes('screenshot') || contentTypeLower.startsWith('image/'))
    ) {
      if (attachment.body !== undefined && attachment.body.length > 0) {
        screenshot = attachment.body.startsWith('data:')
          ? attachment.body
          : `data:${attachment.contentType};base64,${attachment.body}`;
      } else if (attachment.path !== undefined && attachment.path.trim().length > 0) {
        screenshot = attachment.path.trim();
      }
      continue;
    }

    if (
      traceUrl === undefined &&
      (nameLower.includes('trace') ||
        contentTypeLower === 'application/zip' ||
        pathLower.endsWith('.zip'))
    ) {
      if (attachment.path !== undefined && attachment.path.trim().length > 0) {
        traceUrl = attachment.path.trim();
      }
      continue;
    }

    if (
      videoUrl === undefined &&
      (nameLower.includes('video') || contentTypeLower.startsWith('video/'))
    ) {
      if (attachment.path !== undefined && attachment.path.trim().length > 0) {
        videoUrl = attachment.path.trim();
      }
    }
  }

  return {
    ...(screenshot !== undefined ? { screenshot } : {}),
    ...(traceUrl !== undefined ? { traceUrl } : {}),
    ...(videoUrl !== undefined ? { videoUrl } : {}),
  };
}

function buildFailureDetail(result: PlaywrightResult): FailureDetail {
  const errorEntries = collectErrorsFromResult(result);
  const rawMessages = errorEntries
    .map((entry) => stripAnsi(entry.message ?? entry.value ?? '').trim())
    .filter((value) => value.length > 0);
  const stacks = errorEntries
    .map((entry) => stripAnsi(entry.stack ?? entry.snippet ?? '').trim())
    .filter((value) => value.length > 0);

  const rawError =
    rawMessages.length > 0
      ? rawMessages.join('\n')
      : `Playwright test attempt ended with status "${result.status}"`;
  const stackTrace = stacks.join('\n\n');
  const media = extractFailureAttachments(result.attachments ?? []);

  return {
    category: 'UNKNOWN',
    matchedRuleId: UNMATCHED_RULE_ID,
    summary: DEFAULT_UNKNOWN_SUMMARY,
    suggestedAction: DEFAULT_UNKNOWN_ACTION,
    rawError,
    stackTrace,
    ...media,
  };
}

function findLastFailedAttempt(
  results: readonly PlaywrightResult[],
): PlaywrightResult | undefined {
  for (let i = results.length - 1; i >= 0; i -= 1) {
    const attempt = results[i];
    if (attempt !== undefined && isFailureResultStatus(attempt.status)) {
      return attempt;
    }
  }
  return undefined;
}

function determineOutcome(
  specTest: z.infer<typeof PlaywrightSpecTestSchema>,
): {
  status: TestStatus;
  retryCount: number;
  durationMs: number;
  failure?: FailureDetail;
} {
  const results = specTest.results;
  if (results.length === 0) {
    const fallbackStatus: TestStatus =
      specTest.status === 'skipped'
        ? 'SKIPPED'
        : specTest.status === 'flaky'
          ? 'FLAKY'
          : specTest.status === 'expected'
            ? 'PASSED'
            : 'FAILED';
    return {
      status: fallbackStatus,
      retryCount: 0,
      durationMs: 0,
    };
  }

  const maxRetryIndex = results.reduce(
    (max, entry) => (entry.retry > max ? entry.retry : max),
    0,
  );
  const retryCount = Math.max(results.length - 1, maxRetryIndex);
  const durationMs = results.reduce((sum, entry) => sum + entry.duration, 0);
  const lastAttempt = results[results.length - 1]!;
  const lastFailedAttempt = findLastFailedAttempt(results);
  const hasAnyFailure = lastFailedAttempt !== undefined;

  let status: TestStatus;
  if (lastAttempt.status === 'passed') {
    status = hasAnyFailure ? 'FLAKY' : 'PASSED';
  } else if (lastAttempt.status === 'skipped' && !hasAnyFailure) {
    status = 'SKIPPED';
  } else {
    status = 'FAILED';
  }

  const failure =
    lastFailedAttempt !== undefined
      ? buildFailureDetail(lastFailedAttempt)
      : undefined;

  return {
    status,
    retryCount,
    durationMs,
    ...(failure !== undefined ? { failure } : {}),
  };
}

function decodeRawPlaywrightInput(
  rawInput: unknown,
  shardIndex: number,
  adapterName: string,
): PlaywrightReport {
  let candidate = rawInput;
  if (typeof rawInput === 'string') {
    try {
      candidate = JSON.parse(rawInput);
    } catch (cause) {
      throw new IngestionError(
        `Invalid Playwright JSON syntax in shard #${shardIndex + 1}: ${getErrorMessage(cause)}`,
        { adapter: adapterName, source: `shard-${shardIndex + 1}`, cause },
      );
    }
  }

  const parsed = PlaywrightReportSchema.safeParse(candidate);
  if (!parsed.success) {
    const summary = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new IngestionError(
      `Invalid Playwright report schema in shard #${shardIndex + 1}: ${summary}`,
      { adapter: adapterName, source: `shard-${shardIndex + 1}` },
    );
  }
  return parsed.data;
}

function collectTestsFromSuite(
  suite: PlaywrightSuite,
  suiteChain: readonly string[],
  inheritedFile: string | undefined,
  sink: CanonicalTestResult[],
): void {
  const currentFile =
    suite.file !== undefined && suite.file.trim().length > 0
      ? suite.file
      : inheritedFile;

  const trimmedTitle = suite.title.trim();
  const normalizedTitlePath = tryNormalizeFile(trimmedTitle);
  const normalizedSuiteFile =
    suite.file !== undefined ? tryNormalizeFile(suite.file) : undefined;
  const isFileContainerTitle =
    normalizedTitlePath !== undefined &&
    normalizedSuiteFile !== undefined &&
    normalizedTitlePath === normalizedSuiteFile;

  const nextChain =
    trimmedTitle.length > 0 && !isFileContainerTitle
      ? [...suiteChain, trimmedTitle]
      : suiteChain;

  for (const spec of suite.specs) {
    const rawFilePath =
      spec.file !== undefined && spec.file.trim().length > 0
        ? spec.file
        : currentFile;
    if (rawFilePath === undefined || rawFilePath.trim().length === 0) {
      throw new IngestionError(
        `Playwright spec "${spec.title}" is missing file path metadata`,
        { adapter: 'playwright' },
      );
    }

    const multiProjectSpec = spec.tests.length > 1;
    for (const specTest of spec.tests) {
      const projectName = specTest.projectName?.trim();
      const effectiveSuiteSegments =
        multiProjectSpec &&
        projectName !== undefined &&
        projectName.length > 0 &&
        !nextChain.includes(projectName)
          ? [...nextChain, projectName]
          : nextChain;

      const identity = computeTestIdentity({
        filePath: rawFilePath,
        suite: effectiveSuiteSegments,
        title: spec.title,
      });

      const outcome = determineOutcome(specTest);
      sink.push({
        testId: identity.testId,
        title: identity.title,
        suite: identity.suite,
        filePath: identity.filePath,
        status: outcome.status,
        durationMs: outcome.durationMs,
        retryCount: outcome.retryCount,
        ...(outcome.failure !== undefined ? { failure: outcome.failure } : {}),
      });
    }
  }

  for (const childSuite of suite.suites) {
    collectTestsFromSuite(childSuite, nextChain, currentFile, sink);
  }
}

function extractGlobalRunErrors(
  report: PlaywrightReport,
  shardIndex: number,
): CanonicalTestResult[] {
  const globalErrors = report.errors ?? [];
  if (globalErrors.length === 0) {
    return [];
  }

  return globalErrors.map((entry, errorIndex) => {
    const title = `Global Playwright error #${errorIndex + 1} (shard ${shardIndex + 1})`;
    const identity = computeTestIdentity({
      filePath: 'playwright.global',
      suite: 'Global Setup / Teardown',
      title,
    });
    const rawError = stripAnsi(entry.message ?? entry.value ?? '').trim();
    const stackTrace = stripAnsi(entry.stack ?? entry.snippet ?? '').trim();

    return {
      testId: identity.testId,
      title: identity.title,
      suite: identity.suite,
      filePath: identity.filePath,
      status: 'FAILED',
      durationMs: 0,
      retryCount: 0,
      failure: {
        category: 'UNKNOWN',
        matchedRuleId: UNMATCHED_RULE_ID,
        summary: DEFAULT_UNKNOWN_SUMMARY,
        suggestedAction: DEFAULT_UNKNOWN_ACTION,
        rawError:
          rawError.length > 0 ? rawError : 'Unhandled global Playwright error',
        stackTrace,
      },
    };
  });
}

function resolveRunTimestamp(reports: readonly PlaywrightReport[]): string {
  let earliestMs: number | undefined;
  for (const report of reports) {
    const startTime = report.stats?.startTime;
    if (startTime !== undefined) {
      const parsedMs = Date.parse(startTime);
      if (!Number.isNaN(parsedMs)) {
        if (earliestMs === undefined || parsedMs < earliestMs) {
          earliestMs = parsedMs;
        }
      }
    }
  }

  return earliestMs !== undefined
    ? new Date(earliestMs).toISOString()
    : new Date().toISOString();
}

/**
 * Playwright JSON reporter adapter supporting parallel workers, retries, and shard merging.
 */
export class PlaywrightAdapter implements IReportAdapter {
  readonly name = 'playwright';

  parse(rawInputs: unknown[], context: AdapterContext): CanonicalRun {
    const validatedContext = parseAdapterContext(context);
    assertNonEmptyRawInputs(rawInputs, this.name);

    const decodedReports = rawInputs.map((input, index) =>
      decodeRawPlaywrightInput(input, index, this.name),
    );

    const collectedTests: CanonicalTestResult[] = [];
    decodedReports.forEach((report, shardIndex) => {
      for (const rootSuite of report.suites) {
        collectTestsFromSuite(rootSuite, [], undefined, collectedTests);
      }
      collectedTests.push(...extractGlobalRunErrors(report, shardIndex));
    });

    const tests = mergeShardedTests(collectedTests);
    const timestamp = resolveRunTimestamp(decodedReports);
    const runId = generateRunId(timestamp);

    return {
      runId,
      project: validatedContext.project,
      team: validatedContext.team,
      environment: validatedContext.environment,
      timestamp,
      adapter: this.name,
      ...(validatedContext.branch !== undefined
        ? { branch: validatedContext.branch }
        : {}),
      ...(validatedContext.commitSha !== undefined
        ? { commitSha: validatedContext.commitSha }
        : {}),
      ...(validatedContext.buildUrl !== undefined
        ? { buildUrl: validatedContext.buildUrl }
        : {}),
      summary: computeRunSummary(tests),
      tests,
    };
  }
}
