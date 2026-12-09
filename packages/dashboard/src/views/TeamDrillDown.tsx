import { useMemo, useState } from 'react';
import type {
  CanonicalTestResult,
  FailureCategory,
  TeamEnvironmentStream,
} from '@org/central-report-core';
import {
  ClassificationBadge,
  DiffBadge,
  EnvironmentBadge,
  TestStatusBadge,
} from '../components/DiffBadge.js';
import { FailureModal } from '../components/FailureModal.js';
import { TrendChart } from '../components/TrendChart.js';
import {
  formatDurationMs,
  formatPercent,
  formatTimestamp,
  sanitizeHttpUrl,
} from '../utils/decompress.js';

export type QuickDiffFilter =
  | 'ALL'
  | 'NEW_FAIL'
  | 'FIXED'
  | 'EXISTING_FAIL'
  | 'NEEDS_TRIAGE';

export interface TeamDrillDownProps {
  readonly stream: TeamEnvironmentStream;
  readonly siblingStreams?: readonly TeamEnvironmentStream[];
  readonly onBack: () => void;
  readonly onSelectStream?: (streamKey: string) => void;
}

export function TeamDrillDown({
  stream,
  siblingStreams,
  onBack,
  onSelectStream,
}: TeamDrillDownProps) {
  const [quickFilter, setQuickFilter] = useState<QuickDiffFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | FailureCategory>(
    'ALL',
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [inspectedTestId, setInspectedTestId] = useState<string | null>(null);

  const { latestRun, diffCounts, historyRuns, flakyTests, trendSeries } = stream;
  const safeBuildUrl = sanitizeHttpUrl(latestRun.buildUrl);

  const testById = useMemo(() => {
    const map = new Map<string, CanonicalTestResult>();
    for (const test of latestRun.tests) {
      map.set(test.testId, test);
    }
    return map;
  }, [latestRun.tests]);

  const needsTriageCount = useMemo(
    () =>
      latestRun.tests.filter(
        (test) => test.status === 'FAILED' || test.status === 'FLAKY',
      ).length,
    [latestRun.tests],
  );

  const filteredTests = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return latestRun.tests.filter((test) => {
      if (quickFilter === 'NEW_FAIL' && test.diffStatus !== 'NEW_FAIL') {
        return false;
      }
      if (quickFilter === 'FIXED' && test.diffStatus !== 'FIXED') {
        return false;
      }
      if (
        quickFilter === 'EXISTING_FAIL' &&
        test.diffStatus !== 'EXISTING_FAIL'
      ) {
        return false;
      }
      if (
        quickFilter === 'NEEDS_TRIAGE' &&
        test.status !== 'FAILED' &&
        test.status !== 'FLAKY'
      ) {
        return false;
      }

      if (categoryFilter !== 'ALL') {
        if (test.failure?.category !== categoryFilter) {
          return false;
        }
      }

      if (query.length > 0) {
        const haystack = [
          test.title,
          test.suite,
          test.filePath,
          test.failure?.matchedRuleId ?? '',
          test.failure?.rawError ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }, [latestRun.tests, quickFilter, categoryFilter, searchQuery]);

  const triageCandidates = useMemo(() => {
    const failing = filteredTests.filter((t) => t.failure !== undefined);
    return failing.length > 0 ? failing : filteredTests;
  }, [filteredTests]);

  const inspectedIndex =
    inspectedTestId === null
      ? -1
      : triageCandidates.findIndex((t) => t.testId === inspectedTestId);

  const inspectedTest =
    inspectedTestId === null
      ? null
      : (testById.get(inspectedTestId) ?? null);

  const timelineEntries = useMemo(() => {
    return [
      {
        runId: latestRun.runId,
        timestamp: latestRun.timestamp,
        passRate: latestRun.summary.passRate,
        passed: latestRun.summary.passed,
        failed: latestRun.summary.failed,
        flaky: latestRun.summary.flaky,
        durationMs: latestRun.summary.durationMs,
        branch: latestRun.branch,
        isLatest: true,
      },
      ...historyRuns.map((run) => ({
        runId: run.runId,
        timestamp: run.timestamp,
        passRate: run.summary.passRate,
        passed: run.summary.passed,
        failed: run.summary.failed,
        flaky: run.summary.flaky,
        durationMs: run.summary.durationMs,
        branch: run.branch,
        isLatest: false,
      })),
    ];
  }, [latestRun, historyRuns]);

  const quickFilterButtons: ReadonlyArray<{
    readonly id: QuickDiffFilter;
    readonly label: string;
    readonly count: number;
  }> = [
    { id: 'ALL', label: 'All Tests', count: latestRun.tests.length },
    { id: 'NEEDS_TRIAGE', label: 'Failed & Flaky', count: needsTriageCount },
    { id: 'NEW_FAIL', label: 'New Failures', count: diffCounts.NEW_FAIL },
    { id: 'FIXED', label: 'Fixed', count: diffCounts.FIXED },
    {
      id: 'EXISTING_FAIL',
      label: 'Existing Failures',
      count: diffCounts.EXISTING_FAIL,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="no-print inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <span aria-hidden="true">&larr;</span>
            <span>Back to Overview</span>
          </button>

          {siblingStreams !== undefined &&
          siblingStreams.length > 1 &&
          onSelectStream !== undefined ? (
            <div className="no-print flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Switch Env:
              </span>
              {siblingStreams.map((sibling) => {
                const isCurrent = sibling.streamKey === stream.streamKey;
                return (
                  <button
                    key={sibling.streamKey}
                    type="button"
                    aria-pressed={isCurrent}
                    onClick={() => onSelectStream(sibling.streamKey)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      isCurrent
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {sibling.environment}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {stream.project}
              </span>
              <EnvironmentBadge environment={stream.environment} size="md" />
              {latestRun.branch !== undefined ? (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                  {latestRun.branch}
                </span>
              ) : null}
              {latestRun.commitSha !== undefined ? (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                  {latestRun.commitSha.slice(0, 7)}
                </span>
              ) : null}
            </div>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              {stream.team}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Latest Run <span className="font-mono">{latestRun.runId}</span> &middot;{' '}
              {formatTimestamp(latestRun.timestamp)} &middot; Duration{' '}
              {formatDurationMs(latestRun.summary.durationMs)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {safeBuildUrl !== undefined ? (
              <a
                href={safeBuildUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="no-print rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
              >
                Open CI Build &nearr;
              </a>
            ) : null}
            <div className="text-right">
              <div
                className={`text-3xl font-bold tabular-nums ${
                  latestRun.summary.passRate >= 95
                    ? 'text-emerald-700'
                    : latestRun.summary.passRate >= 80
                      ? 'text-amber-700'
                      : 'text-rose-700'
                }`}
              >
                {formatPercent(latestRun.summary.passRate)}
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                {latestRun.summary.passed}/{latestRun.summary.total} passed
              </div>
            </div>
          </div>
        </div>
      </div>

      <TrendChart trendSeries={trendSeries} />

      <section
        aria-label="Retained execution history timeline"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">
            Execution History Timeline ({timelineEntries.length} retained{' '}
            {timelineEntries.length === 1 ? 'run' : 'runs'})
          </h3>
          <span className="text-xs text-slate-500">
            Newest &rarr; Oldest across Tier 1 &amp; Tier 2 history
          </span>
        </div>

        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {timelineEntries.map((entry) => {
            const toneClass =
              entry.failed > 0
                ? 'border-rose-200 bg-rose-50/70'
                : entry.flaky > 0
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-emerald-200 bg-emerald-50/70';

            return (
              <div
                key={entry.runId}
                data-testid="timeline-run-card"
                className={`min-w-[164px] shrink-0 rounded-lg border p-2.5 text-xs ${toneClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatPercent(entry.passRate)}
                  </span>
                  {entry.isLatest ? (
                    <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                      Latest
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-500">
                      {formatDurationMs(entry.durationMs)}
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate font-mono text-[10px] text-slate-600">
                  {entry.runId}
                </div>
                <div className="mt-1.5 flex items-center gap-2 text-[11px] font-medium">
                  <span className="text-emerald-700">{entry.passed}P</span>
                  <span className="text-rose-700">{entry.failed}F</span>
                  {entry.flaky > 0 ? (
                    <span className="text-amber-700">{entry.flaky}FL</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {flakyTests.length > 0 ? (
        <section
          aria-label="Flaky test watchlist"
          className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Flaky Test Watchlist ({flakyTests.length})
            </h3>
            <span className="text-xs text-slate-500">
              Ranked by status flip &amp; retry rate across retained history
            </span>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2 pr-4">Test</th>
                  <th className="py-2 pr-4">Suite &amp; File</th>
                  <th className="py-2 text-right">Flakiness Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {flakyTests.map((flaky) => {
                  const inspectable = testById.get(flaky.testId);
                  return (
                    <tr key={flaky.testId} className="hover:bg-amber-50/40">
                      <td className="py-2 pr-4 font-medium text-slate-900">
                        {inspectable !== undefined ? (
                          <button
                            type="button"
                            onClick={() => setInspectedTestId(flaky.testId)}
                            className="text-left text-indigo-700 hover:underline"
                          >
                            {flaky.title}
                          </button>
                        ) : (
                          flaky.title
                        )}
                      </td>
                      <td className="py-2 pr-4 text-slate-600">
                        {flaky.suite ? `${flaky.suite} · ` : ''}
                        <span className="font-mono text-[11px]">
                          {flaky.filePath}
                        </span>
                      </td>
                      <td className="py-2 text-right">
                        <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-semibold tabular-nums text-amber-800">
                          {formatPercent(flaky.flakinessRate)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section
        aria-label="Latest run test cases and run-to-run diff"
        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Latest Execution Cases ({filteredTests.length} shown /{' '}
            {latestRun.tests.length} total)
          </h3>

          <div className="no-print flex flex-wrap items-center gap-2">
            {quickFilterButtons.map((btn) => {
              const active = quickFilter === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setQuickFilter(btn.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {btn.label} ({btn.count})
                </button>
              );
            })}
          </div>
        </div>

        <div className="no-print mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="drilldown-test-search" className="sr-only">
              Search test cases
            </label>
            <input
              id="drilldown-test-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search test title, suite, file, rule ID, or error..."
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          <div>
            <label htmlFor="drilldown-category-select" className="sr-only">
              Filter by failure category
            </label>
            <select
              id="drilldown-category-select"
              value={categoryFilter}
              onChange={(event) =>
                setCategoryFilter(
                  event.target.value as 'ALL' | FailureCategory,
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            >
              <option value="ALL">All Categories</option>
              <option value="APP_BUG">App Bug</option>
              <option value="SCRIPT_ISSUE">Script Issue</option>
              <option value="ENV_ISSUE">Env Issue</option>
              <option value="UNKNOWN">Unknown</option>
            </select>
          </div>
        </div>

        {filteredTests.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
            No test results match the selected diff or search filter.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Diff</th>
                  <th className="py-2 pr-4">Test Case</th>
                  <th className="py-2 pr-4">Classification / Summary</th>
                  <th className="py-2 pr-3 text-right">Flakiness</th>
                  <th className="py-2 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTests.map((test) => {
                  const hasFailure = test.failure !== undefined;
                  return (
                    <tr
                      key={test.testId}
                      data-testid={`test-row-${test.testId}`}
                      onClick={() => setInspectedTestId(test.testId)}
                      className={`cursor-pointer transition-colors ${
                        hasFailure
                          ? 'bg-rose-50/20 hover:bg-rose-50/60'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        <TestStatusBadge
                          status={test.status}
                          retryCount={test.retryCount}
                        />
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3">
                        {test.diffStatus !== undefined ? (
                          <DiffBadge status={test.diffStatus} />
                        ) : (
                          <span className="text-slate-400">&mdash;</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setInspectedTestId(test.testId);
                          }}
                          className="text-left font-medium text-slate-900 hover:text-indigo-700 hover:underline"
                        >
                          {test.title}
                        </button>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                          {test.suite ? `${test.suite} · ` : ''}
                          {test.filePath}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4">
                        {test.failure !== undefined ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <ClassificationBadge
                                category={test.failure.category}
                              />
                              <span className="font-mono text-[11px] text-slate-600">
                                {test.failure.matchedRuleId}
                              </span>
                            </div>
                            <div className="line-clamp-1 text-slate-700">
                              {test.failure.summary}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Healthy</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right tabular-nums text-slate-600">
                        {test.flakinessRate !== undefined &&
                        test.flakinessRate > 0
                          ? formatPercent(test.flakinessRate)
                          : '0%'}
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right font-mono tabular-nums text-slate-600">
                        {formatDurationMs(test.durationMs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <FailureModal
        test={inspectedTest}
        {...(latestRun.buildUrl !== undefined
          ? { runBuildUrl: latestRun.buildUrl }
          : {})}
        onClose={() => setInspectedTestId(null)}
        {...(inspectedIndex > 0
          ? {
              onPrevious: () => {
                const prev = triageCandidates[inspectedIndex - 1];
                if (prev !== undefined) {
                  setInspectedTestId(prev.testId);
                }
              },
            }
          : {})}
        {...(inspectedIndex !== -1 &&
        inspectedIndex < triageCandidates.length - 1
          ? {
              onNext: () => {
                const next = triageCandidates[inspectedIndex + 1];
                if (next !== undefined) {
                  setInspectedTestId(next.testId);
                }
              },
            }
          : {})}
        {...(inspectedIndex !== -1
          ? {
              positionLabel: `${inspectedIndex + 1} of ${triageCandidates.length}`,
            }
          : {})}
      />
    </div>
  );
}
