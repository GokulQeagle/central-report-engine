import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UNKNOWN_ACTION,
  DEFAULT_UNKNOWN_SUMMARY,
  UNMATCHED_RULE_ID,
  classifyCanonicalRun,
  classifyFailureText,
  compileClassificationRules,
} from '../src/classifier/rule-engine.js';
import { parseClassificationRulesJson } from '../src/classifier/rule-validator.js';
import { ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
  type CanonicalTestResult,
  type ClassificationRule,
} from '../src/schema/canonical.schema.js';
import { generateTestId } from '../src/schema/test-id.js';

describe('rule-engine', () => {
  it('evaluates rules in ascending priority order (lowest number wins; first match wins)', () => {
    const rules: ClassificationRule[] = [
      {
        id: 'APP-GENERIC',
        priority: 100,
        category: 'APP_BUG',
        match: { errorRegex: 'Timeout|500' },
        summary: 'Generic app failure',
        suggestedAction: 'Investigate app',
      },
      {
        id: 'ENV-OUTAGE',
        priority: 10,
        category: 'ENV_ISSUE',
        match: { errorRegex: 'HTTP 503|Service Unavailable' },
        summary: 'Environment 503 outage',
        suggestedAction: 'Check ingress health',
      },
      {
        id: 'SCR-LOCATOR-TIMEOUT',
        priority: 40,
        category: 'SCRIPT_ISSUE',
        match: { errorRegex: 'locator\\.click: Timeout \\d+ms exceeded' },
        summary: 'Locator click timeout',
        suggestedAction: 'Update locator',
      },
    ];

    const scriptMatch = classifyFailureText(
      'locator.click: Timeout 30000ms exceeded',
      'at checkout.spec.ts:24',
      rules,
    );
    expect(scriptMatch).toEqual({
      category: 'SCRIPT_ISSUE',
      matchedRuleId: 'SCR-LOCATOR-TIMEOUT',
      summary: 'Locator click timeout',
      suggestedAction: 'Update locator',
    });

    const envMatch = classifyFailureText(
      'Received HTTP 503 Service Unavailable after Timeout',
      '',
      rules,
    );
    expect(envMatch.matchedRuleId).toBe('ENV-OUTAGE');
    expect(envMatch.category).toBe('ENV_ISSUE');
  });

  it('avoids stateful RegExp lastIndex bugs when flags include "g"', () => {
    const rules: ClassificationRule[] = [
      {
        id: 'SCR-GLOBAL',
        priority: 10,
        category: 'SCRIPT_ISSUE',
        match: { errorRegex: 'strict mode violation', flags: 'gi' },
        summary: 'Strict mode violation',
        suggestedAction: 'Make locator unique',
      },
    ];

    const compiled = compileClassificationRules(rules);
    for (let i = 0; i < 5; i += 1) {
      const match = classifyFailureText(
        'Error: strict mode violation: locator resolved to 2 elements',
        '',
        compiled,
      );
      expect(match.matchedRuleId).toBe('SCR-GLOBAL');
    }
  });

  it('tags unmatched or blank failures as UNKNOWN while preserving rawError and stackTrace', () => {
    const rules: ClassificationRule[] = [
      {
        id: 'APP-ONLY',
        priority: 10,
        category: 'APP_BUG',
        match: { errorRegex: 'HTTP 500' },
        summary: '500 error',
        suggestedAction: 'Inspect backend',
      },
    ];

    const unmatched = classifyFailureText(
      'Weird custom assertion failure XYZ-999',
      'at custom.spec.ts:9',
      rules,
    );
    expect(unmatched).toEqual({
      category: 'UNKNOWN',
      matchedRuleId: UNMATCHED_RULE_ID,
      summary: DEFAULT_UNKNOWN_SUMMARY,
      suggestedAction: DEFAULT_UNKNOWN_ACTION,
    });

    const emptyRulesMatch = classifyFailureText('HTTP 500', '', []);
    expect(emptyRulesMatch.category).toBe('UNKNOWN');
    expect(emptyRulesMatch.matchedRuleId).toBe(UNMATCHED_RULE_ID);
  });

  it('classifies CanonicalRun failures using starter classification.rules.json and updates summary.byCategory', () => {
    const starterUrl = new URL(
      '../../../rules/classification.rules.json',
      import.meta.url,
    );
    const rules = parseClassificationRulesJson(readFileSync(starterUrl, 'utf8'));

    const tests: CanonicalTestResult[] = [
      {
        testId: generateTestId('tests/a.spec.ts', 'Auth', 'passes'),
        title: 'passes',
        suite: 'Auth',
        filePath: 'tests/a.spec.ts',
        status: 'PASSED',
        durationMs: 500,
        retryCount: 0,
      },
      {
        testId: generateTestId('tests/b.spec.ts', 'Checkout', 'clicks pay'),
        title: 'clicks pay',
        suite: 'Checkout',
        filePath: 'tests/b.spec.ts',
        status: 'FAILED',
        durationMs: 31000,
        retryCount: 2,
        failure: {
          category: 'UNKNOWN',
          matchedRuleId: UNMATCHED_RULE_ID,
          summary: DEFAULT_UNKNOWN_SUMMARY,
          suggestedAction: DEFAULT_UNKNOWN_ACTION,
          rawError: 'locator.click: Timeout 30000ms exceeded.',
          stackTrace: 'at checkout.spec.ts:55',
          screenshot: 'data:image/webp;base64,AAAA',
        },
      },
      {
        testId: generateTestId('tests/c.spec.ts', 'Profile', 'saves avatar'),
        title: 'saves avatar',
        suite: 'Profile',
        filePath: 'tests/c.spec.ts',
        status: 'FAILED',
        durationMs: 1800,
        retryCount: 1,
        failure: {
          category: 'UNKNOWN',
          matchedRuleId: UNMATCHED_RULE_ID,
          summary: DEFAULT_UNKNOWN_SUMMARY,
          suggestedAction: DEFAULT_UNKNOWN_ACTION,
          rawError: 'expect(received).toBeVisible() failed',
          stackTrace: 'Expected element to be visible, Received hidden',
        },
      },
      {
        testId: generateTestId('tests/d.spec.ts', 'Catalog', 'loads catalog'),
        title: 'loads catalog',
        suite: 'Catalog',
        filePath: 'tests/d.spec.ts',
        status: 'FAILED',
        durationMs: 250,
        retryCount: 0,
        failure: {
          category: 'UNKNOWN',
          matchedRuleId: UNMATCHED_RULE_ID,
          summary: DEFAULT_UNKNOWN_SUMMARY,
          suggestedAction: DEFAULT_UNKNOWN_ACTION,
          rawError: 'page.goto: net::ERR_CONNECTION_REFUSED at https://qa.local',
          stackTrace: 'at catalog.spec.ts:10',
        },
      },
      {
        testId: generateTestId('tests/e.spec.ts', 'Reports', 'exports csv'),
        title: 'exports csv',
        suite: 'Reports',
        filePath: 'tests/e.spec.ts',
        status: 'FAILED',
        durationMs: 900,
        retryCount: 0,
        failure: {
          category: 'UNKNOWN',
          matchedRuleId: UNMATCHED_RULE_ID,
          summary: DEFAULT_UNKNOWN_SUMMARY,
          suggestedAction: DEFAULT_UNKNOWN_ACTION,
          rawError: 'Custom domain invariant XYZ failed',
          stackTrace: 'at reports.spec.ts:88',
        },
      },
    ];

    const rawRun: CanonicalRun = {
      runId: '2026-12-09T00-10-00-000Z-11111111-2222-4333-8444-555555555555',
      project: 'storefront',
      team: 'web-qa',
      environment: 'QA',
      timestamp: '2026-12-09T00:10:00.000Z',
      adapter: 'playwright',
      summary: computeRunSummary(tests),
      tests,
    };

    const classified = classifyCanonicalRun(rawRun, rules);

    // Original run remains untouched
    expect(rawRun.tests[1]!.failure!.category).toBe('UNKNOWN');

    expect(classified.tests[1]!.failure!.category).toBe('SCRIPT_ISSUE');
    expect(classified.tests[1]!.failure!.matchedRuleId).toBe('SCR-002');
    expect(classified.tests[1]!.failure!.screenshot).toBe(
      'data:image/webp;base64,AAAA',
    );
    expect(classified.tests[2]!.failure!.category).toBe('APP_BUG');
    expect(classified.tests[2]!.failure!.matchedRuleId).toBe('APP-002');
    expect(classified.tests[3]!.failure!.category).toBe('ENV_ISSUE');
    expect(classified.tests[3]!.failure!.matchedRuleId).toBe('ENV-001');
    expect(classified.tests[4]!.failure!.category).toBe('UNKNOWN');
    expect(classified.tests[4]!.failure!.rawError).toBe(
      'Custom domain invariant XYZ failed',
    );

    expect(classified.summary.byCategory).toEqual({
      SCRIPT_ISSUE: 1,
      APP_BUG: 1,
      ENV_ISSUE: 1,
      UNKNOWN: 1,
    });
  });

  it('rejects invalid unvalidated rules passed directly to compileClassificationRules', () => {
    expect(() =>
      compileClassificationRules([
        {
          id: 'BAD',
          priority: 1,
          category: 'SCRIPT_ISSUE',
          match: { errorRegex: '[unclosed' },
          summary: 'Broken',
          suggestedAction: 'Fix',
        },
      ]),
    ).toThrow(ValidationError);
  });
});
