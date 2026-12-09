import { useMemo, useState } from 'react';
import type {
  DashboardPayload,
  FailureCategory,
  GlobalDashboardSummary,
  TeamEnvironmentStream,
} from '@org/central-report-core';
import { ClassificationBadge, DiffBadge } from '../components/DiffBadge.js';
import { HealthCard } from '../components/HealthCard.js';
import { formatPercent } from '../utils/decompress.js';

export interface ExecutiveOverviewProps {
  readonly payload: DashboardPayload;
  readonly selectedEnvironment?: string;
  readonly onEnvironmentChange?: (environment: string) => void;
  readonly onSelectStream: (streamKey: string) => void;
}

const ORDERED_CATEGORIES: readonly FailureCategory[] = [
  'APP_BUG',
  'SCRIPT_ISSUE',
  'ENV_ISSUE',
  'UNKNOWN',
];

function summarizeStreams(
  streams: readonly TeamEnvironmentStream[],
): GlobalDashboardSummary {
  const projects = new Set<string>();
  const teams = new Set<string>();

  let totalTests = 0;
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let flaky = 0;

  const byCategory: Record<FailureCategory, number> = {
    SCRIPT_ISSUE: 0,
    APP_BUG: 0,
    ENV_ISSUE: 0,
    UNKNOWN: 0,
  };

  const diffCounts = {
    NEW_FAIL: 0,
    FIXED: 0,
    EXISTING_FAIL: 0,
    STABLE: 0,
  };

  for (const stream of streams) {
    projects.add(stream.project);
    teams.add(`${stream.project}::${stream.team}`);

    const summary = stream.latestRun.summary;
    totalTests += summary.total;
    passed += summary.passed;
    failed += summary.failed;
    skipped += summary.skipped;
    flaky += summary.flaky;

    byCategory.SCRIPT_ISSUE += summary.byCategory.SCRIPT_ISSUE;
    byCategory.APP_BUG += summary.byCategory.APP_BUG;
    byCategory.ENV_ISSUE += summary.byCategory.ENV_ISSUE;
    byCategory.UNKNOWN += summary.byCategory.UNKNOWN;

    diffCounts.NEW_FAIL += stream.diffCounts.NEW_FAIL;
    diffCounts.FIXED += stream.diffCounts.FIXED;
    diffCounts.EXISTING_FAIL += stream.diffCounts.EXISTING_FAIL;
    diffCounts.STABLE += stream.diffCounts.STABLE;
  }

  const executed = passed + failed + flaky;
  const passRate =
    executed === 0
      ? 100
      : Math.round(((passed + flaky) / executed) * 10_000) / 100;

  return {
    totalStreams: streams.length,
    totalProjects: projects.size,
    totalTeams: teams.size,
    totalTests,
    passed,
    failed,
    skipped,
    flaky,
    passRate,
    byCategory,
    diffCounts,
  };
}

export function ExecutiveOverview({
  payload,
  selectedEnvironment,
  onEnvironmentChange,
  onSelectStream,
}: ExecutiveOverviewProps) {
  const [internalEnv, setInternalEnv] = useState<string>('ALL');
  const [selectedProject, setSelectedProject] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [onlyFailing, setOnlyFailing] = useState<boolean>(false);
  const [warningsExpanded, setWarningsExpanded] = useState<boolean>(false);

  const activeEnv = (selectedEnvironment ?? internalEnv).toUpperCase();
  const handleEnvChange = (env: string) => {
    const normalized = env.toUpperCase();
    if (onEnvironmentChange) {
      onEnvironmentChange(normalized);
    } else {
      setInternalEnv(normalized);
    }
  };

  const envCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const stream of payload.streams) {
      const env = stream.environment.toUpperCase();
      counts.set(env, (counts.get(env) ?? 0) + 1);
    }
    return counts;
  }, [payload.streams]);

  const environmentList = useMemo(() => {
    const merged = new Set<string>(
      payload.environments.map((env) => env.toUpperCase()),
    );
    for (const stream of payload.streams) {
      merged.add(stream.environment.toUpperCase());
    }
    return Array.from(merged);
  }, [payload.environments, payload.streams]);

  const projectOptions = useMemo(() => {
    return Array.from(new Set(payload.streams.map((s) => s.project))).sort((a, b) =>
      a.localeCompare(b, 'en'),
    );
  }, [payload.streams]);

  const filteredStreams = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return payload.streams.filter((stream) => {
      if (activeEnv !== 'ALL' && stream.environment.toUpperCase() !== activeEnv) {
        return false;
      }
      if (selectedProject !== 'ALL' && stream.project !== selectedProject) {
        return false;
      }
      if (
        onlyFailing &&
        stream.latestRun.summary.failed === 0 &&
        stream.latestRun.summary.flaky === 0
      ) {
        return false;
      }
      if (query.length > 0) {
        const haystack = [
          stream.project,
          stream.team,
          stream.environment,
          stream.latestRun.branch ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }, [payload.streams, activeEnv, selectedProject, onlyFailing, searchQuery]);

  const isUnfiltered =
    activeEnv === 'ALL' &&
    selectedProject === 'ALL' &&
    !onlyFailing &&
    searchQuery.trim().length === 0;

  const activeSummary = useMemo(
    () => (isUnfiltered ? payload.globalSummary : summarizeStreams(filteredStreams)),
    [isUnfiltered, payload.globalSummary, filteredStreams],
  );

  const totalCategoryFailures = ORDERED_CATEGORIES.reduce(
    (sum, cat) => sum + activeSummary.byCategory[cat],
    0,
  );

  const clearFilters = () => {
    handleEnvChange('ALL');
    setSelectedProject('ALL');
    setSearchQuery('');
    setOnlyFailing(false);
  };

  return (
    <div className="space-y-6">
      {payload.warnings.length > 0 ? (
        <div
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
          role="region"
          aria-label="Build warnings"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-200 text-xs font-bold text-amber-900">
                !
              </span>
              <span>
                {payload.warnings.length} fault-isolated ingestion{' '}
                {payload.warnings.length === 1 ? 'warning' : 'warnings'} during dashboard build
              </span>
            </div>
            <button
              type="button"
              onClick={() => setWarningsExpanded((prev) => !prev)}
              aria-expanded={warningsExpanded}
              className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              {warningsExpanded ? 'Hide Details' : 'View Details'}
            </button>
          </div>
          {warningsExpanded ? (
            <ul className="mt-3 space-y-1.5 border-t border-amber-200 pt-2.5 text-xs">
              {payload.warnings.map((warning, idx) => (
                <li key={`${warning.source}-${idx}`} className="font-mono">
                  <strong className="font-semibold">{warning.source}:</strong>{' '}
                  {warning.message}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <section
        aria-label="Executive health KPIs"
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {isUnfiltered ? 'Global Pass Rate' : 'Filtered Pass Rate'}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-3xl font-bold tabular-nums tracking-tight ${
                activeSummary.passRate >= 95
                  ? 'text-emerald-700'
                  : activeSummary.passRate >= 80
                    ? 'text-amber-700'
                    : 'text-rose-700'
              }`}
              data-testid="kpi-pass-rate"
            >
              {formatPercent(activeSummary.passRate)}
            </span>
            <span className="text-xs text-slate-500">
              across {activeSummary.totalTests} tests
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-xs font-medium">
            <span className="text-emerald-700">{activeSummary.passed} passed</span>
            <span className="text-rose-700">{activeSummary.failed} failed</span>
            <span className="text-amber-700">{activeSummary.flaky} flaky</span>
            {activeSummary.skipped > 0 ? (
              <span className="text-slate-500">{activeSummary.skipped} skipped</span>
            ) : null}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Failure Classification
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {ORDERED_CATEGORIES.map((category) => (
              <ClassificationBadge
                key={category}
                category={category}
                count={activeSummary.byCategory[category]}
              />
            ))}
          </div>
          <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
            {totalCategoryFailures === 0 ? (
              <div className="h-full w-full bg-emerald-400" />
            ) : (
              ORDERED_CATEGORIES.map((category) => {
                const count = activeSummary.byCategory[category];
                if (count === 0) {
                  return null;
                }
                const pct = (count / totalCategoryFailures) * 100;
                const fill =
                  category === 'APP_BUG'
                    ? 'bg-rose-500'
                    : category === 'SCRIPT_ISSUE'
                      ? 'bg-violet-500'
                      : category === 'ENV_ISSUE'
                        ? 'bg-amber-500'
                        : 'bg-slate-400';
                return (
                  <div
                    key={category}
                    className={`h-full ${fill}`}
                    style={{ width: `${pct}%` }}
                  />
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Run-to-Run Diff Impact
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <DiffBadge status="NEW_FAIL" count={activeSummary.diffCounts.NEW_FAIL} />
            <DiffBadge status="FIXED" count={activeSummary.diffCounts.FIXED} />
            <DiffBadge
              status="EXISTING_FAIL"
              count={activeSummary.diffCounts.EXISTING_FAIL}
            />
            <DiffBadge status="STABLE" count={activeSummary.diffCounts.STABLE} />
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Compares each team&apos;s latest execution against its immediate prior run.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Active Coverage Scope
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <div>
              <div className="text-2xl font-bold tabular-nums text-slate-900">
                {activeSummary.totalProjects}
              </div>
              <div className="text-xs text-slate-500">Projects</div>
            </div>
            <div>
              <div className="text-2xl font-bold tabular-nums text-slate-900">
                {activeSummary.totalTeams}
              </div>
              <div className="text-xs text-slate-500">Teams</div>
            </div>
            <div>
              <div
                className="text-2xl font-bold tabular-nums text-indigo-700"
                data-testid="kpi-stream-count"
              >
                {activeSummary.totalStreams}
              </div>
              <div className="text-xs text-slate-500">Streams</div>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="Stream filters"
        className="no-print flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Environment:
          </span>
          <button
            type="button"
            onClick={() => handleEnvChange('ALL')}
            aria-pressed={activeEnv === 'ALL'}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              activeEnv === 'ALL'
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All ({payload.streams.length})
          </button>

          {environmentList.map((env) => {
            const count = envCounts.get(env) ?? 0;
            const selected = activeEnv === env;
            return (
              <button
                key={env}
                type="button"
                onClick={() => handleEnvChange(env)}
                aria-pressed={selected}
                className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                  selected
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {env} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="overview-search" className="sr-only">
              Search projects, teams, or branches
            </label>
            <input
              id="overview-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search project, team, or branch..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          <div>
            <label htmlFor="overview-project-select" className="sr-only">
              Filter by project
            </label>
            <select
              id="overview-project-select"
              value={selectedProject}
              onChange={(event) => setSelectedProject(event.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            >
              <option value="ALL">All Projects ({projectOptions.length})</option>
              {projectOptions.map((project) => (
                <option key={project} value={project}>
                  {project}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setOnlyFailing((prev) => !prev)}
            aria-pressed={onlyFailing}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              onlyFailing
                ? 'border-rose-300 bg-rose-50 text-rose-800'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {onlyFailing ? 'Showing Failing / Flaky Only' : 'Only Failing / Flaky'}
          </button>

          {!isUnfiltered ? (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
            >
              Clear Filters
            </button>
          ) : null}
        </div>
      </section>

      {filteredStreams.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-sm font-medium text-slate-700">
            No project/team streams match the active filter criteria.
          </p>
          {!isUnfiltered ? (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-3 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Reset Filters
            </button>
          ) : null}
        </div>
      ) : (
        <section
          aria-label="Project and team health cards"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {filteredStreams.map((stream) => (
            <HealthCard
              key={stream.streamKey}
              stream={stream}
              onSelectStream={onSelectStream}
            />
          ))}
        </section>
      )}
    </div>
  );
}
