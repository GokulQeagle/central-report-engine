import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  STANDARD_ENVIRONMENTS,
  parseReportConfig,
  parseReportConfigJson,
  resolveEnvironment,
  safeParseReportConfig,
} from '../src/schema/report-config.schema.js';

describe('report-config.schema', () => {
  it('hydrates full defaults from an empty config object', () => {
    const config = parseReportConfig({});

    expect(config.environments.allowed).toEqual([...STANDARD_ENVIRONMENTS]);
    expect(config.environments.allowCustom).toBe(true);
    expect(config.retention.maxRunsPerTeam).toBe(30);
    expect(config.storage.type).toBe('git-json');
    expect(config.storage.gitJson).toEqual({
      branch: 'report-history',
      historyDir: 'history',
      remote: 'origin',
      repoPath: '.',
      maxRetries: 3,
      baseBackoffMs: 500,
    });
    expect(config.storage.sqlite).toEqual({
      dbPath: '.central-report/history.db',
      busyTimeoutMs: 5000,
      walMode: true,
    });
    expect(config.mediaMode).toBe('hybrid');
    expect(config.media).toEqual({
      maxScreenshotWidth: 1024,
      webpQuality: 75,
      maxHtmlBytes: 5 * 1024 * 1024,
    });
    expect(config.rulesPath).toBe('rules/classification.rules.json');
    expect(config.security.customRedactPatterns).toEqual([]);
    expect('$schema' in config).toBe(false);
  });

  it('normalizes and deduplicates environments.allowed to uppercase', () => {
    const config = parseReportConfig({
      environments: {
        allowed: [' qa ', 'sit', 'QA', 'pre-prod', 'perf_1'],
        allowCustom: false,
      },
    });

    expect(config.environments.allowed).toEqual(['QA', 'SIT', 'PRE-PROD', 'PERF_1']);
    expect(config.environments.allowCustom).toBe(false);
  });

  it('supports string and object customRedactPatterns while omitting undefined labels', () => {
    const config = parseReportConfig({
      security: {
        customRedactPatterns: [
          'x-api-key=[A-Za-z0-9]+',
          {
            pattern: 'session_[0-9a-f]{16}',
            flags: 'g',
            replacement: '[SESSION_MASKED]',
            label: 'session-token',
          },
        ],
      },
    });

    expect(config.security.customRedactPatterns).toEqual([
      {
        pattern: 'x-api-key=[A-Za-z0-9]+',
        flags: 'gi',
        replacement: '[REDACTED]',
      },
      {
        pattern: 'session_[0-9a-f]{16}',
        flags: 'g',
        replacement: '[SESSION_MASKED]',
        label: 'session-token',
      },
    ]);
    expect('label' in config.security.customRedactPatterns[0]!).toBe(false);
  });

  it('rejects unknown keys, out-of-range retention, invalid regexes, and empty-matching regexes', () => {
    const unknownKey = safeParseReportConfig({ unknownOption: true });
    expect(unknownKey.ok).toBe(false);
    if (!unknownKey.ok) {
      expect(unknownKey.error).toBeInstanceOf(ValidationError);
    }

    expect(() =>
      parseReportConfig({ retention: { maxRunsPerTeam: 0 } }),
    ).toThrow(ValidationError);

    expect(() =>
      parseReportConfig({
        security: { customRedactPatterns: ['[unclosed-group'] },
      }),
    ).toThrow(ValidationError);

    expect(() =>
      parseReportConfig({
        security: { customRedactPatterns: ['token=.*|'] },
      }),
    ).toThrow(ValidationError);

    expect(() =>
      parseReportConfig({
        security: {
          customRedactPatterns: [{ pattern: 'secret=\\w+', flags: 'gg' }],
        },
      }),
    ).toThrow(ValidationError);
  });

  it('parses valid JSON strings and throws ValidationError on malformed JSON', () => {
    const config = parseReportConfigJson(
      JSON.stringify({
        mediaMode: 'offline',
        storage: { type: 'sqlite' },
      }),
    );
    expect(config.mediaMode).toBe('offline');
    expect(config.storage.type).toBe('sqlite');

    expect(() => parseReportConfigJson('{ invalid json')).toThrow(ValidationError);
  });

  describe('resolveEnvironment', () => {
    it('normalizes allowed and custom environments when allowCustom is true', () => {
      const config = parseReportConfig({
        environments: {
          allowed: ['DEV', 'QA', 'SIT', 'UAT', 'PPE', 'STAGE', 'PROD'],
          allowCustom: true,
        },
      });

      expect(resolveEnvironment(' qa ', config)).toBe('QA');
      expect(resolveEnvironment('preprod', config)).toBe('PREPROD');
      expect(resolveEnvironment('dr-west', config)).toBe('DR-WEST');
    });

    it('rejects custom environments when allowCustom is false', () => {
      const strictConfig = parseReportConfig({
        environments: {
          allowed: ['QA', 'PROD'],
          allowCustom: false,
        },
      });

      expect(resolveEnvironment('qa', strictConfig)).toBe('QA');
      expect(() => resolveEnvironment('SANDBOX', strictConfig)).toThrow(ValidationError);
    });

    it('rejects empty or path-traversal environment identifiers', () => {
      const config = parseReportConfig({});

      expect(() => resolveEnvironment('   ', config)).toThrow(ValidationError);
      expect(() => resolveEnvironment('../prod', config)).toThrow(ValidationError);
      expect(() => resolveEnvironment('QA PROD', config)).toThrow(ValidationError);
    });
  });
});
