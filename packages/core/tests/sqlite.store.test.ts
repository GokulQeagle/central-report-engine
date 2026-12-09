import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../src/errors.js';
import {
  computeRunSummary,
  type CanonicalRun,
} from '../src/schema/canonical.schema.js';
import { SqliteHistoryStore } from '../src/storage/sqlite.store.js';
import type { StorageLogger } from '../src/storage/store.utils.js';

const openStores: SqliteHistoryStore[] = [];
const tempDirs: string[] = [];

async function createTempDbPath(name = 'history.db'): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'cre-sqlite-'));
  tempDirs.push(dir);
  return path.join(dir, name);
}

function makeRun(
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
  while (openStores.length > 0) {
    openStores.pop()?.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('SqliteHistoryStore', () => {
  it('enables WAL mode and busy_timeout = 5000 by default and persists multi-team runs', async () => {
    const dbPath = await createTempDbPath();
    const storeA = new SqliteHistoryStore({ dbPath });
    const storeB = new SqliteHistoryStore({ dbPath });
    openStores.push(storeA, storeB);

    const pragmas = storeA.getPragmas();
    expect(pragmas.journalMode.toLowerCase()).toBe('wal');
    expect(pragmas.busyTimeoutMs).toBe(5000);

    const run1 = makeRun('commerce', 'team-a', '2026-12-08T10:00:00.000Z', '1');
    const run2 = makeRun('commerce', 'team-a', '2026-12-08T11:00:00.000Z', '2');
    const run3 = makeRun('commerce', 'team-b', '2026-12-08T12:00:00.000Z', '3');

    await Promise.all([
      storeA.saveRun(run1),
      storeB.saveRun(run2),
      storeB.saveRun(run3),
    ]);

    const teamA = await storeA.getTeamRuns('commerce', 'team-a', 10);
    expect(teamA.map((r) => r.runId)).toEqual([run2.runId, run1.runId]);

    const all = await storeB.getAllRuns(1);
    expect(all.map((r) => r.runId)).toEqual([run2.runId, run3.runId]);
  });

  it('fault-isolates corrupt JSON rows with structured warnings without blocking healthy teams', async () => {
    const dbPath = await createTempDbPath();
    const warnings: Array<{ message: string; meta?: Readonly<Record<string, unknown>> }> = [];
    const logger: StorageLogger = {
      warn(message, meta) {
        warnings.push(meta !== undefined ? { message, meta } : { message });
      },
    };

    const store = new SqliteHistoryStore({ dbPath, logger });
    openStores.push(store);

    const healthy = makeRun('portal', 'checkout', '2026-12-08T10:00:00.000Z', '1');
    await store.saveRun(healthy);

    // Inject a corrupt payload directly into SQLite
    const rawDb = new Database(dbPath);
    rawDb
      .prepare(
        `INSERT INTO runs (project, team, run_id, environment, timestamp_ms, timestamp, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'portal',
        'checkout',
        'corrupt-run-1',
        'QA',
        Date.parse('2026-12-08T11:00:00.000Z'),
        '2026-12-08T11:00:00.000Z',
        '{ truncated json',
      );
    rawDb.close();

    const teamRuns = await store.getTeamRuns('portal', 'checkout', 10);
    expect(teamRuns).toHaveLength(1);
    expect(teamRuns[0]!.runId).toBe(healthy.runId);

    const allRuns = await store.getAllRuns(10);
    expect(allRuns).toHaveLength(1);
    expect(warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('prunes oldest runs atomically and compacts WAL/VACUUM cleanly', async () => {
    const dbPath = await createTempDbPath();
    const store = new SqliteHistoryStore({ dbPath });
    openStores.push(store);

    const r1 = makeRun('app', 'core', '2026-12-08T01:00:00.000Z', '1');
    const r2 = makeRun('app', 'core', '2026-12-08T02:00:00.000Z', '2');
    const r3 = makeRun('app', 'core', '2026-12-08T03:00:00.000Z', '3');

    await store.saveRun(r1);
    await store.saveRun(r2);
    await store.saveRun(r3);

    const pruned = await store.pruneTeamRuns('app', 'core', 2);
    expect(pruned).toBe(1);

    const remaining = await store.getTeamRuns('app', 'core', 10);
    expect(remaining.map((r) => r.runId)).toEqual([r3.runId, r2.runId]);

    await expect(store.compact()).resolves.toBeUndefined();

    const prunedAll = await store.pruneTeamRuns('app', 'core', 0);
    expect(prunedAll).toBe(2);
    expect(await store.getTeamRuns('app', 'core', 10)).toEqual([]);
  });

  it('rejects path-traversal segments and invalid limits cleanly', async () => {
    const store = new SqliteHistoryStore({ dbPath: ':memory:' });
    openStores.push(store);

    await expect(
      store.getTeamRuns('../bad', 'team', 5),
    ).rejects.toThrow(ValidationError);
    await expect(store.getAllRuns(-1)).rejects.toThrow(ValidationError);
  });
});
