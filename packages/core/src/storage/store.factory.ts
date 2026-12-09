import type { IHistoryStore } from '../schema/canonical.schema.js';
import type { ReportConfig } from '../schema/report-config.schema.js';
import { GitJsonHistoryStore, type GitRunner } from './git-json.store.js';
import { SqliteHistoryStore } from './sqlite.store.js';
import type { StorageLogger } from './store.utils.js';

export interface HistoryStoreFactoryOptions {
  readonly repoPathOverride?: string;
  readonly dbPathOverride?: string;
  readonly syncWithRemote?: boolean;
  readonly logger?: StorageLogger;
  readonly gitRunner?: GitRunner;
}

/**
 * Instantiate the configured IHistoryStore backend from report.config.json settings.
 */
export function createHistoryStore(
  config: Pick<ReportConfig, 'storage'>,
  options: HistoryStoreFactoryOptions = {},
): IHistoryStore {
  switch (config.storage.type) {
    case 'git-json': {
      const gitCfg = config.storage.gitJson;
      return new GitJsonHistoryStore({
        repoPath: options.repoPathOverride ?? gitCfg.repoPath,
        branch: gitCfg.branch,
        historyDir: gitCfg.historyDir,
        remote: gitCfg.remote,
        maxRetries: gitCfg.maxRetries,
        baseBackoffMs: gitCfg.baseBackoffMs,
        ...(options.syncWithRemote !== undefined
          ? { syncWithRemote: options.syncWithRemote }
          : {}),
        ...(options.logger !== undefined ? { logger: options.logger } : {}),
        ...(options.gitRunner !== undefined
          ? { gitRunner: options.gitRunner }
          : {}),
      });
    }

    case 'sqlite': {
      const sqliteCfg = config.storage.sqlite;
      return new SqliteHistoryStore({
        dbPath: options.dbPathOverride ?? sqliteCfg.dbPath,
        busyTimeoutMs: sqliteCfg.busyTimeoutMs,
        walMode: sqliteCfg.walMode,
        ...(options.logger !== undefined ? { logger: options.logger } : {}),
      });
    }

    default: {
      const exhaustiveCheck: never = config.storage.type;
      throw new Error(`Unsupported storage backend: ${String(exhaustiveCheck)}`);
    }
  }
}

/**
 * Safely release underlying resources if the active IHistoryStore exposes a close() method.
 */
export function closeHistoryStore(store: IHistoryStore): void {
  if (store instanceof SqliteHistoryStore) {
    store.close();
  }
}
