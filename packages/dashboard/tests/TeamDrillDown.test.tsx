// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeamEnvironmentStream } from '@org/central-report-core';
import { TeamDrillDown } from '../src/views/TeamDrillDown.js';

afterEach(() => {
  cleanup();
});

function makeStream(environment = 'QA'): TeamEnvironmentStream {
  return {
    streamKey: `checkout::payments::${environment}`,
    project: 'checkout',
    team: 'payments',
    environment,
    latestRun: {
      runId: 'run-20',
      project: 'checkout',
      team: 'payments',
      environment,
      timestamp: '2026-12-08T12:00:00.000Z',
      adapter: 'playwright',
      branch: 'main',
      commitSha: 'abc1234567890',
      buildUrl: 'https://ci.example.com/builds/20',
      summary: {
        total: 4,
        passed: 1,
        failed: 2,
        skipped: 0,
        flaky: 1,
        passRate: 50,
        durationMs: 14_000,
        byCategory: {
          SCRIPT_ISSUE: 1,
          APP_BUG: 1,
          ENV_ISSUE: 0,
          UNKNOWN: 0,
        },
      },
      tests: [
        {
          testId: 't-new-fail',
          title: 'submits Visa payment',
          suite: 'Cards',
          filePath: 'tests/visa.spec.ts',
          status: 'FAILED',
          durationMs: 4200,
          retryCount: 1,
          diffStatus: 'NEW_FAIL',
          failure: {
            category: 'APP_BUG',
            matchedRuleId: 'APP-001',
            summary: 'Payment gateway 500 error',
            suggestedAction: 'Check payment service logs',
            rawError: 'HTTP 500 Internal Server Error',
            stackTrace: 'Error: HTTP 500 at visa.spec.ts:19',
          },
        },
        {
          testId: 't-existing-fail',
          title: 'renders refund locator',
          suite: 'Refunds',
          filePath: 'tests/refund.spec.ts',
          status: 'FAILED',
          durationMs: 5000,
          retryCount: 0,
          diffStatus: 'EXISTING_FAIL',
          failure: {
            category: 'SCRIPT_ISSUE',
            matchedRuleId: 'SCR-001',
            summary: 'Locator strict mode violation',
            suggestedAction: 'Add unique data-testid',
            rawError: 'strict mode violation',
            stackTrace: 'Error: locator at refund.spec.ts:9',
          },
        },
        {
          testId: 't-fixed',
          title: 'applies promo discount',
          suite: 'Cart',
          filePath: 'tests/promo.spec.ts',
          status: 'PASSED',
          durationMs: 900,
          retryCount: 0,
          diffStatus: 'FIXED',
        },
        {
          testId: 't-flaky',
          title: 'validates webhook callback',
          suite: 'Webhooks',
          filePath: 'tests/webhook.spec.ts',
          status: 'FLAKY',
          durationMs: 3900,
          retryCount: 2,
          diffStatus: 'STABLE',
          flakinessRate: 40,
        },
      ],
    },
    diffCounts: {
      NEW_FAIL: 1,
      FIXED: 1,
      EXISTING_FAIL: 1,
      STABLE: 1,
    },
    historyRuns: [
      {
        runId: 'run-19',
        timestamp: '2026-12-08T10:00:00.000Z',
        summary: {
          total: 4,
          passed: 2,
          failed: 2,
          skipped: 0,
          flaky: 0,
          passRate: 50,
          durationMs: 12_500,
          byCategory: {
            SCRIPT_ISSUE: 1,
            APP_BUG: 1,
            ENV_ISSUE: 0,
            UNKNOWN: 0,
          },
        },
        failedTestIds: ['t-fixed', 't-existing-fail'],
        flakyTestIds: [],
      },
    ],
    flakyTests: [
      {
        testId: 't-flaky',
        title: 'validates webhook callback',
        suite: 'Webhooks',
        filePath: 'tests/webhook.spec.ts',
        flakinessRate: 40,
      },
    ],
    trendSeries: [
      {
        runId: 'run-19',
        timestamp: '2026-12-08T10:00:00.000Z',
        passRate: 50,
        total: 4,
        passed: 2,
        failed: 2,
        skipped: 0,
        flaky: 0,
        durationMs: 12_500,
        byCategory: {
          SCRIPT_ISSUE: 1,
          APP_BUG: 1,
          ENV_ISSUE: 0,
          UNKNOWN: 0,
        },
      },
      {
        runId: 'run-20',
        timestamp: '2026-12-08T12:00:00.000Z',
        passRate: 50,
        total: 4,
        passed: 1,
        failed: 2,
        skipped: 0,
        flaky: 1,
        durationMs: 14_000,
        byCategory: {
          SCRIPT_ISSUE: 1,
          APP_BUG: 1,
          ENV_ISSUE: 0,
          UNKNOWN: 0,
        },
      },
    ],
  };
}

describe('TeamDrillDown view', () => {
  it('renders stream header, timeline, flaky watchlist, and quick diff filters', () => {
    const qaStream = makeStream('QA');
    const uatStream = makeStream('UAT');
    const onBack = vi.fn();
    const onSelectStream = vi.fn();

    render(
      <TeamDrillDown
        stream={qaStream}
        siblingStreams={[qaStream, uatStream]}
        onBack={onBack}
        onSelectStream={onSelectStream}
      />,
    );

    expect(screen.getByText('payments')).toBeTruthy();
    expect(screen.getByText('abc1234')).toBeTruthy();
    expect(screen.getAllByTestId('timeline-run-card')).toHaveLength(2);
    expect(screen.getByText('Flaky Test Watchlist (1)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'New Failures (1)' }));
    expect(screen.getByTestId('test-row-t-new-fail')).toBeTruthy();
    expect(screen.queryByTestId('test-row-t-fixed')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Fixed (1)' }));
    expect(screen.getByTestId('test-row-t-fixed')).toBeTruthy();
    expect(screen.queryByTestId('test-row-t-new-fail')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All Tests (4)' }));
    fireEvent.change(screen.getByLabelText('Filter by failure category'), {
      target: { value: 'SCRIPT_ISSUE' },
    });
    expect(screen.getByTestId('test-row-t-existing-fail')).toBeTruthy();
    expect(screen.queryByTestId('test-row-t-new-fail')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Back to Overview/i }));
    expect(onBack).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'UAT' }));
    expect(onSelectStream).toHaveBeenCalledWith('checkout::payments::UAT');
  });

  it('opens FailureModal on test click and navigates between triage failures', () => {
    const stream = makeStream('QA');

    render(<TeamDrillDown stream={stream} onBack={vi.fn()} />);

    fireEvent.click(screen.getByTestId('test-row-t-new-fail'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Payment gateway 500 error')).toBeTruthy();
    expect(within(dialog).getByText('1 of 2')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: /Next/i }));
    expect(within(dialog).getByText('Locator strict mode violation')).toBeTruthy();
    expect(within(dialog).getByText('2 of 2')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
