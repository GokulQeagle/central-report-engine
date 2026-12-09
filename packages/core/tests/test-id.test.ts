import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  computeTestIdentity,
  generateTestId,
  normalizeFilePath,
  normalizeSuitePath,
  normalizeTestTitle,
} from '../src/schema/test-id.js';

describe('test-id', () => {
  it('produces identical SHA-256 testId across Windows, macOS, and Linux path styles', () => {
    const posixId = generateTestId(
      'tests/checkout/cart.spec.ts',
      'Checkout > Coupons',
      'applies promo code',
    );
    const windowsId = generateTestId(
      '.\\tests\\auth\\..\\checkout\\\\cart.spec.ts',
      ['Checkout', '  Coupons  '],
      '  applies   promo code ',
    );
    const redundantPosixId = generateTestId(
      './tests//checkout/./cart.spec.ts',
      'Checkout > Coupons',
      'applies promo code',
    );

    const expectedSha = createHash('sha256')
      .update('tests/checkout/cart.spec.ts::Checkout > Coupons::applies promo code', 'utf8')
      .digest('hex');

    expect(posixId).toBe(expectedSha);
    expect(posixId).toMatch(/^[a-f0-9]{64}$/);
    expect(windowsId).toBe(posixId);
    expect(redundantPosixId).toBe(posixId);
  });

  it('normalizes Windows drive prefixes consistently', () => {
    expect(normalizeFilePath('C:\\Repo\\tests\\login.spec.ts')).toBe(
      'c:/Repo/tests/login.spec.ts',
    );
    expect(normalizeFilePath('c:/Repo/tests/login.spec.ts')).toBe(
      'c:/Repo/tests/login.spec.ts',
    );
  });

  it('supports root-level tests with empty suite names deterministically', () => {
    const fromEmptyString = computeTestIdentity({
      filePath: 'smoke.spec.ts',
      suite: '',
      title: 'loads home page',
    });
    const fromEmptyArray = computeTestIdentity({
      filePath: './smoke.spec.ts',
      suite: ['   ', ''],
      title: 'loads home page',
    });

    expect(fromEmptyString.suite).toBe('');
    expect(fromEmptyString.canonicalKey).toBe('smoke.spec.ts::::loads home page');
    expect(fromEmptyArray.testId).toBe(fromEmptyString.testId);
  });

  it('produces distinct testIds when file, suite, or title differs', () => {
    const base = generateTestId('a.spec.ts', 'Suite A', 'runs test');
    const diffFile = generateTestId('b.spec.ts', 'Suite A', 'runs test');
    const diffSuite = generateTestId('a.spec.ts', 'Suite B', 'runs test');
    const diffTitle = generateTestId('a.spec.ts', 'Suite A', 'runs other test');

    expect(new Set([base, diffFile, diffSuite, diffTitle]).size).toBe(4);
  });

  it('throws ValidationError when filePath or title is empty or resolves to dot', () => {
    expect(() => normalizeFilePath('')).toThrow(ValidationError);
    expect(() => normalizeFilePath('   ')).toThrow(ValidationError);
    expect(() => normalizeFilePath('.')).toThrow(ValidationError);
    expect(() => normalizeFilePath('./')).toThrow(ValidationError);
    expect(() => normalizeTestTitle('   ')).toThrow(ValidationError);
    expect(normalizeSuitePath('Auth  >  Login  > ')).toBe('Auth > Login');
  });
});
