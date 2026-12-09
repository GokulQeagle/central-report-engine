import { describe, expect, it } from 'vitest';
import { parseReportConfig } from '../src/schema/report-config.schema.js';
import { GitJsonHistoryStore } from '../src/storage/git-json.store.js';
import { SqliteHistoryStore } from '../src/storage/sqlite.store.js';
import {
  closeHistoryStore,
  createHistoryStore,
} from '../src/storage/store.factory.js';

describe('store.factory', () => {
  it('instantiates GitJsonHistoryStore when storage.type is "git-json"', () => {
    const config = parseReportConfig({
      storage: {
        type: 'git-json',
        gitJson: {
          branch: 'custom-history',
          historyDir: 'runs',
        },
      },
    });

    const store = createHistoryStore(config, {
      repoPathOverride: '.',
      syncWithRemote: false,
    });

    expect(store).toBeInstanceOf(GitJsonHistoryStore);
    expect(() => closeHistoryStore(store)).not.toThrow();
  });

  it('instantiates SqliteHistoryStore when storage.type is "sqlite" and closes cleanly', async () => {
    const config = parseReportConfig({
      storage: {
        type: 'sqlite',
        sqlite: {
          dbPath: ':memory:',
          busyTimeoutMs: 3000,
          walMode: false,
        },
      },
    });

    const store = createHistoryStore(config, {
      dbPathOverride: ':memory:',
    });

    expect(store).toBeInstanceOf(SqliteHistoryStore);
    expect(await store.getAllRuns(10)).toEqual([]);
    expect(() => closeHistoryStore(store)).not.toThrow();
  });
});
