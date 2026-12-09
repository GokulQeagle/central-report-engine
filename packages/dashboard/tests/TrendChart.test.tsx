// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TrendPoint } from '@org/central-report-core';
import { TrendChart } from '../src/components/TrendChart.js';

afterEach(() => {
  cleanup();
});

function makePoint(
  runId: string,
  timestamp: string,
  passRate: number,
  failed: number,
  durationMs: number,
): TrendPoint {
  const total = 10;
  return {
    runId,
    timestamp,
    passRate,
    total,
    passed: total - failed,
    failed,
    skipped: 0,
    flaky: 0,
    durationMs,
    byCategory: {
      SCRIPT_ISSUE: failed > 0 ? 1 : 0,
      APP_BUG: Math.max(0, failed - 1),
      ENV_ISSUE: 0,
      UNKNOWN: 0,
    },
  };
}

describe('TrendChart component', () => {
  it('renders an empty placeholder message when trendSeries is empty', () => {
    render(<TrendChart trendSeries={[]} />);
    expect(
      screen.getByText(/no execution trend points available/i),
    ).toBeTruthy();
  });

  it('handles a single-point zero-duration series without NaN SVG attributes', () => {
    const single = [
      makePoint('run-only', '2026-12-08T10:00:00.000Z', 100, 0, 0),
    ];

    const { container } = render(<TrendChart trendSeries={single} />);
    const circles = container.querySelectorAll('circle');
    expect(circles.length).toBeGreaterThanOrEqual(2);
    for (const circle of circles) {
      expect(circle.getAttribute('cx')).not.toBe('NaN');
      expect(circle.getAttribute('cy')).not.toBe('NaN');
    }

    const summary = screen.getByTestId('trend-active-summary');
    expect(summary.textContent).toContain('run-only');
    expect(summary.textContent).toContain('100%');
    expect(summary.textContent).toContain('0ms');
  });

  it('defaults active readout to the latest run and updates on hover and click', () => {
    const onSelectRun = vi.fn();
    const series: TrendPoint[] = [
      makePoint('run-1', '2026-12-08T08:00:00.000Z', 60, 4, 24_000),
      makePoint('run-2', '2026-12-08T09:00:00.000Z', 80, 2, 18_500),
      makePoint('run-3', '2026-12-08T10:00:00.000Z', 100, 0, 12_000),
    ];

    render(<TrendChart trendSeries={series} onSelectRun={onSelectRun} />);

    const summary = screen.getByTestId('trend-active-summary');
    expect(summary.textContent).toContain('Run #3');
    expect(summary.textContent).toContain('run-3');
    expect(summary.textContent).toContain('100%');

    const run1Button = screen.getByRole('button', {
      name: /Inspect run run-1: 60% pass rate, 4 failed/i,
    });
    fireEvent.mouseEnter(run1Button);

    expect(screen.getByTestId('trend-active-summary').textContent).toContain(
      'Run #1',
    );
    expect(screen.getByTestId('trend-active-summary').textContent).toContain(
      '60%',
    );

    fireEvent.click(run1Button);
    expect(onSelectRun).toHaveBeenCalledTimes(1);
    expect(onSelectRun).toHaveBeenCalledWith('run-1');
  });
});
