import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { StorageConcurrencyError, ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
} from '../src/schema/canonical.schema.js';
import {
  GitJsonHistoryStore,
  type GitRunner,
} from '../src/storage/git-json.store.js';
import type { StorageLogger } from '../src/storage/store.utils.js';

const execFileAsync = promisify(execFile);

const tempRoots: string[] = [];

async function runGitCmd(args: readonly string[], cwd: string): Promise<string> {
  const res = await execFileAsync('git', [...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  });
  return res.stdout.trim();
}

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  tempRoots.push(dir);
  return dir;
}

function buildRun(
  project: string,
  team: string,
  timestamp: string,
  suffix: string,
): CanonicalRun {
  const safeTs = timestamp.replace(/[:.]/g, '-');
  return {
    runId: `${safeTs}-11111111-2222-4333-8444-00000000000${suffix}`,
    project,
    team,
    environment: 'QA',
    timestamp,
    adapter: 'playwright',
    summary: computeRunSummary([]),
    tests: [],
  };
}

afterEach(async () => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('GitJsonHistoryStore', () => {
  it('writes isolated runs and recovers from concurrent CI push conflicts via rebase + retry', async () => {
    const root = await createTempDir('cre-git-concurrent-');
    const remoteLedgerDir = path.join(root, 'remote-history');
    const runnerA = path.join(root, 'runner-a');
    const runnerB = path.join(root, 'runner-b');

    await mkdir(remoteLedgerDir, { recursive: true });
    await mkdir(runnerA, { recursive: true });
    await mkdir(runnerB, { recursive: true });
    await runGitCmd(['init'], runnerA);
    await runGitCmd(['init'], runnerB);

    let remoteVersion = 0;
    const commandsLog: string[] = [];

    const createConcurrentRunner = (
      localVersionRef: { value: number },
    ): GitRunner => {
      return async (args, cwd) => {
        const sub = args[0] ?? '';
        if (sub === 'remote' && args[1] === 'get-url') {
          return { stdout: 'origin\n', stderr: '' };
        }
        if (sub === 'fetch') {
          throw new Error('remote branch not initialized yet');
        }
        if (sub === 'push') {
          commandsLog.push(`push:${path.basename(cwd)}`);
          if (localVersionRef.value < remoteVersion) {
            throw new Error('! [rejected] non-fast-forward (fetch first)');
          }
          await cp(path.join(cwd, 'history'), remoteLedgerDir, {
            recursive: true,
            force: true,
          });
          remoteVersion += 1;
          localVersionRef.value = remoteVersion;
          return { stdout: '', stderr: '' };
        }
        if (sub === 'pull' && args[1] === '--rebase') {
          commandsLog.push(`pull-rebase:${path.basename(cwd)}`);
          await cp(remoteLedgerDir, path.join(cwd, 'history'), {
            recursive: true,
            force: true,
          });
          localVersionRef.value = remoteVersion;
          return { stdout: '', stderr: '' };
        }

        const res = await execFileAsync('git', [...args], {
          cwd,
          encoding: 'utf8',
          windowsHide: true,
        });
        return { stdout: res.stdout, stderr: res.stderr };
      };
    };

    const versionA = { value: 0 };
    const versionB = { value: 0 };

    const storeA = new GitJsonHistoryStore({
      repoPath: runnerA,
      syncWithRemote: true,
      baseBackoffMs: 5,
      maxRetries: 3,
      gitRunner: createConcurrentRunner(versionA),
    });
    const storeB = new GitJsonHistoryStore({
      repoPath: runnerB,
      syncWithRemote: true,
      baseBackoffMs: 5,
      maxRetries: 3,
      gitRunner: createConcurrentRunner(versionB),
    });

    const runA = buildRun('commerce', 'team-a', '2026-12-08T10:00:00.000Z', '1');
    const runB = buildRun('commerce', 'team-b', '2026-12-08T10:05:00.000Z', '2');

    // Runner A pushes first (remoteVersion -> 1); Runner B is stale (0 < 1) so push fails -> pull --rebase -> push succeeds
    await storeA.saveRun(runA);
    await storeB.saveRun(runB);

    expect(commandsLog).toEqual([
      'push:runner-a',
      'push:runner-b',
      'pull-rebase:runner-b',
      'push:runner-b',
    ]);

    const allInB = await storeB.getAllRuns(30);
    expect(allInB.map((r) => r.team)).toEqual(['team-a', 'team-b']);
    expect(allInB.map((r) => r.runId)).toEqual([runA.runId, runB.runId]);
  });

  it('fault-isolates corrupt or truncated run JSON files with structured warnings', async () => {
    const repo = await createTempDir('cre-git-corrupt-');
    await runGitCmd(['init'], repo);

    const warnings: Array<{ message: string; meta?: Readonly<Record<string, unknown>> }> = [];
    const logger: StorageLogger = {
      warn(message, meta) {
        warnings.push(meta !== undefined ? { message, meta } : { message });
      },
    };

    const store = new GitJsonHistoryStore({
      repoPath: repo,
      syncWithRemote: false,
      logger,
    });

    const healthyRun = buildRun(
      'portal',
      'auth',
      '2026-12-08T11:00:00.000Z',
      '3',
    );
    await store.saveRun(healthyRun);

    // Corrupt a second team's file and truncate a file in auth team
    const badTeamDir = path.join(repo, 'history', 'portal', 'broken');
    await mkdir(badTeamDir, { recursive: true });
    await writeFile(path.join(badTeamDir, 'corrupt.json'), '{ truncated', 'utf8');
    await writeFile(
      path.join(repo, 'history', 'portal', 'auth', 'bad-schema.json'),
      JSON.stringify({ runId: 'bad', project: 'portal' }),
      'utf8',
    );

    const authRuns = await store.getTeamRuns('portal', 'auth', 10);
    expect(authRuns).toHaveLength(1);
    expect(authRuns[0]!.runId).toBe(healthyRun.runId);

    const allRuns = await store.getAllRuns(10);
    expect(allRuns).toHaveLength(1);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('prunes oldest runs beyond retention window and squashes history via compact()', async () => {
    const repo = await createTempDir('cre-git-prune-compact-');
    await runGitCmd(['init'], repo);

    const store = new GitJsonHistoryStore({
      repoPath: repo,
      syncWithRemote: false,
    });

    const r1 = buildRun('app', 'core', '2026-12-08T01:00:00.000Z', '1');
    const r2 = buildRun('app', 'core', '2026-12-08T02:00:00.000Z', '2');
    const r3 = buildRun('app', 'core', '2026-12-08T03:00:00.000Z', '3');

    await store.saveRun(r1);
    await store.saveRun(r2);
    await store.saveRun(r3);

    const pruned = await store.pruneTeamRuns('app', 'core', 1);
    expect(pruned).toBe(2);

    const remaining = await store.getTeamRuns('app', 'core', 10);
    expect(remaining.map((r) => r.runId)).toEqual([r3.runId]);

    const commitCountBefore = Number(
      await runGitCmd(['rev-list', '--count', 'HEAD'], repo),
    );
    expect(commitCountBefore).toBe(4); // 3 saves + 1 prune

    await store.compact();

    const commitCountAfter = Number(
      await runGitCmd(['rev-list', '--count', 'HEAD'], repo),
    );
    expect(commitCountAfter).toBe(1);

    const afterCompact = await store.getTeamRuns('app', 'core', 10);
    expect(afterCompact.map((r) => r.runId)).toEqual([r3.runId]);
  }, 30000);

  it('throws StorageConcurrencyError when push retries are exhausted and rejects unsafe inputs', async () => {
    const repo = await createTempDir('cre-git-fail-');
    await runGitCmd(['init'], repo);

    const warnings: string[] = [];
    const store = new GitJsonHistoryStore({
      repoPath: repo,
      syncWithRemote: true,
      maxRetries: 2,
      baseBackoffMs: 1,
      logger: { warn: (msg) => warnings.push(msg) },
      gitRunner: async (args, cwd) => {
        if (args[0] === 'push') {
          throw new Error('non-fast-forward rejected');
        }
        if (args[0] === 'pull') {
          throw new Error('simulated remote lock failure');
        }
        const res = await execFileAsync('git', [...args], {
          cwd,
          encoding: 'utf8',
          windowsHide: true,
        });
        return { stdout: res.stdout, stderr: res.stderr };
      },
    });

    const run = buildRun('app', 'team', '2026-12-08T05:00:00.000Z', '9');
    await expect(store.saveRun(run)).rejects.toThrow(StorageConcurrencyError);
    expect(warnings).toHaveLength(2);

    await expect(
      store.getTeamRuns('../escape', 'team', 10),
    ).rejects.toThrow(ValidationError);
  });
});
