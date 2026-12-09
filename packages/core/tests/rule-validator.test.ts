import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  parseClassificationRules,
  parseClassificationRulesJson,
  safeParseClassificationRules,
  safeParseClassificationRulesJson,
  sortClassificationRules,
} from '../src/classifier/rule-validator.js';
import { ValidationError } from '../src/errors.js';
import type { ClassificationRule } from '../src/schema/canonical.schema.js';

describe('rule-validator', () => {
  it('validates the repository starter rules/classification.rules.json file cleanly', () => {
    const starterUrl = new URL(
      '../../../rules/classification.rules.json',
      import.meta.url,
    );
    const rawJson = readFileSync(starterUrl, 'utf8');
    const rules = parseClassificationRulesJson(rawJson);

    expect(rules.length).toBe(10);
    expect(rules[0]!.id).toBe('ENV-001');
    expect(rules[0]!.priority).toBe(10);
    expect(rules[rules.length - 1]!.id).toBe('APP-003');
  });

  it('supports both { rules: [...] } object and bare rule arrays while sorting ascending by priority', () => {
    const unsorted: ClassificationRule[] = [
      {
        id: 'APP-LOW',
        priority: 100,
        category: 'APP_BUG',
        match: { errorRegex: '500 Internal Server Error' },
        summary: 'Server 500',
        suggestedAction: 'Check server logs',
      },
      {
        id: 'ENV-HIGH',
        priority: 5,
        category: 'ENV_ISSUE',
        match: { errorRegex: 'ECONNREFUSED', flags: 'i' },
        summary: 'Env refused connection',
        suggestedAction: 'Restart target service',
      },
      {
        id: 'SCR-TIE-1',
        priority: 20,
        category: 'SCRIPT_ISSUE',
        match: { errorRegex: 'strict mode violation' },
        summary: 'Locator matched multiple nodes',
        suggestedAction: 'Narrow locator',
      },
      {
        id: 'SCR-TIE-2',
        priority: 20,
        category: 'SCRIPT_ISSUE',
        match: { errorRegex: 'Timeout \\d+ms exceeded' },
        summary: 'Locator timeout',
        suggestedAction: 'Inspect trace',
      },
    ];

    const fromArray = parseClassificationRules(unsorted);
    expect(fromArray.map((r) => r.id)).toEqual([
      'ENV-HIGH',
      'SCR-TIE-1',
      'SCR-TIE-2',
      'APP-LOW',
    ]);
    // Input array was not mutated
    expect(unsorted[0]!.id).toBe('APP-LOW');
    expect('flags' in fromArray[0]!.match).toBe(true);
    expect('flags' in fromArray[1]!.match).toBe(false);

    const fromWrapper = parseClassificationRules({ rules: unsorted });
    expect(fromWrapper.map((r) => r.id)).toEqual(fromArray.map((r) => r.id));

    expect(sortClassificationRules(unsorted).map((r) => r.id)).toEqual(
      fromArray.map((r) => r.id),
    );
  });

  it('rejects duplicate rule IDs, UNKNOWN category, invalid regex syntax, empty-matching regex, and bad flags', () => {
    const duplicateIds = safeParseClassificationRules([
      {
        id: 'DUP-1',
        priority: 10,
        category: 'SCRIPT_ISSUE',
        match: { errorRegex: 'Timeout' },
        summary: 'Timeout',
        suggestedAction: 'Wait longer',
      },
      {
        id: 'DUP-1',
        priority: 20,
        category: 'APP_BUG',
        match: { errorRegex: 'HTTP 500' },
        summary: '500 error',
        suggestedAction: 'Fix API',
      },
    ]);
    expect(duplicateIds.ok).toBe(false);
    if (!duplicateIds.ok) {
      expect(duplicateIds.error).toBeInstanceOf(ValidationError);
      expect(duplicateIds.error.message).toContain('Duplicate rule id "DUP-1"');
    }

    expect(() =>
      parseClassificationRules([
        {
          id: 'BAD-CAT',
          priority: 10,
          category: 'UNKNOWN',
          match: { errorRegex: 'anything' },
          summary: 'Invalid category',
          suggestedAction: 'Reject',
        },
      ]),
    ).toThrow(ValidationError);

    expect(() =>
      parseClassificationRules([
        {
          id: 'BAD-REGEX',
          priority: 10,
          category: 'SCRIPT_ISSUE',
          match: { errorRegex: '[unclosed' },
          summary: 'Broken regex',
          suggestedAction: 'Fix syntax',
        },
      ]),
    ).toThrow(ValidationError);

    expect(() =>
      parseClassificationRules([
        {
          id: 'EMPTY-MATCH',
          priority: 10,
          category: 'SCRIPT_ISSUE',
          match: { errorRegex: 'foo|' },
          summary: 'Matches empty',
          suggestedAction: 'Fix alternation',
        },
      ]),
    ).toThrow(ValidationError);

    expect(() =>
      parseClassificationRules([
        {
          id: 'BAD-FLAGS',
          priority: 10,
          category: 'SCRIPT_ISSUE',
          match: { errorRegex: 'Timeout', flags: 'ii' },
          summary: 'Duplicate flag',
          suggestedAction: 'Use i once',
        },
      ]),
    ).toThrow(ValidationError);
  });

  it('returns ValidationError cleanly on malformed JSON strings', () => {
    const badJson = safeParseClassificationRulesJson('{ not valid json');
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.error).toBeInstanceOf(ValidationError);
      expect(badJson.error.message).toContain(
        'Invalid classification.rules.json syntax',
      );
    }

    expect(() => parseClassificationRulesJson('null')).toThrow(ValidationError);
  });
});
