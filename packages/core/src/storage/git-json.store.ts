import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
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
  sortRunsOldestFirst,
  type StorageLogger,
} from './store.utils.js';

const execFileAsync = promisify(execFile);

export interface GitCommandResult {
  readonly stdout: string;
  readonly stderr: string;
}

export type GitRunner = (
  args: readonly string[],
  cwd: string,
) => Promise<GitCommandResult>;

export interface GitJsonStoreOptions {
  readonly repoPath?: string;
  readonly branch?: string;
  readonly historyDir?: string;
  readonly remote?: string;
  readonly maxRetries?: number;
  readonly baseBackoffMs?: number;
  readonly syncWithRemote?: boolean;
  readonly authorName?: string;
  readonly authorEmail?: string;
  readonly logger?: StorageLogger;
  readonly gitRunner?: GitRunner;
}

async function defaultGitRunner(
  args: readonly string[],
  cwd: string,
): Promise<GitCommandResult> {
  const result = await execFileAsync('git', [...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function toPosixRelative(fromDir: string, targetPath: string): string {
  return path.relative(fromDir, targetPath).split(path.sep).join('/');
}

/**
 * Concurrency-safe Git-backed JSON store writing isolated immutable run files at:
 * history/<project>/<team>/<runId>.json
 */
export class GitJsonHistoryStore implements IHistoryStore {
  private readonly repoPath: string;
  private readonly branch: string;
  private readonly historyDir: string;
  private readonly remote: string;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly syncWithRemoteSetting: boolean | undefined;
  private readonly authorName: string;
  private readonly authorEmail: string;
  private readonly logger: StorageLogger | undefined;
  private readonly runGit: GitRunner;

  constructor(options: GitJsonStoreOptions = {}) {
    this.repoPath = path.resolve(options.repoPath ?? '.');
    this.branch = options.branch ?? 'report-history';
    this.historyDir = assertSafeStorageSegment(
      options.historyDir ?? 'history',
      'historyDir',
    );
    this.remote = options.remote ?? 'origin';
    this.maxRetries = Math.max(1, options.maxRetries ?? 3);
    this.baseBackoffMs = Math.max(0, options.baseBackoffMs ?? 500);
    this.syncWithRemoteSetting = options.syncWithRemote;
    this.authorName = options.authorName ?? 'Central Report Engine';
    this.authorEmail = options.authorEmail ?? 'central-report@ci.local';
    this.logger = options.logger;
    this.runGit = options.gitRunner ?? defaultGitRunner;
  }

  private get historyRoot(): string {
    return path.resolve(this.repoPath, this.historyDir);
  }

  private resolveSafeRunPath(
    project: string,
    team: string,
    runId: string,
  ): string {
    const safeProject = assertSafeStorageSegment(project, 'project');
    const safeTeam = assertSafeStorageSegment(team, 'team');
    const safeRunId = assertSafeStorageSegment(runId, 'runId');
    const targetPath = path.resolve(
      this.historyRoot,
      safeProject,
      safeTeam,
      `${safeRunId}.json`,
    );
    const rootPrefix = `${this.historyRoot}${path.sep}`;
    if (!targetPath.startsWith(rootPrefix)) {
      throw new StorageConcurrencyError(
        `Resolved storage path escaped history root for ${safeProject}/${safeTeam}/${safeRunId}`,
        { attempts: 0, backend: 'git-json' },
      );
    }
    return targetPath;
  }

  private async git(args: readonly string[]): Promise<GitCommandResult> {
    return this.runGit(args, this.repoPath);
  }

  private async hasCommit(): Promise<boolean> {
    try {
      await this.git(['rev-parse', '--verify', 'HEAD']);
      return true;
    } catch {
      return false;
    }
  }

  private async shouldSyncRemote(): Promise<boolean> {
    if (this.syncWithRemoteSetting !== undefined) {
      return this.syncWithRemoteSetting;
    }
    try {
      await this.git(['remote', 'get-url', this.remote]);
      return true;
    } catch {
      return false;
    }
  }

  private async ensureBranchReady(syncRemote: boolean): Promise<void> {
    let currentBranch = '';
    try {
      const res = await this.git(['symbolic-ref', '--short', 'HEAD']);
      currentBranch = res.stdout.trim();
    } catch {
      currentBranch = '';
    }

    if (currentBranch === this.branch) {
      return;
    }

    const localBranchExists = await this.branchExistsLocally(this.branch);
    if (localBranchExists) {
      await this.git(['checkout', this.branch]);
      return;
    }

    if (syncRemote) {
      try {
        await this.git(['fetch', this.remote, this.branch]);
        await this.git([
          'checkout',
          '-b',
          this.branch,
          '--track',
          `${this.remote}/${this.branch}`,
        ]);
        return;
      } catch {
        // Remote branch does not exist yet; fall back to orphan branch creation.
      }
    }

    await this.git(['checkout', '--orphan', this.branch]);
  }

  private async branchExistsLocally(branchName: string): Promise<boolean> {
    try {
      await this.git(['show-ref', '--verify', `refs/heads/${branchName}`]);
      return true;
    } catch {
      return false;
    }
  }

  private async commitWithAuthor(
    message: string,
    extraArgs: readonly string[] = [],
  ): Promise<void> {
    await this.git([
      '-c',
      `user.name=${this.authorName}`,
      '-c',
      `user.email=${this.authorEmail}`,
      'commit',
      '-m',
      message,
      ...extraArgs,
    ]);
  }

  private async abortRebaseQuietly(): Promise<void> {
    try {
      await this.git(['rebase', '--abort']);
    } catch {
      // Not mid-rebase; ignore cleanly.
    }
  }

  private async pushWithRebaseRetry(
    context: Record<string, unknown>,
    forceWithLease = false,
  ): Promise<void> {
    const pushArgs = forceWithLease
      ? ['push', '--force-with-lease', '-u', this.remote, this.branch]
      : ['push', '-u', this.remote, this.branch];

    try {
      await this.git(pushArgs);
      return;
    } catch (initialError) {
      let lastError: unknown = initialError;

      for (let attempt = 1; attempt <= this.maxRetries; attempt += 1) {
        const jitterMs = Math.floor(Math.random() * 50);
        const delayMs = computeRetryDelayMs(
          attempt,
          this.baseBackoffMs,
          jitterMs,
        );
        await sleepMs(delayMs);

        try {
          await this.git(['pull', '--rebase', this.remote, this.branch]);
          await this.git(pushArgs);
          return;
        } catch (retryError) {
          lastError = retryError;
          await this.abortRebaseQuietly();
          emitStorageWarning(this.logger, 'Git storage push retry failed', {
            attempt,
            maxRetries: this.maxRetries,
            error: getErrorMessage(retryError),
            ...context,
          });
        }
      }

      throw new StorageConcurrencyError(
        `Git push failed after ${this.maxRetries} rebase retries: ${getErrorMessage(lastError)}`,
        {
          attempts: this.maxRetries,
          backend: 'git-json',
          cause: lastError,
          context,
        },
      );
    }
  }

  private async readTeamRunFiles(
    project: string,
    team: string,
  ): Promise<Array<{ filePath: string; run: CanonicalRun }>> {
    const safeProject = assertSafeStorageSegment(project, 'project');
    const safeTeam = assertSafeStorageSegment(team, 'team');
    const teamDir = path.resolve(this.historyRoot, safeProject, safeTeam);

    let entries: string[];
    try {
      entries = await readdir(teamDir);
    } catch (error) {
      const nodeErr = error as NodeJS.ErrnoException;
      if (nodeErr.code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const loaded: Array<{ filePath: string; run: CanonicalRun }> = [];
    for (const fileName of entries.sort()) {
      if (!fileName.endsWith('.json') || fileName.startsWith('.tmp-')) {
        continue;
      }
      const fullPath = path.resolve(teamDir, fileName);
      try {
        const rawJson = await readFile(fullPath, 'utf8');
        const parsed = safeParseCanonicalRunJson(rawJson);
        if (!parsed.ok) {
          emitStorageWarning(
            this.logger,
            'Skipping corrupt or invalid run file during build/read',
            {
              filePath: fullPath,
              project: safeProject,
              team: safeTeam,
              reason: parsed.error.message,
            },
          );
          continue;
        }
        loaded.push({ filePath: fullPath, run: parsed.value });
      } catch (cause) {
        emitStorageWarning(
          this.logger,
          'Skipping unreadable run file during build/read',
          {
            filePath: fullPath,
            project: safeProject,
            team: safeTeam,
            reason: getErrorMessage(cause),
          },
        );
      }
    }

    return loaded;
  }

  async saveRun(run: CanonicalRun): Promise<void> {
    const validated = parseCanonicalRun(run);
    const syncRemote = await this.shouldSyncRemote();
    await this.ensureBranchReady(syncRemote);

    const targetPath = this.resolveSafeRunPath(
      validated.project,
      validated.team,
      validated.runId,
    );
    const teamDir = path.dirname(targetPath);
    await mkdir(teamDir, { recursive: true });

    const tempPath = path.resolve(
      teamDir,
      `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`,
    );
    await writeFile(tempPath, `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
    await rename(tempPath, targetPath);

    const relativeFile = toPosixRelative(this.repoPath, targetPath);
    await this.git(['add', '--', relativeFile]);
    await this.commitWithAuthor(
      `chore(report): ingest ${validated.project}/${validated.team} ${validated.runId}`,
      ['--', relativeFile],
    );

    if (syncRemote) {
      await this.pushWithRebaseRetry({
        project: validated.project,
        team: validated.team,
        runId: validated.runId,
        branch: this.branch,
      });
    }
  }

  async getTeamRuns(
    project: string,
    team: string,
    limit: number,
  ): Promise<CanonicalRun[]> {
    const safeLimit = assertNonNegativeInteger(limit, 'limit');
    const safeProject = assertSafeStorageSegment(project, 'project');
    const safeTeam = assertSafeStorageSegment(team, 'team');

    if (safeLimit === 0) {
      return [];
    }

    const entries = await this.readTeamRunFiles(safeProject, safeTeam);
    return sortRunsNewestFirst(entries.map((entry) => entry.run)).slice(
      0,
      safeLimit,
    );
  }

  async getAllRuns(limitPerTeam: number): Promise<CanonicalRun[]> {
    const safeLimit = assertNonNegativeInteger(limitPerTeam, 'limitPerTeam');
    if (safeLimit === 0) {
      return [];
    }

    let projectEntries: Array<{ name: string; isDirectory: () => boolean }>;
    try {
      projectEntries = await readdir(this.historyRoot, { withFileTypes: true });
    } catch (error) {
      const nodeErr = error as NodeJS.ErrnoException;
      if (nodeErr.code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const allValidRuns: CanonicalRun[] = [];
    for (const projEntry of projectEntries) {
      if (!projEntry.isDirectory()) {
        continue;
      }
      const projectDir = path.resolve(this.historyRoot, projEntry.name);
      const teamEntries = await readdir(projectDir, { withFileTypes: true });
      for (const teamEntry of teamEntries) {
        if (!teamEntry.isDirectory()) {
          continue;
        }
        const loaded = await this.readTeamRunFiles(
          projEntry.name,
          teamEntry.name,
        );
        for (const item of loaded) {
          allValidRuns.push(item.run);
        }
      }
    }

    return groupAndLimitAllRuns(allValidRuns, safeLimit);
  }

  async pruneTeamRuns(
    project: string,
    team: string,
    maxRuns: number,
  ): Promise<number> {
    const safeMaxRuns = assertNonNegativeInteger(maxRuns, 'maxRuns');
    const safeProject = assertSafeStorageSegment(project, 'project');
    const safeTeam = assertSafeStorageSegment(team, 'team');
    const syncRemote = await this.shouldSyncRemote();
    await this.ensureBranchReady(syncRemote);

    const entries = await this.readTeamRunFiles(safeProject, safeTeam);
    if (entries.length <= safeMaxRuns) {
      return 0;
    }

    const fileByRunId = new Map<string, string>();
    for (const entry of entries) {
      fileByRunId.set(entry.run.runId, entry.filePath);
    }

    const oldestFirst = sortRunsOldestFirst(entries.map((e) => e.run));
    const pruneCount = oldestFirst.length - safeMaxRuns;
    const toDelete = oldestFirst.slice(0, pruneCount);

    let removedCount = 0;
    for (const run of toDelete) {
      const filePath = fileByRunId.get(run.runId);
      if (filePath !== undefined) {
        await rm(filePath, { force: true });
        removedCount += 1;
      }
    }

    if (removedCount > 0) {
      const teamRelDir = toPosixRelative(
        this.repoPath,
        path.resolve(this.historyRoot, safeProject, safeTeam),
      );
      await this.git(['add', '-A', '--', teamRelDir]);
      const status = await this.git(['status', '--porcelain', '--', teamRelDir]);
      if (status.stdout.trim().length > 0) {
        await this.commitWithAuthor(
          `chore(report): prune ${removedCount} old run(s) for ${safeProject}/${safeTeam}`,
          ['--', teamRelDir],
        );
        if (syncRemote) {
          await this.pushWithRebaseRetry({
            project: safeProject,
            team: safeTeam,
            operation: 'prune',
            branch: this.branch,
          });
        }
      }
    }

    return removedCount;
  }

  async compact(): Promise<void> {
    const syncRemote = await this.shouldSyncRemote();
    await this.ensureBranchReady(syncRemote);

    if (syncRemote) {
      try {
        await this.git(['pull', '--rebase', this.remote, this.branch]);
      } catch (pullError) {
        await this.abortRebaseQuietly();
        // If remote branch doesn't exist yet, ignore; otherwise propagate.
        const remoteExists = await this.remoteBranchExists();
        if (remoteExists) {
          throw new StorageConcurrencyError(
            `Failed to sync before compact: ${getErrorMessage(pullError)}`,
            {
              attempts: 1,
              backend: 'git-json',
              cause: pullError,
              context: { branch: this.branch, operation: 'compact' },
            },
          );
        }
      }
    }

    if (!(await this.hasCommit())) {
      return;
    }

    const treeResult = await this.git(['rev-parse', 'HEAD^{tree}']);
    const treeSha = treeResult.stdout.trim();
    const commitTreeResult = await this.git([
      '-c',
      `user.name=${this.authorName}`,
      '-c',
      `user.email=${this.authorEmail}`,
      'commit-tree',
      treeSha,
      '-m',
      `chore(report): compact ${this.branch} history`,
    ]);
    const squashedSha = commitTreeResult.stdout.trim();

    await this.git(['reset', '--hard', squashedSha]);
    await this.git(['reflog', 'expire', '--expire=now', '--all']);
    await this.git(['prune', '--expire=now']);

    if (syncRemote) {
      await this.pushWithRebaseRetry(
        { branch: this.branch, operation: 'compact' },
        true,
      );
    }
  }

  private async remoteBranchExists(): Promise<boolean> {
    try {
      const res = await this.git([
        'ls-remote',
        '--heads',
        this.remote,
        this.branch,
      ]);
      return res.stdout.trim().length > 0;
    } catch {
      return false;
    }
  }
}
