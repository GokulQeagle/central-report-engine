// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeamEnvironmentStream } from '@org/central-report-core';
import {
  ClassificationBadge,
  DiffBadge,
  EnvironmentBadge,
  TestStatusBadge,
} from '../src/components/DiffBadge.js';
import { HealthCard } from '../src/components/HealthCard.js';

afterEach(() => {
  cleanup();
});

function makeStream(
  overrides: Partial<TeamEnvironmentStream> = {},
): TeamEnvironmentStream {
  return {
    streamKey: 'checkout::payments::QA',
    project: 'checkout',
    team: 'payments',
    environment: 'QA',
    latestRun: {
      runId: '2026-12-08T12-00-00-000Z-run2',
      project: 'checkout',
      team: 'payments',
      environment: 'QA',
      timestamp: '2026-12-08T12:00:00.000Z',
      adapter: 'playwright',
      branch: 'release/2.4',
      summary: {
        total: 20,
        passed: 16,
        failed: 3,
        skipped: 0,
        flaky: 1,
        passRate: 85,
        durationMs: 42_500,
        byCategory: {
          SCRIPT_ISSUE: 1,
          APP_BUG: 2,
          ENV_ISSUE: 0,
          UNKNOWN: 0,
        },
      },
      tests: [],
    },
    diffCounts: {
      NEW_FAIL: 2,
      FIXED: 1,
      EXISTING_FAIL: 1,
      STABLE: 16,
    },
    historyRuns: [
      {
        runId: '2026-12-08T10-00-00-000Z-run1',
        timestamp: '2026-12-08T10:00:00.000Z',
        summary: {
          total: 20,
          passed: 18,
          failed: 2,
          skipped: 0,
          flaky: 0,
          passRate: 90,
          durationMs: 40_000,
          byCategory: {
            SCRIPT_ISSUE: 1,
            APP_BUG: 1,
            ENV_ISSUE: 0,
            UNKNOWN: 0,
          },
        },
        failedTestIds: ['t-1'],
        flakyTestIds: [],
      },
    ],
    flakyTests: [
      {
        testId: 't-flaky',
        title: 'retried payment webhook',
        suite: 'Payments',
        filePath: 'tests/pay.spec.ts',
        flakinessRate: 50,
      },
    ],
    trendSeries: [],
    ...overrides,
  };
}

describe('DiffBadge, ClassificationBadge, TestStatusBadge, EnvironmentBadge & HealthCard', () => {
  it('renders status, diff, classification, and custom environment pills accurately', () => {
    render(
      <div>
        <DiffBadge status="NEW_FAIL" count={3} />
        <DiffBadge status="FIXED" count={2} size="md" />
        <ClassificationBadge category="APP_BUG" count={4} />
        <ClassificationBadge category="SCRIPT_ISSUE" />
        <TestStatusBadge status="FLAKY" retryCount={2} />
        <EnvironmentBadge environment="preprod" />
      </div>,
    );

    expect(screen.getByText('New Failure')).toBeTruthy();
    expect(screen.getByText('Fixed')).toBeTruthy();
    expect(screen.getByText('App Bug')).toBeTruthy();
    expect(screen.getByText('Script Issue')).toBeTruthy();
    expect(screen.getByText('(2 retries)')).toBeTruthy();
    expect(screen.getByText('PREPROD')).toBeTruthy();
  });

  it('renders team health metrics, failure categories, diff badges, and fires drill-down handler', () => {
    const onSelectStream = vi.fn();
    const stream = makeStream();

    render(
      <HealthCard
        stream={stream}
        onSelectStream={onSelectStream}
        selected={true}
      />,
    );

    expect(screen.getByText('checkout')).toBeTruthy();
    expect(screen.getByText('payments')).toBeTruthy();
    expect(screen.getByText('QA')).toBeTruthy();
    expect(screen.getByText('85%')).toBeTruthy();
    expect(screen.getByText('release/2.4')).toBeTruthy();
    expect(screen.getByText('1 flaky tracked')).toBeTruthy();
    expect(screen.getByText('2 runs')).toBeTruthy();
    expect(screen.getByText('App Bug')).toBeTruthy();
    expect(screen.getByText('Script Issue')).toBeTruthy();
    expect(screen.getByText('New Failure')).toBeTruthy();

    const button = screen.getByRole('button');
    expect(button.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(button);
    expect(onSelectStream).toHaveBeenCalledTimes(1);
    expect(onSelectStream).toHaveBeenCalledWith('checkout::payments::QA');
  });

  it('renders a clean healthy indicator when failures and flakies are zero', () => {
    const healthyStream = makeStream({
      streamKey: 'core::auth::PROD',
      environment: 'PROD',
      latestRun: {
        runId: 'run-prod-1',
        project: 'core',
        team: 'auth',
        environment: 'PROD',
        timestamp: '2026-12-08T12:00:00.000Z',
        adapter: 'playwright',
        summary: {
          total: 12,
          passed: 12,
          failed: 0,
          skipped: 0,
          flaky: 0,
          passRate: 100,
          durationMs: 5400,
          byCategory: {
            SCRIPT_ISSUE: 0,
            APP_BUG: 0,
            ENV_ISSUE: 0,
            UNKNOWN: 0,
          },
        },
        tests: [],
      },
      diffCounts: { NEW_FAIL: 0, FIXED: 0, EXISTING_FAIL: 0, STABLE: 12 },
      historyRuns: [],
      flakyTests: [],
    });

    render(<HealthCard stream={healthyStream} onSelectStream={vi.fn()} />);

    expect(screen.getByText('100%')).toBeTruthy();
    expect(screen.getByText('Zero failure buckets')).toBeTruthy();
    expect(screen.getByText('1 run')).toBeTruthy();
  });
});
