import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IngestionError,
  ValidationError,
  closeHistoryStore,
  createHistoryStore,
  parseReportConfig,
  type CanonicalRun,
} from '@org/central-report-core';
import type { CliIo } from '../src/cli-utils.js';
import { runCompactCommand } from '../src/commands/compact.js';
import { runValidateRulesCommand } from '../src/commands/validate-rules.js';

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

function makeSampleRun(runId: string, timestamp: string): CanonicalRun {
  return {
    runId,
    project: 'billing',
    team: 'invoices',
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
      durationMs: 250,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: 0,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
    },
    tests: [
      {
        testId: 't-1',
        title: 'generates invoice',
        suite: 'Billing',
        filePath: 'tests/invoice.spec.ts',
        status: 'PASSED',
        durationMs: 250,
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

describe('validate-rules & compact CLI commands', () => {
  it('validates starter and standalone rulebooks and rejects invalid rules', () => {
    const { io, logs } = makeCapturedIo(process.cwd());
    const result = runValidateRulesCommand({}, io);

    expect(result.ruleCount).toBe(10);
    expect(result.byCategory).toEqual({
      ENV_ISSUE: 3,
      SCRIPT_ISSUE: 4,
      APP_BUG: 3,
    });
    expect(logs[0]).toContain('Validated 10 classification rules');

    const dir = makeTempDir('cre-rules-');
    const standalone = makeCapturedIo(dir);
    writeFileSync(
      join(dir, 'custom.rules.json'),
      JSON.stringify([
        {
          id: 'APP-900',
          priority: 10,
          category: 'APP_BUG',
          match: { errorRegex: '503 Service Unavailable' },
          summary: 'Upstream overload',
          suggestedAction: 'Check service autoscaling',
        },
      ]),
      'utf8',
    );
    const customResult = runValidateRulesCommand(
      { rules: 'custom.rules.json' },
      standalone.io,
    );
    expect(customResult.ruleCount).toBe(1);

    writeFileSync(
      join(dir, 'bad.rules.json'),
      JSON.stringify([
        {
          id: 'BAD-1',
          priority: 10,
          category: 'SCRIPT_ISSUE',
          match: { errorRegex: '[unclosed(' },
          summary: 'Invalid regex',
          suggestedAction: 'Fix regex',
        },
      ]),
      'utf8',
    );
    expect(() =>
      runValidateRulesCommand({ rules: 'bad.rules.json' }, standalone.io),
    ).toThrow(ValidationError);

    expect(() =>
      runValidateRulesCommand({ rules: 'missing.rules.json' }, standalone.io),
    ).toThrow(IngestionError);
  });

  it('compacts sqlite history storage via VACUUM while retaining stored runs', async () => {
    const dir = makeTempDir('cre-compact-sqlite-');
    writeFileSync(
      join(dir, 'report.config.json'),
      JSON.stringify({
        storage: {
          type: 'sqlite',
          sqlite: { dbPath: 'data/history.db', walMode: true },
        },
      }),
      'utf8',
    );

    const cfg = parseReportConfig({
      storage: {
        type: 'sqlite',
        sqlite: { dbPath: join(dir, 'data/history.db'), walMode: true },
      },
    });
    const store = createHistoryStore(cfg);
    try {
      await store.saveRun(makeSampleRun('run-1', '2026-12-08T10:00:00.000Z'));
      await store.saveRun(makeSampleRun('run-2', '2026-12-08T11:00:00.000Z'));
    } finally {
      closeHistoryStore(store);
    }

    const { io, logs } = makeCapturedIo(dir);
    const compactResult = await runCompactCommand({}, io);
    expect(compactResult.compacted).toBe(true);
    expect(compactResult.storageType).toBe('sqlite');
    expect(logs[0]).toContain('Compacted sqlite history storage');

    const verifyStore = createHistoryStore(cfg);
    try {
      const runs = await verifyStore.getTeamRuns('billing', 'invoices', 10);
      expect(runs).toHaveLength(2);
    } finally {
      closeHistoryStore(verifyStore);
    }
  });

  it(
    'squashes git-json report-history branch commits into one single commit during compact',
    async () => {
      const dir = makeTempDir('cre-compact-git-');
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
          gitJson: {
            branch: 'report-history',
            historyDir: 'history',
            repoPath: '.',
          },
        },
      }),
      'utf8',
    );

    const cfg = parseReportConfig({
      storage: {
        type: 'git-json',
        gitJson: { repoPath: dir, branch: 'report-history' },
      },
    });
    const store = createHistoryStore(cfg, { syncWithRemote: false });
    await store.saveRun(makeSampleRun('run-a', '2026-12-08T10:00:00.000Z'));
    await store.saveRun(makeSampleRun('run-b', '2026-12-08T11:00:00.000Z'));

    const beforeCount = execFileSync(
      'git',
      ['rev-list', '--count', 'report-history'],
      { cwd: dir, encoding: 'utf8' },
    ).trim();
    expect(Number(beforeCount)).toBeGreaterThanOrEqual(2);

    const { io } = makeCapturedIo(dir);
    const result = await runCompactCommand({ sync: false }, io);
    expect(result.compacted).toBe(true);
    expect(result.storageType).toBe('git-json');

    const afterCount = execFileSync(
      'git',
      ['rev-list', '--count', 'report-history'],
      { cwd: dir, encoding: 'utf8' },
    ).trim();
    expect(afterCount).toBe('1');

    const runsAfterCompact = await store.getTeamRuns('billing', 'invoices', 10);
    expect(runsAfterCompact).toHaveLength(2);
    },
    30_000,
  );
});
