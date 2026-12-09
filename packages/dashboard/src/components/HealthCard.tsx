import type {
  DiffStatus,
  FailureCategory,
  TeamEnvironmentStream,
} from '@org/central-report-core';
import {
  formatDurationMs,
  formatPercent,
  formatTimestamp,
} from '../utils/decompress.js';
import {
  ClassificationBadge,
  DiffBadge,
  EnvironmentBadge,
} from './DiffBadge.js';

export interface HealthCardProps {
  readonly stream: TeamEnvironmentStream;
  readonly onSelectStream: (streamKey: string) => void;
  readonly selected?: boolean;
}

const ORDERED_CATEGORIES: readonly FailureCategory[] = [
  'APP_BUG',
  'SCRIPT_ISSUE',
  'ENV_ISSUE',
  'UNKNOWN',
];

const ORDERED_HIGHLIGHT_DIFFS: readonly DiffStatus[] = [
  'NEW_FAIL',
  'FIXED',
  'EXISTING_FAIL',
];

function passRateTone(passRate: number): {
  readonly barClass: string;
  readonly textClass: string;
} {
  if (passRate >= 95) {
    return { barClass: 'bg-emerald-500', textClass: 'text-emerald-700' };
  }
  if (passRate >= 80) {
    return { barClass: 'bg-amber-500', textClass: 'text-amber-700' };
  }
  return { barClass: 'bg-rose-500', textClass: 'text-rose-700' };
}

export function HealthCard({
  stream,
  onSelectStream,
  selected = false,
}: HealthCardProps) {
  const { latestRun, diffCounts, historyRuns, flakyTests } = stream;
  const { summary } = latestRun;
  const tone = passRateTone(summary.passRate);
  const retainedRunCount = 1 + historyRuns.length;

  const activeCategories = ORDERED_CATEGORIES.filter(
    (cat) => summary.byCategory[cat] > 0,
  );
  const activeDiffs = ORDERED_HIGHLIGHT_DIFFS.filter(
    (status) => diffCounts[status] > 0,
  );

  return (
    <button
      type="button"
      onClick={() => onSelectStream(stream.streamKey)}
      aria-pressed={selected}
      data-stream-key={stream.streamKey}
      className={`group flex w-full flex-col rounded-xl border bg-white p-5 text-left shadow-sm transition-all hover:border-indigo-300 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
        selected
          ? 'border-indigo-500 ring-2 ring-indigo-200'
          : 'border-slate-200'
      }`}
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-xs font-medium uppercase tracking-wider text-slate-500">
              {stream.project}
            </span>
            <EnvironmentBadge environment={stream.environment} />
          </div>
          <h3 className="mt-1 truncate text-lg font-semibold text-slate-900 group-hover:text-indigo-700">
            {stream.team}
          </h3>
        </div>

        <div className="shrink-0 text-right">
          <div
            className={`text-2xl font-bold tabular-nums tracking-tight ${tone.textClass}`}
          >
            {formatPercent(summary.passRate)}
          </div>
          <div className="text-[11px] font-medium text-slate-500">
            Pass Rate
          </div>
        </div>
      </div>

      <div
        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-valuenow={Math.round(summary.passRate)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${stream.project} ${stream.team} ${stream.environment} pass rate`}
      >
        <div
          className={`h-full rounded-full transition-all ${tone.barClass}`}
          style={{
            width: `${Math.min(100, Math.max(0, summary.passRate))}%`,
          }}
        />
      </div>

      <dl className="mt-4 grid grid-cols-4 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-center">
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Passed
          </dt>
          <dd className="text-sm font-semibold tabular-nums text-emerald-700">
            {summary.passed}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Failed
          </dt>
          <dd
            className={`text-sm font-semibold tabular-nums ${
              summary.failed > 0 ? 'text-rose-700' : 'text-slate-700'
            }`}
          >
            {summary.failed}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Flaky
          </dt>
          <dd
            className={`text-sm font-semibold tabular-nums ${
              summary.flaky > 0 ? 'text-amber-700' : 'text-slate-700'
            }`}
          >
            {summary.flaky}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Total
          </dt>
          <dd className="text-sm font-semibold tabular-nums text-slate-900">
            {summary.total}
          </dd>
        </div>
      </dl>

      <div className="mt-3 flex min-h-[26px] flex-wrap items-center gap-1.5">
        {activeCategories.length > 0 ? (
          activeCategories.map((category) => (
            <ClassificationBadge
              key={category}
              category={category}
              count={summary.byCategory[category]}
            />
          ))
        ) : (
          <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
            Zero failure buckets
          </span>
        )}
        {activeDiffs.map((diffStatus) => (
          <DiffBadge
            key={diffStatus}
            status={diffStatus}
            count={diffCounts[diffStatus]}
          />
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-2">
          <span>{formatTimestamp(latestRun.timestamp)}</span>
          <span aria-hidden="true">&middot;</span>
          <span className="tabular-nums">
            {formatDurationMs(summary.durationMs)}
          </span>
          {latestRun.branch !== undefined ? (
            <>
              <span aria-hidden="true">&middot;</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                {latestRun.branch}
              </span>
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-2 font-medium text-slate-600">
          {flakyTests.length > 0 ? (
            <span className="text-amber-700">
              {flakyTests.length} flaky tracked
            </span>
          ) : null}
          <span>
            {retainedRunCount} {retainedRunCount === 1 ? 'run' : 'runs'}
          </span>
          <span className="text-indigo-600 transition-transform group-hover:translate-x-0.5">
            &rarr;
          </span>
        </div>
      </div>
    </button>
  );
}
