// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  DashboardPayload,
  TeamEnvironmentStream,
} from '@org/central-report-core';
import { ExecutiveOverview } from '../src/views/ExecutiveOverview.js';

afterEach(() => {
  cleanup();
});

function makeStream(params: {
  project: string;
  team: string;
  environment: string;
  branch?: string;
  passed: number;
  failed: number;
  flaky?: number;
  appBugs?: number;
  scriptIssues?: number;
}): TeamEnvironmentStream {
  const flaky = params.flaky ?? 0;
  const total = params.passed + params.failed + flaky;
  const executed = total;
  const passRate =
    executed === 0 ? 100 : Math.round(((params.passed + flaky) / executed) * 100);
  const appBugs = params.appBugs ?? params.failed;
  const scriptIssues = params.scriptIssues ?? 0;

  return {
    streamKey: `${params.project}::${params.team}::${params.environment}`,
    project: params.project,
    team: params.team,
    environment: params.environment,
    latestRun: {
      runId: `run-${params.project}-${params.team}-${params.environment}`,
      project: params.project,
      team: params.team,
      environment: params.environment,
      timestamp: '2026-12-08T12:00:00.000Z',
      adapter: 'playwright',
      ...(params.branch !== undefined ? { branch: params.branch } : {}),
      summary: {
        total,
        passed: params.passed,
        failed: params.failed,
        skipped: 0,
        flaky,
        passRate,
        durationMs: 12_000,
        byCategory: {
          SCRIPT_ISSUE: scriptIssues,
          APP_BUG: appBugs,
          ENV_ISSUE: 0,
          UNKNOWN: 0,
        },
      },
      tests: [],
    },
    diffCounts: {
      NEW_FAIL: params.failed,
      FIXED: 1,
      EXISTING_FAIL: 0,
      STABLE: params.passed,
    },
    historyRuns: [],
    flakyTests: [],
    trendSeries: [],
  };
}

function makePayload(): DashboardPayload {
  const streams: TeamEnvironmentStream[] = [
    makeStream({
      project: 'checkout',
      team: 'cards',
      environment: 'QA',
      branch: 'main',
      passed: 9,
      failed: 1,
      appBugs: 1,
    }),
    makeStream({
      project: 'identity',
      team: 'sso',
      environment: 'UAT',
      branch: 'feat/oidc',
      passed: 10,
      failed: 0,
    }),
    makeStream({
      project: 'ledger',
      team: 'settlements',
      environment: 'PREPROD',
      passed: 8,
      failed: 2,
      appBugs: 1,
      scriptIssues: 1,
    }),
  ];

  return {
    schemaVersion: '1.0',
    generatedAt: '2026-12-08T12:30:00.000Z',
    environments: ['QA', 'UAT', 'PREPROD'],
    globalSummary: {
      totalStreams: 3,
      totalProjects: 3,
      totalTeams: 3,
      totalTests: 30,
      passed: 27,
      failed: 3,
      skipped: 0,
      flaky: 0,
      passRate: 90,
      byCategory: {
        SCRIPT_ISSUE: 1,
        APP_BUG: 2,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
      diffCounts: {
        NEW_FAIL: 3,
        FIXED: 3,
        EXISTING_FAIL: 0,
        STABLE: 27,
      },
    },
    streams,
    warnings: [
      {
        source: 'history/legacy/team-x/bad.json',
        message: 'Unexpected end of JSON input',
      },
    ],
  };
}

describe('ExecutiveOverview view', () => {
  it('renders global KPIs, fault-isolated warnings, and dynamic environment filter pills', () => {
    const payload = makePayload();
    render(
      <ExecutiveOverview payload={payload} onSelectStream={vi.fn()} />,
    );

    expect(screen.getByTestId('kpi-pass-rate').textContent).toBe('90%');
    expect(screen.getByTestId('kpi-stream-count').textContent).toBe('3');
    expect(screen.getByRole('button', { name: 'All (3)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'QA (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'UAT (1)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'PREPROD (1)' })).toBeTruthy();

    expect(
      screen.getByText(/1 fault-isolated ingestion warning during dashboard build/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View Details' }));
    expect(
      screen.getByText(/history\/legacy\/team-x\/bad\.json/i),
    ).toBeTruthy();
  });

  it('filters streams dynamically by custom environment pill, project dropdown, search query, and failing-only toggle', () => {
    const payload = makePayload();
    const onSelectStream = vi.fn();

    render(
      <ExecutiveOverview payload={payload} onSelectStream={onSelectStream} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'PREPROD (1)' }));
    expect(screen.getByTestId('kpi-stream-count').textContent).toBe('1');
    expect(screen.getByTestId('kpi-pass-rate').textContent).toBe('80%');
    expect(screen.getByText('settlements')).toBeTruthy();
    expect(screen.queryByText('cards')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All (3)' }));
    fireEvent.change(
      screen.getByPlaceholderText(/Search project, team, or branch/i),
      { target: { value: 'oidc' } },
    );
    expect(screen.getByTestId('kpi-stream-count').textContent).toBe('1');
    expect(screen.getByText('sso')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Only Failing/i }));
    expect(
      screen.getByText(/No project\/team streams match/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
    expect(screen.getByTestId('kpi-stream-count').textContent).toBe('3');

    fireEvent.click(screen.getByText('cards'));
    expect(onSelectStream).toHaveBeenCalledWith('checkout::cards::QA');
  });
});
