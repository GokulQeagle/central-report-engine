import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PAYLOAD_SCRIPT_ELEMENT_ID,
  ValidationError,
  closeHistoryStore,
  createHistoryStore,
  deserializeDashboardPayloadFromGzipBase64,
  parseReportConfig,
  type CanonicalRun,
} from '@org/central-report-core';
import type { CliIo } from '../src/cli-utils.js';
import { runBuildCommand } from '../src/commands/build.js';
import { runIngestCommand } from '../src/commands/ingest.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeCapturedIo(cwd: string): {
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

function extractEmbeddedBase64(html: string): string {
  const regex = new RegExp(
    `<script id="${PAYLOAD_SCRIPT_ELEMENT_ID}" type="application/x-central-report-gzip">([\\s\\S]*?)</script>`,
  );
  const match = regex.exec(html);
  expect(match).not.toBeNull();
  return match![1]!.trim();
}

function makeRun(
  runId: string,
  project: string,
  team: string,
  timestamp: string,
): CanonicalRun {
  return {
    runId,
    project,
    team,
    environment: 'QA',
    timestamp,
    adapter: 'playwright',
    summary: {
      total: 1,
      passed: 1,
      failed: 0,
      skipped: 0,
      flaky: 0,
      passRate: 100,
      durationMs: 300,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: 0,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
    },
    tests: [
      {
        testId: `${project}-${team}-t1`,
        title: 'renders status page',
        suite: 'Smoke',
        filePath: 'tests/smoke.spec.ts',
        status: 'PASSED',
        durationMs: 300,
        retryCount: 0,
      },
    ],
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

describe('build CLI command', () => {
  it('compiles a self-contained single-file HTML report from ingested SQLite runs', async () => {
    const dir = makeTempDir('cre-build-sqlite-');
    const starterRules = readFileSync(
      join(process.cwd(), 'rules/classification.rules.json'),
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

    const makeInput = (startTime: string, failCheckout: boolean) => ({
      stats: { startTime },
      suites: [
        {
          title: 'e2e/checkout.spec.ts',
          file: 'e2e/checkout.spec.ts',
          suites: [],
          specs: [
            {
              title: 'completes payment',
              file: 'e2e/checkout.spec.ts',
              tests: [
                {
                  projectName: 'chromium',
                  results: [
                    failCheckout
                      ? {
                          retry: 0,
                          status: 'failed',
                          duration: 800,
                          error: { message: 'HTTP 500 Internal Server Error' },
                        }
                      : { retry: 0, status: 'passed', duration: 350 },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    const { io, logs } = makeCapturedIo(dir);
    writeFileSync(
      join(dir, 'run1.json'),
      JSON.stringify(makeInput('2026-12-08T09:00:00.000Z', true)),
      'utf8',
    );
    await runIngestCommand(
      { project: 'shop', team: 'checkout', env: 'qa', input: 'run1.json' },
      io,
    );

    writeFileSync(
      join(dir, 'run2.json'),
      JSON.stringify(makeInput('2026-12-08T10:00:00.000Z', false)),
      'utf8',
    );
    await runIngestCommand(
      { project: 'shop', team: 'checkout', env: 'qa', input: 'run2.json' },
      io,
    );

    const buildRes = await runBuildCommand(
      { output: 'dist/central-report.html' },
      io,
    );
    expect(existsSync(buildRes.outputPath)).toBe(true);
    expect(buildRes.payload.streams).toHaveLength(1);
    expect(buildRes.payload.streams[0]?.diffCounts.FIXED).toBe(1);
    expect(buildRes.payload.streams[0]?.historyRuns).toHaveLength(1);
    expect(buildRes.exceedsBudget).toBe(false);
    expect(logs[logs.length - 1]).toContain('Built standalone dashboard');

    const html = readFileSync(buildRes.outputPath, 'utf8');
    const decoded = deserializeDashboardPayloadFromGzipBase64(
      extractEmbeddedBase64(html),
    );
    expect(decoded).toEqual(buildRes.payload);
  });

  it(
    'fault-isolates corrupt JSON history files in git-json store and enforces budget threshold when failOnBudget=true',
    async () => {
      const dir = makeTempDir('cre-build-git-fault-');
      execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'ci@example.com'], {
        cwd: dir,
        stdio: 'pipe',
      });
      execFileSync('git', ['config', 'user.name', 'CI Bot'], {
        cwd: dir,
        stdio: 'pipe',
      });

      writeFileSync(
        join(dir, 'report.config.json'),
        JSON.stringify({
          storage: {
            type: 'git-json',
            gitJson: { branch: 'report-history', repoPath: '.' },
          },
          media: { maxHtmlBytes: 5_242_880 },
        }),
        'utf8',
      );

      const cfg = parseReportConfig({
        storage: {
          type: 'git-json',
          gitJson: { branch: 'report-history', repoPath: dir },
        },
      });
      const store = createHistoryStore(cfg, { syncWithRemote: false });
      try {
        await store.saveRun(
          makeRun('run-healthy-1', 'payments', 'core', '2026-12-08T10:00:00.000Z'),
        );
      } finally {
        closeHistoryStore(store);
      }

      // Inject a truncated/corrupt JSON file directly on report-history branch
      execFileSync('git', ['checkout', 'report-history'], {
        cwd: dir,
        stdio: 'pipe',
      });
      mkdirSync(join(dir, 'history/legacy/broken'), { recursive: true });
      writeFileSync(
        join(dir, 'history/legacy/broken/corrupt-run.json'),
        '{truncated-json',
        'utf8',
      );
      execFileSync('git', ['add', 'history/legacy/broken/corrupt-run.json'], {
        cwd: dir,
        stdio: 'pipe',
      });
      execFileSync('git', ['commit', '-m', 'corrupt test run'], {
        cwd: dir,
        stdio: 'pipe',
      });

      const { io } = makeCapturedIo(dir);
      const result = await runBuildCommand(
        { output: 'out/fault-isolated.html', sync: false },
        io,
      );

      expect(result.payload.streams).toHaveLength(1);
      expect(result.payload.streams[0]?.project).toBe('payments');
      expect(result.warningCount).toBeGreaterThanOrEqual(1);

      const tightBudgetDir = makeTempDir('cre-build-budget-');
      writeFileSync(
        join(tightBudgetDir, 'report.config.json'),
        JSON.stringify({
          storage: {
            type: 'sqlite',
            sqlite: { dbPath: 'tiny.db', walMode: false },
          },
          media: { maxHtmlBytes: 102400 },
        }),
        'utf8',
      );
      const tightIo = makeCapturedIo(tightBudgetDir);
      await expect(
        runBuildCommand({ failOnBudget: true }, tightIo.io),
      ).rejects.toThrow(ValidationError);
    },
    30_000,
  );
});
