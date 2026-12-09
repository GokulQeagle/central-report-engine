import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { glob } from 'tinyglobby';
import {
  IngestionError,
  PlaywrightAdapter,
  ValidationError,
  createHistoryStore,
  getErrorMessage,
  parseClassificationRulesJson,
  parseReportConfigJson,
  type BuildWarning,
  type ClassificationRule,
  type IHistoryStore,
  type IReportAdapter,
  type ReportConfig,
  type StorageLogger,
} from '@org/central-report-core';

export const DEFAULT_CONFIG_PATH = 'report.config.json';
export const DEFAULT_RULES_PATH = 'rules/classification.rules.json';

export interface CliIo {
  readonly cwd: string;
  readonly log: (message: string) => void;
  readonly warn: (message: string) => void;
  readonly error: (message: string) => void;
}

/**
 * Create default process-backed CLI I/O bindings.
 */
export function createDefaultCliIo(cwd: string = process.cwd()): CliIo {
  return {
    cwd,
    log: (message: string) => {
      console.log(message);
    },
    warn: (message: string) => {
      console.warn(message);
    },
    error: (message: string) => {
      console.error(message);
    },
  };
}

/**
 * Bridge @org/central-report-core StorageLogger events to CLI I/O and optional BuildWarning capture.
 */
export function createCliStorageLogger(
  io: CliIo,
  capturedWarnings?: BuildWarning[],
): StorageLogger {
  return {
    warn: (message: string, meta?: Readonly<Record<string, unknown>>) => {
      const source =
        typeof meta?.filePath === 'string'
          ? meta.filePath
          : typeof meta?.runId === 'string'
            ? meta.runId
            : typeof meta?.source === 'string'
              ? meta.source
              : 'storage';
      const detail =
        typeof meta?.error === 'string' ? `${message}: ${meta.error}` : message;
      capturedWarnings?.push({ source, message: detail });
      io.warn(`[WARN] ${detail}`);
    },
  };
}

/**
 * Load and Zod-validate report.config.json relative to the working directory.
 */
export function loadEngineConfig(
  cwd: string,
  configPath: string = DEFAULT_CONFIG_PATH,
): { readonly config: ReportConfig; readonly resolvedPath: string } {
  const resolvedPath = resolve(cwd, configPath);
  if (!existsSync(resolvedPath)) {
    throw new IngestionError(
      `Configuration file not found at "${resolvedPath}". Pass --config <path> or create report.config.json.`,
    );
  }

  let raw: string;
  try {
    raw = readFileSync(resolvedPath, 'utf8');
  } catch (cause) {
    throw new IngestionError(
      `Failed to read configuration file "${resolvedPath}": ${getErrorMessage(cause)}`,
      { cause },
    );
  }

  return {
    config: parseReportConfigJson(raw),
    resolvedPath,
  };
}

/**
 * Load and Zod-validate classification rules from a JSON rulebook file.
 */
export function loadClassificationRulesFromFile(
  cwd: string,
  rulesPath: string,
): { readonly rules: ClassificationRule[]; readonly resolvedPath: string } {
  const resolvedPath = resolve(cwd, rulesPath);
  if (!existsSync(resolvedPath)) {
    throw new IngestionError(
      `Classification rulebook not found at "${resolvedPath}". Pass --rules <path> or check rulesPath in report.config.json.`,
    );
  }

  let raw: string;
  try {
    raw = readFileSync(resolvedPath, 'utf8');
  } catch (cause) {
    throw new IngestionError(
      `Failed to read classification rulebook "${resolvedPath}": ${getErrorMessage(cause)}`,
      { cause },
    );
  }

  return {
    rules: parseClassificationRulesJson(raw),
    resolvedPath,
  };
}

export interface OpenStoreOptions {
  readonly syncWithRemote?: boolean;
  readonly logger?: StorageLogger;
}

/**
 * Resolve configured storage paths relative to cwd and instantiate the configured IHistoryStore.
 */
export function openConfiguredHistoryStore(
  config: ReportConfig,
  cwd: string,
  options: OpenStoreOptions = {},
): IHistoryStore {
  const sqliteRaw = config.storage.sqlite.dbPath;
  const dbPathOverride =
    sqliteRaw === ':memory:' ? ':memory:' : resolve(cwd, sqliteRaw);
  const repoPathOverride = resolve(cwd, config.storage.gitJson.repoPath);

  return createHistoryStore(config, {
    repoPathOverride,
    dbPathOverride,
    ...(options.syncWithRemote !== undefined
      ? { syncWithRemote: options.syncWithRemote }
      : {}),
    ...(options.logger !== undefined ? { logger: options.logger } : {}),
  });
}

/**
 * Instantiate the requested report adapter implementation.
 */
export function getReportAdapter(adapterName: string): IReportAdapter {
  const normalized = adapterName.trim().toLowerCase();
  switch (normalized) {
    case 'playwright':
      return new PlaywrightAdapter();
    default:
      throw new ValidationError(
        `Unsupported adapter "${adapterName}". Supported adapters: playwright.`,
      );
  }
}

function splitPatternList(rawPatterns: string | readonly string[]): string[] {
  const rawList = Array.isArray(rawPatterns) ? rawPatterns : [rawPatterns];
  const expanded: string[] = [];
  for (const item of rawList) {
    for (const part of item.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length > 0) {
        expanded.push(trimmed);
      }
    }
  }
  return expanded;
}

function hasGlobSyntax(pattern: string): boolean {
  return /[*?[\]{}!]/.test(pattern);
}

/**
 * Expand literal file paths and globs across Windows/POSIX paths into a sorted unique list.
 */
export async function resolveInputFiles(
  cwd: string,
  rawPatterns: string | readonly string[],
): Promise<string[]> {
  const patterns = splitPatternList(rawPatterns);
  if (patterns.length === 0) {
    throw new IngestionError('At least one --input file path or glob must be provided.');
  }

  const matched = new Set<string>();
  const relativeGlobPatterns: string[] = [];

  for (const pattern of patterns) {
    if (!hasGlobSyntax(pattern)) {
      const candidate = resolve(cwd, pattern);
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        matched.add(candidate);
        continue;
      }
    }

    const posix = pattern.replace(/\\/g, '/');
    if (isAbsolute(pattern)) {
      const globIdx = posix.search(/[*?[\]{}!]/);
      const slashIdx =
        globIdx === -1
          ? posix.lastIndexOf('/')
          : posix.lastIndexOf('/', globIdx);
      if (slashIdx > 0) {
        const baseDir = posix.slice(0, slashIdx);
        const relPattern = posix.slice(slashIdx + 1);
        const absMatches = await glob([relPattern], {
          cwd: baseDir,
          absolute: true,
          onlyFiles: true,
          expandDirectories: false,
        });
        for (const file of absMatches) {
          matched.add(resolve(file));
        }
        continue;
      }
    }

    relativeGlobPatterns.push(posix);
  }

  if (relativeGlobPatterns.length > 0) {
    const globMatches = await glob(relativeGlobPatterns, {
      cwd,
      absolute: true,
      onlyFiles: true,
      expandDirectories: false,
    });
    for (const file of globMatches) {
      matched.add(resolve(file));
    }
  }

  if (matched.size === 0) {
    throw new IngestionError(
      `No input files matched pattern(s): ${patterns.join(', ')}`,
    );
  }

  return Array.from(matched).sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * Read and parse an ordered list of raw JSON report files.
 */
export function readJsonInputs(filePaths: readonly string[]): unknown[] {
  return filePaths.map((filePath) => {
    let raw: string;
    try {
      raw = readFileSync(filePath, 'utf8');
    } catch (cause) {
      throw new IngestionError(
        `Failed to read report file "${filePath}": ${getErrorMessage(cause)}`,
        { cause },
      );
    }

    try {
      return JSON.parse(raw) as unknown;
    } catch (cause) {
      throw new IngestionError(
        `Invalid JSON syntax in report file "${filePath}": ${getErrorMessage(cause)}`,
        { cause },
      );
    }
  });
}

/**
 * Atomically write UTF-8 text via staging temp file + rename.
 */
export function writeFileAtomic(targetPath: string, content: string): string {
  const resolved = resolve(targetPath);
  mkdirSync(dirname(resolved), { recursive: true });
  const tempPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;

  try {
    writeFileSync(tempPath, content, 'utf8');
    renameSync(tempPath, resolved);
    return resolved;
  } catch (cause) {
    if (existsSync(tempPath)) {
      try {
        rmSync(tempPath, { force: true });
      } catch {
        // Ignore cleanup failure after write error.
      }
    }
    throw new IngestionError(
      `Failed to write output file "${resolved}": ${getErrorMessage(cause)}`,
      { cause },
    );
  }
}

/**
 * Locate the built single-file React dashboard HTML shell across NPM binary & monorepo invocations.
 */
export function resolveDashboardTemplatePath(
  cwd: string,
  templateOverride?: string,
): string {
  if (templateOverride !== undefined && templateOverride.trim().length > 0) {
    const resolvedOverride = resolve(cwd, templateOverride.trim());
    if (!existsSync(resolvedOverride)) {
      throw new IngestionError(
        `Dashboard HTML template not found at "${resolvedOverride}".`,
      );
    }
    return resolvedOverride;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const candidates: string[] = [];

  try {
    const require = createRequire(import.meta.url);
    candidates.push(require.resolve('@org/central-report-dashboard'));
  } catch {
    // Fallback to relative workspace paths below.
  }

  candidates.push(
    resolve(here, '../../dashboard/dist/index.html'),
    resolve(here, '../../../dashboard/dist/index.html'),
    resolve(cwd, 'packages/dashboard/dist/index.html'),
  );

  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return candidate;
    }
  }

  throw new IngestionError(
    'Compiled dashboard HTML template was not found. Run "npm run build" to generate packages/dashboard/dist/index.html or pass --template <path>.',
  );
}
