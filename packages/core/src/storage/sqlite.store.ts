import Database, { type Database as BetterSqliteDatabase } from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { StorageConcurrencyError, getErrorMessage } from '../errors.js';
import {
  parseCanonicalRun,
  safeParseCanonicalRunJson,
  type CanonicalRun,
  type IHistoryStore,
} from '../schema/canonical.schema.js';
import {
  assertNonNegativeInteger,
  assertSafeStorageSegment,
  computeRetryDelayMs,
  emitStorageWarning,
  groupAndLimitAllRuns,
  sleepMs,
  sortRunsNewestFirst,
  type StorageLogger,
} from './store.utils.js';

export interface SqliteStoreOptions {
  readonly dbPath?: string;
  readonly busyTimeoutMs?: number;
  readonly walMode?: boolean;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly logger?: StorageLogger;
}

interface SqliteRunRow {
  readonly run_id: string;
  readonly project: string;
  readonly team: string;
  readonly payload_json: string;
}

interface SqliteRunIdRow {
  readonly run_id: string;
}

function isSqliteBusyError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.startsWith('SQLITE_BUSY')) {
      return true;
    }
  }
  const msg = getErrorMessage(error);
  return msg.includes('SQLITE_BUSY') || msg.toLowerCase().includes('database is locked');
}

/**
 * Concurrency-safe SQLite history store configured with WAL mode and busy_timeout.
 */
export class SqliteHistoryStore implements IHistoryStore {
  private readonly dbPath: string;
  private readonly busyTimeoutMs: number;
  private readonly walMode: boolean;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly logger: StorageLogger | undefined;
  private dbInstance: BetterSqliteDatabase | undefined;

  constructor(options: SqliteStoreOptions = {}) {
    const rawPath = options.dbPath ?? '.central-report/history.db';
    this.dbPath = rawPath === ':memory:' ? ':memory:' : path.resolve(rawPath);
    this.busyTimeoutMs = Math.max(0, options.busyTimeoutMs ?? 5000);
    this.walMode = options.walMode ?? true;
    this.maxRetries = Math.max(1, options.maxRetries ?? 3);
    this.baseBackoffMs = Math.max(0, options.baseBackoffMs ?? 50);
    this.logger = options.logger;
  }

  private getDb(): BetterSqliteDatabase {
    if (this.dbInstance !== undefined) {
      return this.dbInstance;
    }

    if (this.dbPath !== ':memory:') {
      mkdirSync(path.dirname(this.dbPath), { recursive: true });
    }

    const db = new Database(this.dbPath);
    db.pragma(`busy_timeout = ${this.busyTimeoutMs}`);
    if (this.walMode && this.dbPath !== ':memory:') {
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS runs (
        project TEXT NOT NULL,
        team TEXT NOT NULL,
        run_id TEXT NOT NULL,
        environment TEXT NOT NULL,
        timestamp_ms INTEGER NOT NULL,
        timestamp TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (project, team, run_id)
      );
      CREATE INDEX IF NOT EXISTS idx_runs_team_time
        ON runs (project, team, timestamp_ms DESC, run_id DESC);
    `);

    this.dbInstance = db;
    return db;
  }

  /**
   * Read active SQLite pragma settings (useful for verification and diagnostics).
   */
  getPragmas(): { readonly journalMode: string; readonly busyTimeoutMs: number } {
    const db = this.getDb();
    const journalMode = String(db.pragma('journal_mode', { simple: true }));
    const busyTimeoutMs = Number(db.pragma('busy_timeout', { simple: true }));
    return { journalMode, busyTimeoutMs };
  }

  /**
   * Close the underlying SQLite connection cleanly.
   */
  close(): void {
    if (this.dbInstance !== undefined) {
      this.dbInstance.close();
      this.dbInstance = undefined;
    }
  }

  private async withBusyRetry<T>(
    operation: string,
    fn: (db: BetterSqliteDatabase) => T,
    context: Record<string, unknown>,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt += 1) {
      try {
        return fn(this.getDb());
      } catch (error) {
        if (!isSqliteBusyError(error) || attempt === this.maxRetries) {
          lastError = error;
          if (isSqliteBusyError(error)) {
            throw new StorageConcurrencyError(
              `SQLite ${operation} remained locked after ${this.maxRetries} attempts: ${getErrorMessage(error)}`,
              {
                attempts: this.maxRetries,
                backend: 'sqlite',
                cause: error,
                context,
              },
            );
          }
          throw error;
        }
        lastError = error;
        const delayMs = computeRetryDelayMs(attempt, this.baseBackoffMs, 10);
        emitStorageWarning(this.logger, 'SQLite busy retry triggered', {
          operation,
          attempt,
          delayMs,
          ...context,
        });
        await sleepMs(delayMs);
      }
    }

    throw new StorageConcurrencyError(
      `SQLite ${operation} failed after ${this.maxRetries} attempts: ${getErrorMessage(lastError)}`,
      {
        attempts: this.maxRetries,
        backend: 'sqlite',
        cause: lastError,
        context,
      },
    );
  }

  async saveRun(run: CanonicalRun): Promise<void> {
    const validated = parseCanonicalRun(run);
    const parsedMs = Date.parse(validated.timestamp);
    const timestampMs = Number.isNaN(parsedMs) ? 0 : parsedMs;
    const payloadJson = JSON.stringify(validated);

    await this.withBusyRetry(
      'saveRun',
      (db) => {
        const stmt = db.prepare(
          `INSERT INTO runs (
            project, team, run_id, environment, timestamp_ms, timestamp, payload_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(project, team, run_id) DO UPDATE SET
            environment = excluded.environment,
            timestamp_ms = excluded.timestamp_ms,
            timestamp = excluded.timestamp,
            payload_json = excluded.payload_json`,
        );
        stmt.run(
          validated.project,
          validated.team,
          validated.runId,
          validated.environment,
          timestampMs,
          validated.timestamp,
          payloadJson,
        );
      },
      {
        project: validated.project,
        team: validated.team,
        runId: validated.runId,
      },
    );
  }

  async getTeamRuns(
    project: string,
    team: string,
    limit: number,
  ): Promise<CanonicalRun[]> {
    const safeProject = assertSafeStorageSegment(project, 'project');
    const safeTeam = assertSafeStorageSegment(team, 'team');
    const safeLimit = assertNonNegativeInteger(limit, 'limit');

    if (safeLimit === 0) {
      return [];
    }

    const db = this.getDb();
    const stmt = db.prepare<[string, string], SqliteRunRow>(
      `SELECT run_id, project, team, payload_json
       FROM runs
       WHERE project = ? AND team = ?
       ORDER BY timestamp_ms DESC, run_id DESC`,
    );

    const validRuns: CanonicalRun[] = [];
    for (const row of stmt.iterate(safeProject, safeTeam)) {
      const parsed = safeParseCanonicalRunJson(row.payload_json);
      if (!parsed.ok) {
        emitStorageWarning(
          this.logger,
          'Skipping corrupt SQLite run payload during read',
          {
            project: row.project,
            team: row.team,
            runId: row.run_id,
            reason: parsed.error.message,
          },
        );
        continue;
      }
      validRuns.push(parsed.value);
      if (validRuns.length >= safeLimit) {
        break;
      }
    }

    return sortRunsNewestFirst(validRuns).slice(0, safeLimit);
  }

  async getAllRuns(limitPerTeam: number): Promise<CanonicalRun[]> {
    const safeLimit = assertNonNegativeInteger(limitPerTeam, 'limitPerTeam');
    if (safeLimit === 0) {
      return [];
    }

    const db = this.getDb();
    const stmt = db.prepare<[], SqliteRunRow>(
      `SELECT run_id, project, team, payload_json
       FROM runs
       ORDER BY project ASC, team ASC, timestamp_ms DESC, run_id DESC`,
    );

    const validRuns: CanonicalRun[] = [];
    for (const row of stmt.iterate()) {
      const parsed = safeParseCanonicalRunJson(row.payload_json);
      if (!parsed.ok) {
        emitStorageWarning(
          this.logger,
          'Skipping corrupt SQLite run payload during read',
          {
            project: row.project,
            team: row.team,
            runId: row.run_id,
            reason: parsed.error.message,
          },
        );
        continue;
      }
      validRuns.push(parsed.value);
    }

    return groupAndLimitAllRuns(validRuns, safeLimit);
  }

  async pruneTeamRuns(
    project: string,
    team: string,
    maxRuns: number,
  ): Promise<number> {
    const safeProject = assertSafeStorageSegment(project, 'project');
    const safeTeam = assertSafeStorageSegment(team, 'team');
    const safeMaxRuns = assertNonNegativeInteger(maxRuns, 'maxRuns');

    return this.withBusyRetry(
      'pruneTeamRuns',
      (db) => {
        const pruneTx = db.transaction((): number => {
          if (safeMaxRuns === 0) {
            const res = db
              .prepare('DELETE FROM runs WHERE project = ? AND team = ?')
              .run(safeProject, safeTeam);
            return res.changes;
          }

          const rows = db
            .prepare<[string, string], SqliteRunIdRow>(
              `SELECT run_id
               FROM runs
               WHERE project = ? AND team = ?
               ORDER BY timestamp_ms DESC, run_id DESC`,
            )
            .all(safeProject, safeTeam);

          if (rows.length <= safeMaxRuns) {
            return 0;
          }

          const toDelete = rows.slice(safeMaxRuns);
          const deleteStmt = db.prepare(
            'DELETE FROM runs WHERE project = ? AND team = ? AND run_id = ?',
          );

          let deleted = 0;
          for (const row of toDelete) {
            const info = deleteStmt.run(safeProject, safeTeam, row.run_id);
            deleted += info.changes;
          }
          return deleted;
        });

        return pruneTx.immediate();
      },
      { project: safeProject, team: safeTeam, maxRuns: safeMaxRuns },
    );
  }

  async compact(): Promise<void> {
    await this.withBusyRetry(
      'compact',
      (db) => {
        if (this.walMode && this.dbPath !== ':memory:') {
          db.pragma('wal_checkpoint(TRUNCATE)');
        }
        db.exec('VACUUM;');
      },
      { dbPath: this.dbPath },
    );
  }
}
