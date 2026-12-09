import { ValidationError, getErrorMessage } from '../errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
  type ClassificationRule,
  type FailureCategory,
  type FailureDetail,
} from '../schema/canonical.schema.js';
import { sortClassificationRules } from './rule-validator.js';

export const UNMATCHED_RULE_ID = 'UNMATCHED';
export const DEFAULT_UNKNOWN_SUMMARY =
  'Failure did not match any configured classification rule.';
export const DEFAULT_UNKNOWN_ACTION =
  'Inspect raw error and stack trace, then add a rule to rules/classification.rules.json.';

export interface ClassificationMatch {
  readonly category: FailureCategory;
  readonly matchedRuleId: string;
  readonly summary: string;
  readonly suggestedAction: string;
}

export interface CompiledClassificationRule {
  readonly rule: ClassificationRule;
  readonly regex: RegExp;
}

function isCompiledRuleArray(
  rules:
    | readonly ClassificationRule[]
    | readonly CompiledClassificationRule[],
): rules is readonly CompiledClassificationRule[] {
  const first = rules[0];
  return first !== undefined && 'regex' in first && 'rule' in first;
}

/**
 * Sort rules in ascending priority order (lowest number wins) and compile stateless RegExps.
 */
export function compileClassificationRules(
  rules: readonly ClassificationRule[],
): CompiledClassificationRule[] {
  const sorted = sortClassificationRules(rules);
  return sorted.map((rule) => {
    const rawFlags = rule.match.flags ?? 'i';
    // Strip stateful g/y flags so .test() remains pure and deterministic across repeated evaluations.
    const statelessFlags = rawFlags.replace(/[gy]/g, '');
    let regex: RegExp;
    try {
      regex = new RegExp(rule.match.errorRegex, statelessFlags);
    } catch (cause) {
      throw new ValidationError(
        `Invalid classification rule "${rule.id}" regex "${rule.match.errorRegex}": ${getErrorMessage(cause)}`,
        { cause },
      );
    }

    if (regex.test('')) {
      throw new ValidationError(
        `Classification rule "${rule.id}" regex "${rule.match.errorRegex}" must not match an empty string`,
      );
    }

    return { rule, regex };
  });
}

/**
 * Purely evaluate rawError and stackTrace against priority-sorted rules (first match wins).
 */
export function classifyFailureText(
  rawError: string,
  stackTrace: string,
  rules:
    | readonly ClassificationRule[]
    | readonly CompiledClassificationRule[],
): ClassificationMatch {
  const compiled = isCompiledRuleArray(rules)
    ? rules
    : compileClassificationRules(rules);

  const searchTarget =
    stackTrace.length > 0 ? `${rawError}\n${stackTrace}` : rawError;

  if (searchTarget.trim().length > 0) {
    for (const entry of compiled) {
      if (entry.regex.test(searchTarget)) {
        return {
          category: entry.rule.category,
          matchedRuleId: entry.rule.id,
          summary: entry.rule.summary,
          suggestedAction: entry.rule.suggestedAction,
        };
      }
    }
  }

  return {
    category: 'UNKNOWN',
    matchedRuleId: UNMATCHED_RULE_ID,
    summary: DEFAULT_UNKNOWN_SUMMARY,
    suggestedAction: DEFAULT_UNKNOWN_ACTION,
  };
}

/**
 * Create a reusable pure failure classifier with rules pre-sorted and pre-compiled once.
 */
export function createFailureClassifier(
  rules: readonly ClassificationRule[],
): (failure: FailureDetail) => FailureDetail {
  const compiled = compileClassificationRules(rules);
  return (failure: FailureDetail): FailureDetail =>
    classifyFailureDetail(failure, compiled);
}

/**
 * Classify a FailureDetail while preserving rawError, stackTrace, and optional media/artifact links.
 */
export function classifyFailureDetail(
  failure: FailureDetail,
  rules:
    | readonly ClassificationRule[]
    | readonly CompiledClassificationRule[],
): FailureDetail {
  const match = classifyFailureText(failure.rawError, failure.stackTrace, rules);

  return {
    category: match.category,
    matchedRuleId: match.matchedRuleId,
    summary: match.summary,
    suggestedAction: match.suggestedAction,
    rawError: failure.rawError,
    stackTrace: failure.stackTrace,
    ...(failure.screenshot !== undefined
      ? { screenshot: failure.screenshot }
      : {}),
    ...(failure.traceUrl !== undefined ? { traceUrl: failure.traceUrl } : {}),
    ...(failure.videoUrl !== undefined ? { videoUrl: failure.videoUrl } : {}),
  };
}

/**
 * Return a new CanonicalTestResult with its FailureDetail classified if present.
 */
export function classifyTestResult(
  test: CanonicalTestResult,
  rules:
    | readonly ClassificationRule[]
    | readonly CompiledClassificationRule[],
): CanonicalTestResult {
  if (test.failure === undefined) {
    return { ...test };
  }

  const classifiedFailure = classifyFailureDetail(test.failure, rules);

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
    failure: classifiedFailure,
  };
}

/**
 * Purely classify all failures in a CanonicalRun and recalculate summary.byCategory.
 */
export function classifyCanonicalRun(
  run: CanonicalRun,
  rules: readonly ClassificationRule[],
): CanonicalRun {
  const compiled = compileClassificationRules(rules);
  const tests = run.tests.map((test) => classifyTestResult(test, compiled));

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
    summary: computeRunSummary(tests),
    tests,
  };
}
