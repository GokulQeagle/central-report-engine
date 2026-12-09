// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanonicalTestResult } from '@org/central-report-core';
import { FailureModal } from '../src/components/FailureModal.js';
import { TriageInspector } from '../src/views/TriageInspector.js';

afterEach(() => {
  cleanup();
});

const failedTest: CanonicalTestResult = {
  testId: 'sha256-abcdef1234567890',
  title: 'completes multi-currency checkout',
  suite: 'Checkout > Card',
  filePath: 'tests/checkout/card.spec.ts',
  status: 'FAILED',
  durationMs: 8420,
  retryCount: 2,
  diffStatus: 'NEW_FAIL',
  flakinessRate: 25,
  failure: {
    category: 'APP_BUG',
    matchedRuleId: 'APP-001',
    summary: 'Backend payment endpoint returned HTTP 500.',
    suggestedAction: 'Inspect payment gateway service logs for this timestamp.',
    rawError: 'Error: expect(received).toBe(200) -> 500 Internal Server Error',
    stackTrace: 'Error: HTTP 500\n    at tests/checkout/card.spec.ts:44:9',
    screenshot: 'data:image/webp;base64,UklGRh4=',
    traceUrl: 'https://ci.example.com/artifacts/trace.zip',
    videoUrl: 'https://ci.example.com/artifacts/video.webm',
  },
};

describe('TriageInspector & FailureModal', () => {
  it('renders classification badge, matched rule, diagnosis, suggested action, media, and collapsible stack trace', () => {
    render(
      <TriageInspector
        test={failedTest}
        runBuildUrl="https://ci.example.com/builds/99"
      />,
    );

    expect(screen.getByText('completes multi-currency checkout')).toBeTruthy();
    expect(screen.getByText('App Bug')).toBeTruthy();
    expect(screen.getByText('Rule: APP-001')).toBeTruthy();
    expect(
      screen.getByText('Backend payment endpoint returned HTTP 500.'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Inspect payment gateway service logs for this timestamp.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('New Failure')).toBeTruthy();
    expect(screen.getByText('25% historical flakiness')).toBeTruthy();

    const img = screen.getByRole('img', {
      name: /Failure screenshot for completes multi-currency checkout/i,
    }) as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('data:image/webp;base64,UklGRh4=');

    const traceLink = screen.getByRole('link', {
      name: /Open Playwright Trace/i,
    }) as HTMLAnchorElement;
    expect(traceLink.getAttribute('href')).toBe(
      'https://ci.example.com/artifacts/trace.zip',
    );
    expect(traceLink.getAttribute('rel')).toBe('noopener noreferrer');

    const stackToggle = screen.getByRole('button', {
      name: /Raw Stack Trace/i,
    });
    expect(stackToggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('raw-stack-trace')).toBeNull();

    fireEvent.click(stackToggle);
    expect(stackToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('raw-stack-trace').textContent).toContain(
      'card.spec.ts:44:9',
    );
  });

  it('neutralizes javascript: links and SVG data URIs while handling missing failure records safely', () => {
    const unsafeMediaTest: CanonicalTestResult = {
      ...failedTest,
      failure: {
        ...failedTest.failure!,
        screenshot: 'data:image/svg+xml;base64,PHN2Zz4=',
        traceUrl: 'javascript:alert(1)',
        videoUrl: 'data:text/html,<script>evil()</script>',
      },
    };

    render(<TriageInspector test={unsafeMediaTest} />);
    expect(
      screen.getByText(/No failure screenshot available/i),
    ).toBeTruthy();
    expect(
      screen.getByText(/No external Playwright trace, video, or CI build URLs attached/i),
    ).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();

    cleanup();
    const healthyTest: CanonicalTestResult = {
      testId: 'sha-ok',
      title: 'renders homepage',
      suite: 'Home',
      filePath: 'tests/home.spec.ts',
      status: 'PASSED',
      durationMs: 320,
      retryCount: 0,
    };
    render(<TriageInspector test={healthyTest} />);
    expect(
      screen.getByText(/No terminal failure record attached/i),
    ).toBeTruthy();
  });

  it('supports Escape key, backdrop click, close button, and Prev/Next controls in FailureModal', () => {
    const onClose = vi.fn();
    const onPrevious = vi.fn();
    const onNext = vi.fn();

    render(
      <FailureModal
        test={failedTest}
        onClose={onClose}
        onPrevious={onPrevious}
        onNext={onNext}
        positionLabel="1 of 3"
      />,
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('1 of 3')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Prev/i }));
    expect(onPrevious).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(onNext).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('failure-modal-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(
      screen.getByRole('button', { name: 'Close failure triage inspector' }),
    );
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
