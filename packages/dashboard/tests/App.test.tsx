// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PAYLOAD_SCRIPT_PLACEHOLDER,
  buildDashboardPayload,
  embedGzipPayloadInHtml,
  serializeDashboardPayloadToGzipBase64,
  type CanonicalRun,
} from '@org/central-report-core';
import { App } from '../src/App.js';
import {
  loadDashboardPayloadFromDocument,
} from '../src/utils/decompress.js';

afterEach(() => {
  cleanup();
});

function makeRun(
  runId: string,
  project: string,
  team: string,
  environment: string,
  timestamp: string,
  failed: boolean,
): CanonicalRun {
  return {
    runId,
    project,
    team,
    environment,
    timestamp,
    adapter: 'playwright',
    branch: 'main',
    summary: {
      total: 2,
      passed: failed ? 1 : 2,
      failed: failed ? 1 : 0,
      skipped: 0,
      flaky: 0,
      passRate: failed ? 50 : 100,
      durationMs: 2400,
      byCategory: {
        SCRIPT_ISSUE: 0,
        APP_BUG: failed ? 1 : 0,
        ENV_ISSUE: 0,
        UNKNOWN: 0,
      },
    },
    tests: [
      {
        testId: `${project}-${team}-ok`,
        title: 'loads landing page',
        suite: 'Smoke',
        filePath: 'tests/smoke.spec.ts',
        status: 'PASSED',
        durationMs: 400,
        retryCount: 0,
      },
      failed
        ? {
            testId: `${project}-${team}-fail`,
            title: 'completes checkout',
            suite: 'Checkout',
            filePath: 'tests/checkout.spec.ts',
            status: 'FAILED',
            durationMs: 2000,
            retryCount: 1,
            failure: {
              category: 'APP_BUG',
              matchedRuleId: 'APP-001',
              summary: 'Checkout backend returned 500',
              suggestedAction: 'Check payment gateway pod logs',
              rawError: 'HTTP 500 Internal Server Error',
              stackTrace: 'Error: HTTP 500 at checkout.spec.ts:15',
            },
          }
        : {
            testId: `${project}-${team}-fail`,
            title: 'completes checkout',
            suite: 'Checkout',
            filePath: 'tests/checkout.spec.ts',
            status: 'PASSED',
            durationMs: 1800,
            retryCount: 0,
          },
    ],
  };
}

function readDashboardIndexHtml(): string {
  const fromRoot = resolve(process.cwd(), 'packages/dashboard/index.html');
  const fromWorkspace = resolve(process.cwd(), 'index.html');
  const target = existsSync(fromRoot) ? fromRoot : fromWorkspace;
  return readFileSync(target, 'utf8');
}

describe('Dashboard Root App & Single-File HTML Contract', () => {
  it('decompresses embedded index.html gzip payload, navigates Overview <-> DrillDown <-> TriageModal, and preserves env filters', async () => {
    const runs = [
      makeRun(
        'run-qa-1',
        'storefront',
        'checkout',
        'QA',
        '2026-12-08T09:00:00.000Z',
        true,
      ),
      makeRun(
        'run-qa-2',
        'storefront',
        'checkout',
        'QA',
        '2026-12-08T10:00:00.000Z',
        false,
      ),
      makeRun(
        'run-perf-1',
        'storefront',
        'checkout',
        'PERF',
        '2026-12-08T11:00:00.000Z',
        true,
      ),
    ];
    const payload = buildDashboardPayload(runs, {
      maxRunsPerTeam: 30,
      generatedAt: '2026-12-08T12:00:00.000Z',
    });

    const gzip = serializeDashboardPayloadToGzipBase64(payload);
    const indexHtmlTemplate = readDashboardIndexHtml();
    expect(indexHtmlTemplate).toContain(PAYLOAD_SCRIPT_PLACEHOLDER);

    const populatedHtml = embedGzipPayloadInHtml(indexHtmlTemplate, gzip.base64);
    const doc = new DOMParser().parseFromString(populatedHtml, 'text/html');

    render(
      <App loadPayload={() => loadDashboardPayloadFromDocument(doc)} />,
    );

    expect(
      screen.getByText(/Decompressing embedded test execution payload/i),
    ).toBeTruthy();

    await waitFor(() => {
      expect(screen.getByText('Central Report Engine')).toBeTruthy();
    });

    const perfPill = screen.getByRole('button', { name: 'PERF (1)' });
    fireEvent.click(perfPill);
    expect(screen.getByTestId('kpi-stream-count').textContent).toBe('1');

    fireEvent.click(screen.getByText('checkout'));
    expect(screen.getByText('All Tests (2)')).toBeTruthy();
    expect(screen.getByText('Switch Env:')).toBeTruthy();

    fireEvent.click(screen.getByTestId('test-row-storefront-checkout-fail'));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('Checkout backend returned 500'),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Back to Overview/i }));
    expect(
      screen.getByRole('button', { name: 'PERF (1)' }).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true');
  });

  it('displays an actionable error screen when no payload has been embedded into index.html', async () => {
    const template = readDashboardIndexHtml();
    const emptyDoc = new DOMParser().parseFromString(template, 'text/html');

    render(
      <App loadPayload={() => loadDashboardPayloadFromDocument(emptyDoc)} />,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeTruthy();
    });

    expect(screen.getByText('EMPTY_PAYLOAD')).toBeTruthy();
    expect(screen.getByText('Unable to Render Central Report')).toBeTruthy();
    expect(
      screen.getByText(/npx central-report build --output central-report.html/i),
    ).toBeTruthy();
  });
});
