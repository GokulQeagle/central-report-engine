import { useEffect, useState } from 'react';
import type { TrendPoint } from '@org/central-report-core';
import {
  formatDurationMs,
  formatPercent,
  formatTimestamp,
} from '../utils/decompress.js';

export interface TrendChartProps {
  readonly trendSeries: readonly TrendPoint[];
  readonly onSelectRun?: (runId: string) => void;
}

const CHART_WIDTH = 640;
const PASS_HEIGHT = 200;
const DURATION_HEIGHT = 150;
const PAD_LEFT = 44;
const PAD_RIGHT = 18;
const PAD_TOP = 16;
const PAD_BOTTOM = 26;

function xCoord(index: number, count: number): number {
  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  if (count <= 1) {
    return PAD_LEFT + plotWidth / 2;
  }
  return PAD_LEFT + (index / (count - 1)) * plotWidth;
}

function passRateY(passRate: number): number {
  const plotHeight = PASS_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const clamped = Math.min(100, Math.max(0, Number.isFinite(passRate) ? passRate : 0));
  return PAD_TOP + (1 - clamped / 100) * plotHeight;
}

function durationY(durationMs: number, maxDurationMs: number): number {
  const plotHeight = DURATION_HEIGHT - PAD_TOP - PAD_BOTTOM;
  if (maxDurationMs <= 0 || !Number.isFinite(durationMs) || durationMs <= 0) {
    return DURATION_HEIGHT - PAD_BOTTOM;
  }
  const ratio = Math.min(1, Math.max(0, durationMs / maxDurationMs));
  return PAD_TOP + (1 - ratio) * plotHeight;
}

function computeBarWidth(count: number): number {
  const plotWidth = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  if (count <= 1) {
    return 24;
  }
  return Math.max(6, Math.min(20, (plotWidth / count) * 0.45));
}

export function TrendChart({ trendSeries, onSelectRun }: TrendChartProps) {
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    Math.max(0, trendSeries.length - 1),
  );

  useEffect(() => {
    setActiveIndex(Math.max(0, trendSeries.length - 1));
  }, [trendSeries]);

  if (trendSeries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
        No execution trend points available for this stream yet.
      </div>
    );
  }

  const safeIndex = Math.min(Math.max(0, activeIndex), trendSeries.length - 1);
  const activePoint = trendSeries[safeIndex];

  const maxTotalTests = Math.max(
    1,
    ...trendSeries.map((pt) => Math.max(0, pt.total)),
  );
  const maxDurationMs = Math.max(
    0,
    ...trendSeries.map((pt) =>
      Number.isFinite(pt.durationMs) && pt.durationMs > 0 ? pt.durationMs : 0,
    ),
  );
  const barWidth = computeBarWidth(trendSeries.length);
  const plotHeightPass = PASS_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const baselinePassY = PASS_HEIGHT - PAD_BOTTOM;
  const baselineDurY = DURATION_HEIGHT - PAD_BOTTOM;

  const passLinePoints = trendSeries
    .map((pt, idx) => `${xCoord(idx, trendSeries.length).toFixed(1)},${passRateY(pt.passRate).toFixed(1)}`)
    .join(' ');

  const firstX = xCoord(0, trendSeries.length).toFixed(1);
  const lastX = xCoord(trendSeries.length - 1, trendSeries.length).toFixed(1);
  const passAreaPath =
    trendSeries.length > 1
      ? `M ${firstX},${baselinePassY} L ${passLinePoints
          .split(' ')
          .join(' L ')} L ${lastX},${baselinePassY} Z`
      : undefined;

  const durationLinePoints = trendSeries
    .map(
      (pt, idx) =>
        `${xCoord(idx, trendSeries.length).toFixed(1)},${durationY(pt.durationMs, maxDurationMs).toFixed(1)}`,
    )
    .join(' ');

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Pass Rate &amp; Failure Category Trend ({trendSeries.length}{' '}
              {trendSeries.length === 1 ? 'run' : 'runs'})
            </h3>
            <p className="text-xs text-slate-500">
              Hover or focus any execution point to inspect metrics across both charts.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-3 rounded-sm bg-indigo-600" aria-hidden="true" />
              Pass Rate %
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
              App Bug
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-violet-500" aria-hidden="true" />
              Script Issue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
              Env Issue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-500" aria-hidden="true" />
              Unknown
            </span>
          </div>
        </div>

        <div className="mt-3 overflow-x-auto">
          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${PASS_HEIGHT}`}
            className="h-52 w-full min-w-[420px]"
            role="img"
            aria-label="Pass rate percentage and categorized failures trend chart"
          >
            {[0, 50, 100].map((tick) => {
              const y = passRateY(tick);
              return (
                <g key={tick}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={CHART_WIDTH - PAD_RIGHT}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={tick === 0 ? undefined : '4 4'}
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize={10}
                    fill="#64748b"
                  >
                    {tick}%
                  </text>
                </g>
              );
            })}

            {passAreaPath !== undefined ? (
              <path d={passAreaPath} fill="#4f46e5" fillOpacity={0.08} />
            ) : null}

            {trendSeries.map((pt, idx) => {
              const cx = xCoord(idx, trendSeries.length);
              const barX = cx - barWidth / 2;
              const segments: Array<{ key: string; count: number; fill: string }> = [
                { key: 'APP_BUG', count: pt.byCategory.APP_BUG, fill: '#f43f5e' },
                {
                  key: 'SCRIPT_ISSUE',
                  count: pt.byCategory.SCRIPT_ISSUE,
                  fill: '#8b5cf6',
                },
                { key: 'ENV_ISSUE', count: pt.byCategory.ENV_ISSUE, fill: '#f59e0b' },
                { key: 'UNKNOWN', count: pt.byCategory.UNKNOWN, fill: '#64748b' },
              ];
              let currentTopY = baselinePassY;

              return (
                <g key={`${pt.runId}-bars`}>
                  {segments.map((seg) => {
                    if (seg.count <= 0) {
                      return null;
                    }
                    const segHeight = Math.max(
                      3,
                      (seg.count / maxTotalTests) * plotHeightPass,
                    );
                    currentTopY -= segHeight;
                    return (
                      <rect
                        key={seg.key}
                        x={barX}
                        y={Math.max(PAD_TOP, currentTopY)}
                        width={barWidth}
                        height={segHeight}
                        fill={seg.fill}
                        fillOpacity={idx === safeIndex ? 0.85 : 0.45}
                        rx={2}
                      />
                    );
                  })}
                </g>
              );
            })}

            {trendSeries.length > 1 ? (
              <polyline
                fill="none"
                stroke="#4f46e5"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={passLinePoints}
              />
            ) : null}

            {trendSeries.map((pt, idx) => {
              const cx = xCoord(idx, trendSeries.length);
              const cy = passRateY(pt.passRate);
              const isSelected = idx === safeIndex;
              return (
                <g key={pt.runId}>
                  {isSelected ? (
                    <line
                      x1={cx}
                      y1={PAD_TOP}
                      x2={cx}
                      y2={baselinePassY}
                      stroke="#6366f1"
                      strokeDasharray="3 3"
                      strokeWidth={1}
                    />
                  ) : null}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 5.5 : 3.5}
                    fill={isSelected ? '#4f46e5' : '#ffffff'}
                    stroke="#4f46e5"
                    strokeWidth={2}
                  />
                  <rect
                    x={cx - 14}
                    y={PAD_TOP}
                    width={28}
                    height={plotHeightPass}
                    fill="transparent"
                    className="cursor-pointer"
                    tabIndex={0}
                    role="button"
                    aria-label={`Inspect run ${pt.runId}: ${formatPercent(pt.passRate)} pass rate, ${pt.failed} failed`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onFocus={() => setActiveIndex(idx)}
                    onClick={() => {
                      setActiveIndex(idx);
                      onSelectRun?.(pt.runId);
                    }}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Execution Duration Trend
            </h4>
            <span className="text-xs text-slate-500">
              Peak: {formatDurationMs(maxDurationMs)}
            </span>
          </div>

          <div className="mt-2 overflow-x-auto">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${DURATION_HEIGHT}`}
              className="h-36 w-full min-w-[420px]"
              role="img"
              aria-label="Execution duration trend chart"
            >
              {[0, maxDurationMs / 2, maxDurationMs].map((tickVal, i) => {
                const y = durationY(tickVal, maxDurationMs);
                if (i === 1 && maxDurationMs === 0) {
                  return null;
                }
                return (
                  <g key={i}>
                    <line
                      x1={PAD_LEFT}
                      y1={y}
                      x2={CHART_WIDTH - PAD_RIGHT}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray={i === 0 ? undefined : '4 4'}
                      strokeWidth={1}
                    />
                    <text
                      x={PAD_LEFT - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize={10}
                      fill="#64748b"
                    >
                      {formatDurationMs(tickVal)}
                    </text>
                  </g>
                );
              })}

              {trendSeries.length > 1 ? (
                <polyline
                  fill="none"
                  stroke="#0ea5e9"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={durationLinePoints}
                />
              ) : null}

              {trendSeries.map((pt, idx) => {
                const cx = xCoord(idx, trendSeries.length);
                const cy = durationY(pt.durationMs, maxDurationMs);
                const isSelected = idx === safeIndex;
                return (
                  <circle
                    key={`${pt.runId}-dur`}
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 5 : 3}
                    fill={isSelected ? '#0284c7' : '#ffffff'}
                    stroke="#0284c7"
                    strokeWidth={2}
                    className="cursor-pointer"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      setActiveIndex(idx);
                      onSelectRun?.(pt.runId);
                    }}
                  />
                );
              })}
              <line
                x1={PAD_LEFT}
                y1={baselineDurY}
                x2={CHART_WIDTH - PAD_RIGHT}
                y2={baselineDurY}
                stroke="#cbd5e1"
                strokeWidth={1}
              />
            </svg>
          </div>
        </div>

        {activePoint !== undefined ? (
          <div
            className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs"
            data-testid="trend-active-summary"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-indigo-950">
                Run #{safeIndex + 1}
              </span>
              <span className="font-mono text-[11px] text-indigo-800">
                {activePoint.runId}
              </span>
              <span className="text-slate-500">&middot;</span>
              <span className="text-slate-700">
                {formatTimestamp(activePoint.timestamp)}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-medium">
              <span className="text-indigo-700">
                Pass Rate: {formatPercent(activePoint.passRate)}
              </span>
              <span className="text-emerald-700">
                Passed: {activePoint.passed}
              </span>
              <span className="text-rose-700">
                Failed: {activePoint.failed}
              </span>
              <span className="text-amber-700">
                Flaky: {activePoint.flaky}
              </span>
              <span className="text-slate-700">
                Duration: {formatDurationMs(activePoint.durationMs)}
              </span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
