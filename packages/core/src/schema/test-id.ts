import { createHash } from 'node:crypto';
import posixPath from 'node:path/posix';
import { ValidationError } from '../errors.js';

export interface TestIdComponents {
  readonly filePath: string;
  readonly suite: string | readonly string[];
  readonly title: string;
}

export interface NormalizedTestIdentity {
  readonly testId: string;
  readonly filePath: string;
  readonly suite: string;
  readonly title: string;
  readonly canonicalKey: string;
}

/**
 * Normalize a test file path consistently across Windows, macOS, and Linux.
 */
export function normalizeFilePath(rawFilePath: string): string {
  const trimmed = rawFilePath.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('Test filePath must not be empty', {
      issues: [{ path: 'filePath', message: 'Expected non-empty file path' }],
    });
  }

  const slashNormalized = trimmed.replace(/\\/g, '/').replace(/\/+/g, '/');
  const posixNormalized = posixPath.normalize(slashNormalized);
  const withoutTrailingSlash =
    posixNormalized.length > 1
      ? posixNormalized.replace(/\/+$/, '')
      : posixNormalized;
  const cleaned = withoutTrailingSlash.replace(/^(\.\/)+/, '');

  const normalizedDrive = cleaned.replace(
    /^([A-Za-z]):\//,
    (_match, drive: string) => `${drive.toLowerCase()}:/`,
  );

  if (normalizedDrive.length === 0 || normalizedDrive === '.') {
    throw new ValidationError('Test filePath must resolve to a valid file', {
      issues: [{ path: 'filePath', message: `Invalid file path "${rawFilePath}"` }],
    });
  }

  return normalizedDrive;
}

/**
 * Normalize suite hierarchy segments into a deterministic canonical suite string.
 */
export function normalizeSuitePath(suite: string | readonly string[]): string {
  const segments = typeof suite === 'string' ? suite.split('>') : suite;
  return segments
    .map((segment) => segment.trim().replace(/\s+/g, ' '))
    .filter((segment) => segment.length > 0)
    .join(' > ');
}

/**
 * Normalize a test title while preserving meaningful casing and symbols.
 */
export function normalizeTestTitle(rawTitle: string): string {
  const normalized = rawTitle.trim().replace(/\s+/g, ' ');
  if (normalized.length === 0) {
    throw new ValidationError('Test title must not be empty', {
      issues: [{ path: 'title', message: 'Expected non-empty test title' }],
    });
  }
  return normalized;
}

/**
 * Compute deterministic test identity and SHA-256 testId from file, suite, and title.
 */
export function computeTestIdentity(
  components: TestIdComponents,
): NormalizedTestIdentity {
  const filePath = normalizeFilePath(components.filePath);
  const suite = normalizeSuitePath(components.suite);
  const title = normalizeTestTitle(components.title);
  const canonicalKey = `${filePath}::${suite}::${title}`;
  const testId = createHash('sha256').update(canonicalKey, 'utf8').digest('hex');

  return {
    testId,
    filePath,
    suite,
    title,
    canonicalKey,
  };
}

/**
 * Generate a deterministic 64-character lowercase SHA-256 testId.
 */
export function generateTestId(
  filePath: string,
  suite: string | readonly string[],
  title: string,
): string {
  return computeTestIdentity({ filePath, suite, title }).testId;
}
