#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import {
  CentralReportError,
  ValidationError,
  getErrorMessage,
} from '@org/central-report-core';
import { createDefaultCliIo, type CliIo } from './cli-utils.js';
import { runBuildCommand } from './commands/build.js';
import { runCompactCommand } from './commands/compact.js';
import { runIngestCommand } from './commands/ingest.js';
import { runValidateRulesCommand } from './commands/validate-rules.js';

export const CLI_VERSION = '0.1.0';

function parsePositiveIntOption(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ValidationError(
      `Expected positive integer option value, received "${value}".`,
    );
  }
  return parsed;
}

function collectInputOption(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/**
 * Construct the configured Commander program bound to the provided CLI I/O handlers.
 */
export function createCliProgram(io: CliIo = createDefaultCliIo()): Command {
  const program = new Command();

  program
    .name('central-report')
    .description(
      'CI-agnostic Central Report Engine aggregating multi-project test results into a standalone HTML dashboard.',
    )
    .version(CLI_VERSION)
    .configureOutput({
      writeOut: (str) => io.log(str.trimEnd()),
      writeErr: (str) => io.error(str.trimEnd()),
    });

  program
    .command('ingest')
    .description(
      'Ingest (and merge sharded) test results, redact secrets, classify failures, process media, and store history.',
    )
    .requiredOption('--project <name>', 'Project identifier')
    .requiredOption('--team <name>', 'Team identifier')
    .requiredOption(
      '--env <environment>',
      'Target execution environment (e.g., QA, SIT, UAT, PPE, STAGE, PROD, or custom)',
    )
    .requiredOption<string[]>(
      '--input <glob>',
      'Input report file path or glob (repeatable or comma-separated)',
      collectInputOption,
      [],
    )
    .option('--adapter <name>', 'Report adapter name', 'playwright')
    .option('--config <path>', 'Path to report.config.json')
    .option('--rules <path>', 'Path to classification.rules.json')
    .option('--branch <name>', 'Source Git branch name')
    .option('--commit-sha <sha>', 'Commit SHA for traceability')
    .option('--build-url <url>', 'CI pipeline run URL')
    .option(
      '--artifact-base-url <url>',
      'Base CI artifact URL for linking Playwright traces/videos in hybrid mode',
    )
    .option(
      '--media-base-dir <dir>',
      'Base directory for resolving relative failure screenshots',
    )
    .option('--no-sync', 'Skip git remote pull --rebase and push during CI tests')
    .action(
      async (opts: {
        project: string;
        team: string;
        env: string;
        input: string[];
        adapter?: string;
        config?: string;
        rules?: string;
        branch?: string;
        commitSha?: string;
        buildUrl?: string;
        artifactBaseUrl?: string;
        mediaBaseDir?: string;
        sync?: boolean;
      }) => {
        await runIngestCommand(
          {
            project: opts.project,
            team: opts.team,
            env: opts.env,
            input: opts.input,
            ...(opts.adapter !== undefined ? { adapter: opts.adapter } : {}),
            ...(opts.config !== undefined ? { config: opts.config } : {}),
            ...(opts.rules !== undefined ? { rules: opts.rules } : {}),
            ...(opts.branch !== undefined ? { branch: opts.branch } : {}),
            ...(opts.commitSha !== undefined
              ? { commitSha: opts.commitSha }
              : {}),
            ...(opts.buildUrl !== undefined ? { buildUrl: opts.buildUrl } : {}),
            ...(opts.artifactBaseUrl !== undefined
              ? { artifactBaseUrl: opts.artifactBaseUrl }
              : {}),
            ...(opts.mediaBaseDir !== undefined
              ? { mediaBaseDir: opts.mediaBaseDir }
              : {}),
            ...(opts.sync !== undefined ? { sync: opts.sync } : {}),
          },
          io,
        );
      },
    );

  program
    .command('build')
    .description(
      'Compile retained team runs into a single standalone gzipped central-report.html dashboard.',
    )
    .option(
      '-o, --output <path>',
      'Output standalone HTML file path',
      'central-report.html',
    )
    .option('--config <path>', 'Path to report.config.json')
    .option('--template <path>', 'Custom compiled single-file HTML template path')
    .option(
      '--limit <count>',
      'Maximum retained runs per team to include',
      parsePositiveIntOption,
    )
    .option('--no-sync', 'Skip git remote fetch/sync before reading history')
    .option(
      '--fail-on-budget',
      'Fail with non-zero exit code if final HTML size exceeds media.maxHtmlBytes',
    )
    .action(
      async (opts: {
        output?: string;
        config?: string;
        template?: string;
        limit?: number;
        sync?: boolean;
        failOnBudget?: boolean;
      }) => {
        await runBuildCommand(
          {
            ...(opts.output !== undefined ? { output: opts.output } : {}),
            ...(opts.config !== undefined ? { config: opts.config } : {}),
            ...(opts.template !== undefined ? { template: opts.template } : {}),
            ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
            ...(opts.sync !== undefined ? { sync: opts.sync } : {}),
            ...(opts.failOnBudget !== undefined
              ? { failOnBudget: opts.failOnBudget }
              : {}),
          },
          io,
        );
      },
    );

  program
    .command('validate-rules')
    .description(
      'Validate classification.rules.json syntax, uniqueness, regex safety, and schema integrity.',
    )
    .option('--rules <path>', 'Path to classification rules JSON file')
    .option('--config <path>', 'Path to report.config.json')
    .action((opts: { rules?: string; config?: string }) => {
      runValidateRulesCommand(
        {
          ...(opts.rules !== undefined ? { rules: opts.rules } : {}),
          ...(opts.config !== undefined ? { config: opts.config } : {}),
        },
        io,
      );
    });

  program
    .command('compact')
    .description(
      'Squash Git report-history branch commits or run SQLite VACUUM compaction.',
    )
    .option('--config <path>', 'Path to report.config.json')
    .option('--no-sync', 'Compact local repository state without pushing')
    .action(async (opts: { config?: string; sync?: boolean }) => {
      await runCompactCommand(
        {
          ...(opts.config !== undefined ? { config: opts.config } : {}),
          ...(opts.sync !== undefined ? { sync: opts.sync } : {}),
        },
        io,
      );
    });

  return program;
}

/**
 * Parse argv using the configured Commander program.
 */
export async function runCli(
  argv: readonly string[] = process.argv,
  io: CliIo = createDefaultCliIo(),
  options: { readonly exitOverride?: boolean } = {},
): Promise<Command> {
  const program = createCliProgram(io);
  if (options.exitOverride) {
    program.exitOverride();
  }
  await program.parseAsync([...argv]);
  return program;
}

function isExecutedAsCliEntrypoint(): boolean {
  const invokedPath = process.argv[1];
  if (invokedPath === undefined || invokedPath.trim().length === 0) {
    return false;
  }
  try {
    const currentFile = realpathSync(fileURLToPath(import.meta.url));
    const entryFile = realpathSync(resolve(invokedPath));
    return process.platform === 'win32'
      ? currentFile.toLowerCase() === entryFile.toLowerCase()
      : currentFile === entryFile;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const io = createDefaultCliIo();
  try {
    await runCli(process.argv, io);
  } catch (error) {
    const prefix =
      error instanceof CentralReportError ? `[${error.code}]` : '[ERROR]';
    io.error(`${prefix} ${getErrorMessage(error)}`);
    process.exitCode = 1;
  }
}

if (isExecutedAsCliEntrypoint()) {
  void main();
}
