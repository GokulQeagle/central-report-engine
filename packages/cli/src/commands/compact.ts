import {
  closeHistoryStore,
  type StorageType,
} from '@org/central-report-core';
import {
  createCliStorageLogger,
  createDefaultCliIo,
  loadEngineConfig,
  openConfiguredHistoryStore,
  type CliIo,
} from '../cli-utils.js';

export interface CompactCommandOptions {
  readonly config?: string;
  readonly sync?: boolean;
}

export interface CompactCommandResult {
  readonly storageType: StorageType;
  readonly configPath: string;
  readonly compacted: boolean;
}

/**
 * Execute `central-report compact` to squash Git history or VACUUM SQLite WAL storage.
 */
export async function runCompactCommand(
  options: CompactCommandOptions = {},
  io: CliIo = createDefaultCliIo(),
): Promise<CompactCommandResult> {
  const { config, resolvedPath } = loadEngineConfig(
    io.cwd,
    options.config,
  );
  const logger = createCliStorageLogger(io);
  const store = openConfiguredHistoryStore(config, io.cwd, {
    ...(options.sync !== undefined ? { syncWithRemote: options.sync } : {}),
    logger,
  });

  try {
    if (typeof store.compact !== 'function') {
      io.log(
        `[INFO] Storage backend "${config.storage.type}" does not require compaction.`,
      );
      return {
        storageType: config.storage.type,
        configPath: resolvedPath,
        compacted: false,
      };
    }

    await store.compact();
    const targetDetail =
      config.storage.type === 'git-json'
        ? `branch "${config.storage.gitJson.branch}"`
        : `SQLite DB "${config.storage.sqlite.dbPath}"`;
    io.log(
      `[OK] Compacted ${config.storage.type} history storage (${targetDetail}).`,
    );

    return {
      storageType: config.storage.type,
      configPath: resolvedPath,
      compacted: true,
    };
  } finally {
    closeHistoryStore(store);
  }
}
