import { ValidationError, getErrorMessage } from '../errors.js';
import type {
  CanonicalRun,
  CanonicalTestResult,
  FailureDetail,
} from '../schema/canonical.schema.js';
import type { NormalizedCustomRedactPattern } from '../schema/report-config.schema.js';

export const REDACTED_PLACEHOLDER = '[REDACTED]';

interface CompiledRedactionRule {
  readonly regex: RegExp;
  readonly replacement: string;
}

const SENSITIVE_KEY_NAMES =
  'api[-_]?key|x[-_]?api[-_]?key|access[-_]?token|refresh[-_]?token|id[-_]?token|auth[-_]?token|client[-_]?secret|secret[-_]?key|private[-_]?key|password|passwd|pwd|secret|token';

const BUILTIN_RULES: readonly CompiledRedactionRule[] = [
  // Authorization header Bearer / Basic schemes
  {
    regex: /(\bAuthorization\s*[:=]\s*["']?Bearer\s+)(?!\[REDACTED\])[^\s"',;)}\]\r\n]+/gi,
    replacement: `$1${REDACTED_PLACEHOLDER}`,
  },
  {
    regex: /(\bAuthorization\s*[:=]\s*["']?Basic\s+)(?!\[REDACTED\])[A-Za-z0-9+/=]{4,}/gi,
    replacement: `$1${REDACTED_PLACEHOLDER}`,
  },
  // Standalone Bearer / Basic token occurrences in logs
  {
    regex: /(\bBearer\s+)(?!\[REDACTED\])[A-Za-z0-9._~+/=-]{8,}/g,
    replacement: `$1${REDACTED_PLACEHOLDER}`,
  },
  {
    regex: /(\bBasic\s+)(?!\[REDACTED\])[A-Za-z0-9+/]{8,}={0,2}/g,
    replacement: `$1${REDACTED_PLACEHOLDER}`,
  },
  // URL userinfo password (e.g. https://user:pass@host)
  {
    regex: /(https?:\/\/[^:/\s@]+:)(?!\[REDACTED\])[^@\s/]+(@)/gi,
    replacement: `$1${REDACTED_PLACEHOLDER}$2`,
  },
  // JWT three-segment tokens (header.payload.signature starting with eyJ)
  {
    regex: /\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g,
    replacement: REDACTED_PLACEHOLDER,
  },
  // Quoted key-value or JSON secret fields
  {
    regex: new RegExp(
      `(["']?(?:${SENSITIVE_KEY_NAMES})["']?\\s*[:=]\\s*["'])(?!\\[REDACTED\\])([^"'\\r\\n]+)(["'])`,
      'gi',
    ),
    replacement: `$1${REDACTED_PLACEHOLDER}$3`,
  },
  // Unquoted key=value / header: value / query-param secrets
  {
    regex: new RegExp(
      `(\\b(?:${SENSITIVE_KEY_NAMES})\\s*[:=]\\s*)(?!\\[REDACTED\\])([^\\s"',;&)}\\]\\r\\n]+)`,
      'gi',
    ),
    replacement: `$1${REDACTED_PLACEHOLDER}`,
  },
];

function ensureGlobalFlag(flags: string): string {
  return flags.includes('g') ? flags : `${flags}g`;
}

function compileCustomRules(
  customPatterns: readonly NormalizedCustomRedactPattern[],
): CompiledRedactionRule[] {
  return customPatterns.map((entry) => {
    const flags = ensureGlobalFlag(entry.flags);
    let compiled: RegExp;
    try {
      compiled = new RegExp(entry.pattern, flags);
    } catch (cause) {
      throw new ValidationError(
        `Invalid custom redaction pattern "${entry.pattern}": ${getErrorMessage(cause)}`,
        { cause },
      );
    }

    if (compiled.test('')) {
      throw new ValidationError(
        `Custom redaction pattern "${entry.pattern}" must not match an empty string`,
      );
    }

    compiled.lastIndex = 0;
    return {
      regex: compiled,
      replacement: entry.replacement,
    };
  });
}

function applyCompiledRules(
  input: string,
  rules: readonly CompiledRedactionRule[],
): string {
  let output = input;
  for (const rule of rules) {
    rule.regex.lastIndex = 0;
    output = output.replace(rule.regex, rule.replacement);
  }
  return output;
}

/**
 * Purely redact built-in secret patterns and custom regex patterns from a text string.
 */
export function redactText(
  input: string,
  customPatterns: readonly NormalizedCustomRedactPattern[] = [],
): string {
  if (input.length === 0) {
    return input;
  }

  const customRules = compileCustomRules(customPatterns);
  const afterBuiltins = applyCompiledRules(input, BUILTIN_RULES);
  return customRules.length > 0
    ? applyCompiledRules(afterBuiltins, customRules)
    : afterBuiltins;
}

/**
 * Create a reusable pure redactor function with pre-compiled custom patterns.
 */
export function createTextRedactor(
  customPatterns: readonly NormalizedCustomRedactPattern[] = [],
): (input: string) => string {
  const customRules = compileCustomRules(customPatterns);
  const allRules =
    customRules.length > 0 ? [...BUILTIN_RULES, ...customRules] : BUILTIN_RULES;

  return (input: string): string => {
    if (input.length === 0) {
      return input;
    }
    return applyCompiledRules(input, allRules);
  };
}

function redactFailureDetail(
  failure: FailureDetail,
  redact: (input: string) => string,
): FailureDetail {
  const screenshot =
    failure.screenshot !== undefined
      ? failure.screenshot.startsWith('data:image/')
        ? failure.screenshot
        : redact(failure.screenshot)
      : undefined;
  const traceUrl =
    failure.traceUrl !== undefined ? redact(failure.traceUrl) : undefined;
  const videoUrl =
    failure.videoUrl !== undefined ? redact(failure.videoUrl) : undefined;

  return {
    category: failure.category,
    matchedRuleId: failure.matchedRuleId,
    summary: redact(failure.summary),
    suggestedAction: redact(failure.suggestedAction),
    rawError: redact(failure.rawError),
    stackTrace: redact(failure.stackTrace),
    ...(screenshot !== undefined ? { screenshot } : {}),
    ...(traceUrl !== undefined ? { traceUrl } : {}),
    ...(videoUrl !== undefined ? { videoUrl } : {}),
  };
}

function redactTestResult(
  test: CanonicalTestResult,
  redact: (input: string) => string,
): CanonicalTestResult {
  const failure =
    test.failure !== undefined
      ? redactFailureDetail(test.failure, redact)
      : undefined;

  return {
    testId: test.testId,
    title: redact(test.title),
    suite: redact(test.suite),
    filePath: test.filePath,
    status: test.status,
    durationMs: test.durationMs,
    retryCount: test.retryCount,
    ...(test.diffStatus !== undefined ? { diffStatus: test.diffStatus } : {}),
    ...(test.flakinessRate !== undefined
      ? { flakinessRate: test.flakinessRate }
      : {}),
    ...(failure !== undefined ? { failure } : {}),
  };
}

/**
 * Return a deep-redacted copy of a CanonicalRun without mutating the original object.
 */
export function redactCanonicalRun(
  run: CanonicalRun,
  customPatterns: readonly NormalizedCustomRedactPattern[] = [],
): CanonicalRun {
  const redact = createTextRedactor(customPatterns);
  const buildUrl = run.buildUrl !== undefined ? redact(run.buildUrl) : undefined;

  return {
    runId: run.runId,
    project: run.project,
    team: run.team,
    environment: run.environment,
    timestamp: run.timestamp,
    adapter: run.adapter,
    ...(run.branch !== undefined ? { branch: run.branch } : {}),
    ...(run.commitSha !== undefined ? { commitSha: run.commitSha } : {}),
    ...(buildUrl !== undefined ? { buildUrl } : {}),
    summary: {
      ...run.summary,
      byCategory: { ...run.summary.byCategory },
    },
    tests: run.tests.map((test) => redactTestResult(test, redact)),
  };
}
