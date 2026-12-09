import { describe, expect, it } from 'vitest';
import {
  CentralReportError,
  IngestionError,
  StorageConcurrencyError,
  ValidationError,
  err,
  getErrorMessage,
  isCentralReportError,
  ok,
} from '../src/errors.js';

describe('errors', () => {
  describe('CentralReportError', () => {
    it('preserves instanceof, error code, context, cause, and JSON serialization', () => {
      const rootCause = new Error('disk full');
      const error = new CentralReportError('STORAGE_ERROR', 'Failed to persist run', {
        cause: rootCause,
        context: { project: 'checkout', team: 'payments' },
      });

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(CentralReportError);
      expect(error.name).toBe('CentralReportError');
      expect(error.code).toBe('STORAGE_ERROR');
      expect(error.message).toBe('Failed to persist run');
      expect(error.cause).toBe(rootCause);
      expect(error.context).toEqual({ project: 'checkout', team: 'payments' });
      expect(isCentralReportError(error)).toBe(true);
      expect(error.toJSON()).toEqual({
        name: 'CentralReportError',
        code: 'STORAGE_ERROR',
        message: 'Failed to persist run',
        context: { project: 'checkout', team: 'payments' },
        cause: 'disk full',
      });
    });

    it('omits optional context and cause from serialized output when undefined', () => {
      const error = new CentralReportError('RULE_ERROR', 'Invalid regex');
      expect(error.toJSON()).toEqual({
        name: 'CentralReportError',
        code: 'RULE_ERROR',
        message: 'Invalid regex',
      });
      expect('context' in error.toJSON()).toBe(false);
      expect('cause' in error.toJSON()).toBe(false);
    });
  });

  describe('ValidationError', () => {
    it('formats nested and root issues via fromIssues', () => {
      const error = ValidationError.fromIssues('report.config.json', [
        { path: ['retention', 'maxRunsPerTeam'], message: 'Expected number, received string', code: 'invalid_type' },
        { path: [], message: 'Missing required section' },
      ]);

      expect(error).toBeInstanceOf(CentralReportError);
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.name).toBe('ValidationError');
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.message).toContain('Invalid report.config.json');
      expect(error.message).toContain('retention.maxRunsPerTeam: Expected number, received string');
      expect(error.message).toContain('<root>: Missing required section');
      expect(error.issues).toEqual([
        {
          path: 'retention.maxRunsPerTeam',
          message: 'Expected number, received string',
          code: 'invalid_type',
        },
        {
          path: '<root>',
          message: 'Missing required section',
        },
      ]);
      expect(error.toJSON().issues).toHaveLength(2);
    });

    it('handles empty issue lists gracefully', () => {
      const error = ValidationError.fromIssues('payload', []);
      expect(error.message).toBe('Invalid payload');
      expect(error.issues).toEqual([]);
    });
  });

  describe('IngestionError', () => {
    it('captures adapter and source metadata without leaking undefined keys', () => {
      const withMeta = new IngestionError('Corrupt Playwright JSON', {
        adapter: 'playwright',
        source: 'test-results/results-1.json',
      });
      expect(withMeta).toBeInstanceOf(CentralReportError);
      expect(withMeta).toBeInstanceOf(IngestionError);
      expect(withMeta.code).toBe('INGESTION_ERROR');
      expect(withMeta.toJSON()).toEqual({
        name: 'IngestionError',
        code: 'INGESTION_ERROR',
        message: 'Corrupt Playwright JSON',
        adapter: 'playwright',
        source: 'test-results/results-1.json',
      });

      const minimal = new IngestionError('Empty input list');
      expect('adapter' in minimal.toJSON()).toBe(false);
      expect('source' in minimal.toJSON()).toBe(false);
    });
  });

  describe('StorageConcurrencyError', () => {
    it('records retry attempt count and backend type', () => {
      const error = new StorageConcurrencyError('Push failed after 3 rebase retries', {
        attempts: 3,
        backend: 'git-json',
        context: { branch: 'report-history' },
      });

      expect(error).toBeInstanceOf(CentralReportError);
      expect(error).toBeInstanceOf(StorageConcurrencyError);
      expect(error.code).toBe('STORAGE_CONCURRENCY_ERROR');
      expect(error.attempts).toBe(3);
      expect(error.backend).toBe('git-json');
      expect(error.toJSON()).toEqual({
        name: 'StorageConcurrencyError',
        code: 'STORAGE_CONCURRENCY_ERROR',
        message: 'Push failed after 3 rebase retries',
        attempts: 3,
        backend: 'git-json',
        context: { branch: 'report-history' },
      });
    });
  });

  describe('getErrorMessage & Result helpers', () => {
    it('safely formats unknown caught values including circular objects', () => {
      expect(getErrorMessage(new Error('boom'))).toBe('boom');
      expect(getErrorMessage('string error')).toBe('string error');
      expect(getErrorMessage(42)).toBe('42');
      expect(getErrorMessage(null)).toBe('null');
      expect(getErrorMessage(undefined)).toBe('undefined');
      expect(getErrorMessage({ detail: 'bad payload' })).toBe('{"detail":"bad payload"}');

      const circular: Record<string, unknown> = {};
      circular['self'] = circular;
      expect(getErrorMessage(circular)).toBe('Unknown non-serializable error');
    });

    it('constructs ok and err Result variants cleanly', () => {
      const success = ok({ count: 5 });
      const failure = err(new ValidationError('Invalid config'));

      expect(success.ok).toBe(true);
      if (success.ok) {
        expect(success.value.count).toBe(5);
      }

      expect(failure.ok).toBe(false);
      if (!failure.ok) {
        expect(failure.error).toBeInstanceOf(ValidationError);
      }
      expect(isCentralReportError(new Error('plain'))).toBe(false);
    });
  });
});
