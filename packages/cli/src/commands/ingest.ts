import { resolve } from 'node:path';
import {
  classifyCanonicalRun,
  closeHistoryStore,
  mediaOptionsFromConfig,
  processRunMedia,
  redactCanonicalRun,
  resolveEnvironment,
  type AdapterContext,
  type CanonicalRun,
} from '@org/central-report-core';
import {
  createCliStorageLogger,
  createDefaultCliIo,
  getReportAdapter,
  loadClassificationRulesFromFile,
  loadEngineConfig,
  openConfiguredHistoryStore,
  readJsonInputs,
  resolveInputFiles,
  type CliIo,
} from '../cli-utils.js';

export interface IngestCommandOptions {
  readonly project: string;
  readonly team: string;
  readonly env: string;
  readonly input: string | readonly string[];
  readonly adapter?: string;
  readonly config?: string;
  readonly rules?: string;
  readonly branch?: string;
  readonly commitSha?: string;
  readonly buildUrl?: string;
  readonly artifactBaseUrl?: string;
  readonly mediaBaseDir?: string;
  readonly sync?: boolean;
}

export interface IngestCommandResult {
  readonly run: CanonicalRun;
  readonly inputFiles: string[];
  readonly prunedCount: number;
}

/**
 * Execute `central-report ingest`: merge sharded inputs, redact secrets, classify failures, process media, and store + prune history.
 */
export async function runIngestCommand(
  options: IngestCommandOptions,
  io: CliIo = createDefaultCliIo(),
): Promise<IngestCommandResult> {
  const { config } = loadEngineConfig(io.cwd, options.config);
  const environment = resolveEnvironment(options.env, config);
  const { rules } = loadClassificationRulesFromFile(
    io.cwd,
    options.rules ?? config.rulesPath,
  );

  const inputFiles = await resolveInputFiles(io.cwd, options.input);
  const rawInputs = readJsonInputs(inputFiles);
  const adapter = getReportAdapter(options.adapter ?? 'playwright');

  const context: AdapterContext = {
    project: options.project,
    team: options.team,
    environment,
    ...(options.branch !== undefined && options.branch.trim().length > 0
      ? { branch: options.branch.trim() }
      : {}),
    ...(options.commitSha !== undefined && options.commitSha.trim().length > 0
      ? { commitSha: options.commitSha.trim() }
      : {}),
    ...(options.buildUrl !== undefined && options.buildUrl.trim().length > 0
      ? { buildUrl: options.buildUrl.trim() }
      : {}),
  };

  const parsedRun = adapter.parse(rawInputs, context);
  const redactedRun = redactCanonicalRun(
    parsedRun,
    config.security.customRedactPatterns,
  );
  const classifiedRun = classifyCanonicalRun(redactedRun, rules);

  const logger = createCliStorageLogger(io);
  const mediaBaseDir = resolve(io.cwd, options.mediaBaseDir ?? '.');
  const finalRun = await processRunMedia(
    classifiedRun,
    mediaOptionsFromConfig(config, {
      baseDir: mediaBaseDir,
      logger,
      ...(options.artifactBaseUrl !== undefined &&
      options.artifactBaseUrl.trim().length > 0
        ? { artifactBaseUrl: options.artifactBaseUrl.trim() }
        : {}),
    }),
  );

  const store = openConfiguredHistoryStore(config, io.cwd, {
    ...(options.sync !== undefined ? { syncWithRemote: options.sync } : {}),
    logger,
  });

  let prunedCount = 0;
  try {
    await store.saveRun(finalRun);
    prunedCount = await store.pruneTeamRuns(
      finalRun.project,
      finalRun.team,
      config.retention.maxRunsPerTeam,
    );
  } finally {
    closeHistoryStore(store);
  }

  io.log(
    `[OK] Ingested ${inputFiles.length} shard file(s) -> run "${finalRun.runId}" ` +
      `(${finalRun.project}/${finalRun.team} [${finalRun.environment}], ` +
      `total=${finalRun.summary.total}, passed=${finalRun.summary.passed}, ` +
      `failed=${finalRun.summary.failed}, flaky=${finalRun.summary.flaky}, pruned=${prunedCount}).`,
  );

  return {
    run: finalRun,
    inputFiles,
    prunedCount,
  };
}
