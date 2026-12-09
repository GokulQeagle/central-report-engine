import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ValidationError,
  closeHistoryStore,
  createHistoryStore,
  parseReportConfig,
} from '@org/central-report-core';
import type { CliIo } from '../src/cli-utils.js';
import { runIngestCommand } from '../src/commands/ingest.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeIo(cwd: string): {
  readonly io: CliIo;
  readonly logs: string[];
  readonly warnings: string[];
} {
  const logs: string[] = [];
  const warnings: string[] = [];
  return {
    logs,
    warnings,
    io: {
      cwd,
      log: (msg) => logs.push(msg),
      warn: (msg) => warnings.push(msg),
      error: (msg) => warnings.push(msg),
    },
  };
}

async function createSamplePngFile(targetPath: string): Promise<void> {
  mkdirSync(join(targetPath, '..'), { recursive: true });
  const pngBuffer = await sharp({
    create: {
      width: 64,
      height: 48,
      channels: 3,
      background: { r: 220, g: 38, b: 38 },
    },
  })
    .png()
    .toBuffer();
  writeFileSync(targetPath, pngBuffer);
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

describe('ingest CLI command', () => {
  it('merges Playwright shards, redacts secrets, classifies failures, converts media, stores, and prunes SQLite retention window', async () => {
    const dir = makeTempDir('cre-ingest-sqlite-');
    const resultsDir = join(dir, 'test-results');
    const screenshotPath = join(resultsDir, 'fail.png');
    await createSamplePngFile(screenshotPath);

    const starterRules = readFileSync(
      join(process.cwd(), 'rules/classification.rules.json'),
      'utf8',
    );
    mkdirSync(join(dir, 'rules'), { recursive: true });
    writeFileSync(join(dir, 'rules/classification.rules.json'), starterRules, 'utf8');

    writeFileSync(
      join(dir, 'report.config.json'),
      JSON.stringify({
        environments: { allowed: ['QA', 'UAT'], allowCustom: true },
        retention: { maxRunsPerTeam: 2 },
        storage: {
          type: 'sqlite',
          sqlite: { dbPath: 'data/history.db', walMode: false },
        },
        mediaMode: 'hybrid',
        rulesPath: 'rules/classification.rules.json',
        security: {
          customRedactPatterns: [
            { pattern: 'CORP_SECRET_[A-Z0-9]+', label: 'Corp Secret' },
          ],
        },
      }),
      'utf8',
    );

    const makeShard = (title: string, timestamp: string, withFailure: boolean) => ({
      stats: { startTime: timestamp },
      suites: [
        {
          title: 'e2e/auth.spec.ts',
          file: 'e2e/auth.spec.ts',
          suites: [],
          specs: [
            {
              title,
              file: 'e2e/auth.spec.ts',
              tests: [
                {
                  projectName: 'chromium',
                  results: [
                    withFailure
                      ? {
                          retry: 0,
                          status: 'failed',
                          duration: 950,
                          error: {
                            message:
                              'HTTP 500 Internal Server Error Authorization: Bearer super-secret-jwt-123456 token=CORP_SECRET_999',
                            stack: 'Error: HTTP 500\n  at auth.spec.ts:14',
                          },
                          attachments: [
                            {
                              name: 'screenshot',
                              contentType: 'image/png',
                              path: 'test-results/fail.png',
                            },
                            {
                              name: 'trace',
                              contentType: 'application/zip',
                              path: 'test-results/trace.zip',
                            },
                          ],
                        }
                      : {
                          retry: 0,
                          status: 'passed',
                          duration: 300,
                        },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const { io, logs } = makeIo(dir);

    for (const [idx, ts] of [
      '2026-12-08T09:00:00.000Z',
      '2026-12-08T10:00:00.000Z',
      '2026-12-08T11:00:00.000Z',
    ].entries()) {
      writeFileSync(
        join(resultsDir, `results-1.json`),
        JSON.stringify(makeShard('logs in user', ts, idx === 2)),
        'utf8',
      );
      writeFileSync(
        join(resultsDir, `results-2.json`),
        JSON.stringify(makeShard('loads dashboard', ts, false)),
        'utf8',
      );

      const res = await runIngestCommand(
        {
          project: 'identity',
          team: 'auth',
          env: 'preprod',
          input: 'test-results/results-*.json',
          branch: 'main',
          commitSha: 'deadbeef1234',
          buildUrl: 'https://ci.example.com/builds/55',
          artifactBaseUrl: 'https://artifacts.example.com/run-55',
        },
        io,
      );
      expect(res.inputFiles).toHaveLength(2);
      expect(res.run.environment).toBe('PREPROD');
      expect(res.run.tests).toHaveLength(2);
    }

    expect(logs[logs.length - 1]).toContain('pruned=1');

    const cfg = parseReportConfig(
      JSON.parse(readFileSync(join(dir, 'report.config.json'), 'utf8')),
    );
    const verifyStore = createHistoryStore(cfg, {
      dbPathOverride: join(dir, 'data/history.db'),
    });
    try {
      const storedRuns = await verifyStore.getTeamRuns('identity', 'auth', 10);
      expect(storedRuns).toHaveLength(2);

      const latest = storedRuns[0]!;
      const failed = latest.tests.find((t) => t.status === 'FAILED')!;
      expect(failed.failure?.category).toBe('APP_BUG');
      expect(failed.failure?.rawError).not.toContain('super-secret-jwt-123456');
      expect(failed.failure?.rawError).not.toContain('CORP_SECRET_999');
      expect(failed.failure?.rawError).toContain('[REDACTED]');
      expect(failed.failure?.screenshot).toMatch(/^data:image\/webp;base64,/);
      expect(failed.failure?.traceUrl).toBe(
        'https://artifacts.example.com/run-55/test-results/trace.zip',
      );
    } finally {
      closeHistoryStore(verifyStore);
    }
  });

  it(
    'rejects disallowed custom environments and writes cleanly into git-json backend',
    async () => {
      const dir = makeTempDir('cre-ingest-git-');
      execFileSync('git', ['init'], { cwd: dir });
      execFileSync('git', ['config', 'user.email', 'ci@example.com'], {
        cwd: dir,
      });
      execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: dir });

    const starterRules = readFileSync(
      join(process.cwd(), 'rules/classification.rules.json'),
      'utf8',
    );
    mkdirSync(join(dir, 'rules'), { recursive: true });
    writeFileSync(join(dir, 'rules/classification.rules.json'), starterRules, 'utf8');

    writeFileSync(
      join(dir, 'report.config.json'),
      JSON.stringify({
        environments: { allowed: ['QA', 'PROD'], allowCustom: false },
        storage: {
          type: 'git-json',
          gitJson: { branch: 'report-history', repoPath: '.' },
        },
        rulesPath: 'rules/classification.rules.json',
      }),
      'utf8',
    );

    writeFileSync(
      join(dir, 'results.json'),
      JSON.stringify({
        stats: { startTime: '2026-12-08T12:00:00.000Z' },
        suites: [
          {
            title: 'e2e/smoke.spec.ts',
            file: 'e2e/smoke.spec.ts',
            suites: [],
            specs: [
              {
                title: 'passes smoke check',
                file: 'e2e/smoke.spec.ts',
                tests: [
                  {
                    projectName: 'chromium',
                    results: [{ retry: 0, status: 'passed', duration: 120 }],
                  },
                ],
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const { io } = makeIo(dir);

    await expect(
      runIngestCommand(
        {
          project: 'core',
          team: 'web',
          env: 'SANDBOX',
          input: 'results.json',
          sync: false,
        },
        io,
      ),
    ).rejects.toThrow(ValidationError);

    const okResult = await runIngestCommand(
      {
        project: 'core',
        team: 'web',
        env: 'qa',
        input: 'results.json',
        sync: false,
      },
      io,
    );
    expect(okResult.run.environment).toBe('QA');

    const treeOutput = execFileSync(
      'git',
      ['ls-tree', '-r', '--name-only', 'report-history'],
      { cwd: dir, encoding: 'utf8' },
    );
    expect(treeOutput).toContain(`history/core/web/${okResult.run.runId}.json`);
    },
    30_000,
  );
});
