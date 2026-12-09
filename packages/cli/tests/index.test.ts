import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CliIo } from '../src/cli-utils.js';
import { runCli } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeCapturedIo(cwd: string): {
  readonly io: CliIo;
  readonly logs: string[];
  readonly errors: string[];
} {
  const logs: string[] = [];
  const errors: string[] = [];
  return {
    logs,
    errors,
    io: {
      cwd,
      log: (msg) => logs.push(msg),
      warn: (msg) => logs.push(msg),
      error: (msg) => errors.push(msg),
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  }
});

describe('central-report CLI entrypoint & dual execution', () => {
  it('routes ingest, build, validate-rules, and compact subcommands through Commander cleanly', async () => {
    const dir = makeTempDir('cre-cli-main-');
    const starterRules = readFileSync(
      resolve(process.cwd(), 'rules/classification.rules.json'),
      'utf8',
    );
    mkdirSync(join(dir, 'rules'), { recursive: true });
    writeFileSync(join(dir, 'rules/classification.rules.json'), starterRules, 'utf8');

    writeFileSync(
      join(dir, 'report.config.json'),
      JSON.stringify({
        storage: {
          type: 'sqlite',
          sqlite: { dbPath: 'data/history.db', walMode: false },
        },
        rulesPath: 'rules/classification.rules.json',
      }),
      'utf8',
    );

    writeFileSync(
      join(dir, 'results-1.json'),
      JSON.stringify({
        stats: { startTime: '2026-12-08T10:00:00.000Z' },
        suites: [
          {
            title: 'e2e/cart.spec.ts',
            file: 'e2e/cart.spec.ts',
            suites: [],
            specs: [
              {
                title: 'adds item to cart',
                file: 'e2e/cart.spec.ts',
                tests: [
                  {
                    projectName: 'chromium',
                    results: [{ retry: 0, status: 'passed', duration: 220 }],
                  },
                ],
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const { io, logs } = makeCapturedIo(dir);

    await runCli(
      ['node', 'central-report', 'validate-rules', '--rules', 'rules/classification.rules.json'],
      io,
      { exitOverride: true },
    );
    expect(logs.some((line) => line.includes('Validated 10 classification rules'))).toBe(true);

    await runCli(
      [
        'node',
        'central-report',
        'ingest',
        '--project',
        'shop',
        '--team',
        'cart',
        '--env',
        'sit',
        '--adapter',
        'playwright',
        '--input',
        'results-*.json',
      ],
      io,
      { exitOverride: true },
    );
    expect(logs.some((line) => line.includes('shop/cart [SIT]'))).toBe(true);

    await runCli(
      ['node', 'central-report', 'compact'],
      io,
      { exitOverride: true },
    );
    expect(logs.some((line) => line.includes('Compacted sqlite history storage'))).toBe(true);

    const outHtml = join(dir, 'out/central-report.html');
    await runCli(
      [
        'node',
        'central-report',
        'build',
        '--output',
        outHtml,
        '--template',
        resolve(process.cwd(), 'packages/dashboard/dist/index.html'),
      ],
      io,
      { exitOverride: true },
    );
    expect(existsSync(outHtml)).toBe(true);
    expect(logs.some((line) => line.includes('Built standalone dashboard'))).toBe(true);
  });

  it('supports compiled dist/index.js with #!/usr/bin/env node shebang AND direct tsx CLI execution', () => {
    const distEntry = resolve(process.cwd(), 'packages/cli/dist/index.js');
    expect(existsSync(distEntry)).toBe(true);

    const distHead = readFileSync(distEntry, 'utf8').split(/\r?\n/, 2)[0];
    expect(distHead).toBe('#!/usr/bin/env node');

    const helpOut = execFileSync('node', [distEntry, '--help'], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    expect(helpOut).toContain('ingest');
    expect(helpOut).toContain('build');
    expect(helpOut).toContain('validate-rules');
    expect(helpOut).toContain('compact');

    const distValidateOut = execFileSync(
      'node',
      [distEntry, 'validate-rules', '--rules', 'rules/classification.rules.json'],
      { cwd: process.cwd(), encoding: 'utf8' },
    );
    expect(distValidateOut).toContain('Validated 10 classification rules');

    const tsxBin = resolve(
      process.cwd(),
      process.platform === 'win32'
        ? 'node_modules/.bin/tsx.cmd'
        : 'node_modules/.bin/tsx',
    );
    const tsxOut = execFileSync(
      tsxBin,
      [
        '--conditions=development',
        'packages/cli/src/index.ts',
        'validate-rules',
        '--rules',
        'rules/classification.rules.json',
      ],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        shell: process.platform === 'win32',
      },
    );
    expect(tsxOut).toContain('Validated 10 classification rules');

    let badStatus: number | null = null;
    try {
      execFileSync(
        'node',
        [distEntry, 'validate-rules', '--rules', 'missing-rules.json'],
        { cwd: process.cwd(), stdio: 'pipe' },
      );
    } catch (error) {
      badStatus =
        typeof error === 'object' && error !== null && 'status' in error
          ? Number((error as { status: unknown }).status)
          : null;
    }
    expect(badStatus).toBe(1);
  }, 20_000);
});
