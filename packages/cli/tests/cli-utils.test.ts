import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { IngestionError, ValidationError } from '@org/central-report-core';
import {
  createCliStorageLogger,
  getReportAdapter,
  loadClassificationRulesFromFile,
  loadEngineConfig,
  readJsonInputs,
  resolveDashboardTemplatePath,
  resolveInputFiles,
  writeFileAtomic,
  type CliIo,
} from '../src/cli-utils.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeSilentIo(cwd: string): {
  readonly io: CliIo;
  readonly warnings: string[];
  readonly errors: string[];
} {
  const warnings: string[] = [];
  const errors: string[] = [];
  return {
    warnings,
    errors,
    io: {
      cwd,
      log: () => {},
      warn: (msg) => warnings.push(msg),
      error: (msg) => errors.push(msg),
    },
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('cli-utils shared boundary helpers', () => {
  it('loads valid report config and rulebook files relative to cwd', () => {
    const { config } = loadEngineConfig(process.cwd(), 'report.config.json');
    expect(config.environments.allowCustom).toBe(true);
    expect(config.storage.type).toBe('git-json');

    const { rules } = loadClassificationRulesFromFile(
      process.cwd(),
      config.rulesPath,
    );
    expect(rules.length).toBeGreaterThanOrEqual(5);

    expect(() =>
      loadEngineConfig(process.cwd(), 'non-existent-config.json'),
    ).toThrow(IngestionError);
    expect(() =>
      loadClassificationRulesFromFile(process.cwd(), 'non-existent-rules.json'),
    ).toThrow(IngestionError);
  });

  it('expands sharded input globs deterministically and parses JSON reports', async () => {
    const dir = makeTempDir('cre-cli-glob-');
    const resultsDir = join(dir, 'test-results');
    mkdirSync(resultsDir, { recursive: true });

    writeFileSync(join(resultsDir, 'results-2.json'), '{"shard":2}', 'utf8');
    writeFileSync(join(resultsDir, 'results-1.json'), '{"shard":1}', 'utf8');
    writeFileSync(join(resultsDir, 'bad.json'), '{invalid-json', 'utf8');

    const files = await resolveInputFiles(dir, 'test-results/results-*.json');
    expect(files).toHaveLength(2);
    expect(files[0]!.endsWith('results-1.json')).toBe(true);
    expect(files[1]!.endsWith('results-2.json')).toBe(true);

    const absoluteFiles = await resolveInputFiles(
      process.cwd(),
      join(resultsDir, 'results-*.json'),
    );
    expect(absoluteFiles).toEqual(files);

    const parsed = readJsonInputs(files);
    expect(parsed).toEqual([{ shard: 1 }, { shard: 2 }]);

    expect(() => readJsonInputs([join(resultsDir, 'bad.json')])).toThrow(
      IngestionError,
    );
    await expect(
      resolveInputFiles(dir, 'test-results/missing-*.json'),
    ).rejects.toThrow(IngestionError);
  });

  it('validates adapter registry, captures storage warnings, writes atomically, and resolves dashboard HTML template', () => {
    expect(getReportAdapter('Playwright').name).toBe('playwright');
    expect(() => getReportAdapter('cypress')).toThrow(ValidationError);

    const dir = makeTempDir('cre-cli-write-');
    const { io, warnings } = makeSilentIo(dir);
    const buildWarnings: Array<{ source: string; message: string }> = [];
    const logger = createCliStorageLogger(io, buildWarnings);

    logger.warn('Corrupt JSON skipped', { filePath: 'history/bad.json' });
    expect(warnings).toHaveLength(1);
    expect(buildWarnings).toEqual([
      { source: 'history/bad.json', message: 'Corrupt JSON skipped' },
    ]);

    const outPath = writeFileAtomic(
      join(dir, 'nested/central-report.html'),
      '<html>ok</html>',
    );
    expect(readFileSync(outPath, 'utf8')).toBe('<html>ok</html>');

    const resolvedTemplate = resolveDashboardTemplatePath(process.cwd());
    expect(resolvedTemplate.endsWith('index.html')).toBe(true);
  });
});
