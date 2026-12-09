import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ValidationError,
  buildDashboardPayload,
  closeHistoryStore,
  embedGzipPayloadInHtml,
  serializeDashboardPayloadToGzipBase64,
  type BuildWarning,
  type DashboardPayload,
} from '@org/central-report-core';
import {
  createCliStorageLogger,
  createDefaultCliIo,
  loadEngineConfig,
  openConfiguredHistoryStore,
  resolveDashboardTemplatePath,
  writeFileAtomic,
  type CliIo,
} from '../cli-utils.js';

export const DEFAULT_OUTPUT_HTML_PATH = 'central-report.html';

export interface BuildCommandOptions {
  readonly output?: string;
  readonly config?: string;
  readonly template?: string;
  readonly limit?: number;
  readonly sync?: boolean;
  readonly failOnBudget?: boolean;
}

export interface BuildCommandResult {
  readonly outputPath: string;
  readonly templatePath: string;
  readonly payload: DashboardPayload;
  readonly rawJsonBytes: number;
  readonly gzipBytes: number;
  readonly outputHtmlBytes: number;
  readonly exceedsBudget: boolean;
  readonly warningCount: number;
}

/**
 * Execute `central-report build`: read fault-isolated runs, compile Two-Tier analytics, gzip + Base64 compress, and emit single-file HTML.
 */
export async function runBuildCommand(
  options: BuildCommandOptions = {},
  io: CliIo = createDefaultCliIo(),
): Promise<BuildCommandResult> {
  const { config } = loadEngineConfig(io.cwd, options.config);
  const templatePath = resolveDashboardTemplatePath(io.cwd, options.template);
  const templateHtml = readFileSync(templatePath, 'utf8');

  const rawLimit = options.limit ?? config.retention.maxRunsPerTeam;
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 1000) {
    throw new ValidationError(
      `Build --limit must be an integer between 1 and 1000 (received ${String(rawLimit)}).`,
    );
  }

  const capturedWarnings: BuildWarning[] = [];
  const logger = createCliStorageLogger(io, capturedWarnings);
  const store = openConfiguredHistoryStore(config, io.cwd, {
    ...(options.sync !== undefined ? { syncWithRemote: options.sync } : {}),
    logger,
  });

  const runs = await (async () => {
    try {
      return await store.getAllRuns(rawLimit);
    } finally {
      closeHistoryStore(store);
    }
  })();

  const payload = buildDashboardPayload(runs, {
    maxRunsPerTeam: rawLimit,
    initialWarnings: capturedWarnings,
    logger,
  });

  const serialized = serializeDashboardPayloadToGzipBase64(payload, {
    budgetBytes: config.media.maxHtmlBytes,
    logger,
  });

  const finalHtml = embedGzipPayloadInHtml(templateHtml, serialized.base64);
  const outputHtmlBytes = Buffer.byteLength(finalHtml, 'utf8');
  const exceedsBudget =
    serialized.exceedsBudget || outputHtmlBytes > config.media.maxHtmlBytes;

  if (exceedsBudget) {
    const budgetMsg =
      `Generated HTML size (${outputHtmlBytes} bytes) exceeds configured maxHtmlBytes (${config.media.maxHtmlBytes} bytes).`;
    if (options.failOnBudget) {
      throw new ValidationError(budgetMsg);
    }
    io.warn(`[WARN] ${budgetMsg}`);
  }

  const targetOutput = resolve(
    io.cwd,
    options.output !== undefined && options.output.trim().length > 0
      ? options.output.trim()
      : DEFAULT_OUTPUT_HTML_PATH,
  );
  const outputPath = writeFileAtomic(targetOutput, finalHtml);

  const sizeKb = (outputHtmlBytes / 1024).toFixed(1);
  const gzipKb = (serialized.gzipBytes / 1024).toFixed(1);
  io.log(
    `[OK] Built standalone dashboard "${outputPath}" (${sizeKb} KB HTML, ${gzipKb} KB gzip payload, ` +
      `${payload.streams.length} stream(s), ${payload.warnings.length} warning(s)).`,
  );

  return {
    outputPath,
    templatePath,
    payload,
    rawJsonBytes: serialized.rawJsonBytes,
    gzipBytes: serialized.gzipBytes,
    outputHtmlBytes,
    exceedsBudget,
    warningCount: payload.warnings.length,
  };
}
