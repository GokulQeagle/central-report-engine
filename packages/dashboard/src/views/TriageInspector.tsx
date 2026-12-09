import { useState } from 'react';
import type { CanonicalTestResult } from '@org/central-report-core';
import {
  formatDurationMs,
  formatPercent,
  sanitizeHttpUrl,
  sanitizeImageSrc,
} from '../utils/decompress.js';
import {
  ClassificationBadge,
  DiffBadge,
  TestStatusBadge,
} from '../components/DiffBadge.js';

export interface TriageInspectorProps {
  readonly test: CanonicalTestResult;
  readonly runBuildUrl?: string;
}

export function TriageInspector({ test, runBuildUrl }: TriageInspectorProps) {
  const [stackExpanded, setStackExpanded] = useState<boolean>(false);
  const [zoomScreenshot, setZoomScreenshot] = useState<boolean>(false);

  const { failure } = test;
  const safeBuildUrl = sanitizeHttpUrl(runBuildUrl);
  const safeScreenshot = sanitizeImageSrc(failure?.screenshot);
  const safeTraceUrl = sanitizeHttpUrl(failure?.traceUrl);
  const safeVideoUrl = sanitizeHttpUrl(failure?.videoUrl);

  return (
    <section
      className="flex flex-col gap-5"
      aria-label={`Failure triage inspector for ${test.title}`}
    >
      <div className="border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <TestStatusBadge status={test.status} retryCount={test.retryCount} size="md" />
          {test.diffStatus !== undefined ? (
            <DiffBadge status={test.diffStatus} size="md" />
          ) : null}
          {test.flakinessRate !== undefined && test.flakinessRate > 0 ? (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
              {formatPercent(test.flakinessRate)} historical flakiness
            </span>
          ) : null}
          <span className="ml-auto font-mono text-xs text-slate-500">
            {formatDurationMs(test.durationMs)}
          </span>
        </div>

        <h2
          id="triage-modal-title"
          className="mt-2.5 text-lg font-semibold leading-snug text-slate-900"
        >
          {test.title}
        </h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          {test.suite.length > 0 ? (
            <span>
              Suite: <strong className="font-medium text-slate-700">{test.suite}</strong>
            </span>
          ) : null}
          <span className="font-mono text-slate-600">{test.filePath}</span>
          <span className="font-mono text-[11px] text-slate-400">
            ID: {test.testId.slice(0, 12)}
          </span>
        </div>
      </div>

      {failure === undefined ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-600">
          No terminal failure record attached to this execution result (the test passed or recovered cleanly on retry).
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <ClassificationBadge category={failure.category} size="md" />
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs font-medium text-slate-700">
                  Rule: {failure.matchedRuleId}
                </span>
              </div>

              <div className="mt-3 space-y-3">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Plain-English Diagnosis
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {failure.summary}
                  </p>
                </div>

                <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-800">
                    Suggested Action
                  </div>
                  <p className="mt-1 text-sm text-indigo-950">
                    {failure.suggestedAction}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-800">
                Raw Error
              </div>
              <pre className="trace-scroll mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 font-mono text-xs text-rose-200">
                {failure.rawError || 'No error message captured.'}
              </pre>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                aria-expanded={stackExpanded}
                onClick={() => setStackExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wider text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <span>Raw Stack Trace</span>
                <span className="font-normal text-indigo-600">
                  {stackExpanded ? 'Hide Stack Trace' : 'Show Stack Trace'}
                </span>
              </button>
              {stackExpanded ? (
                <pre
                  data-testid="raw-stack-trace"
                  className="trace-scroll max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-b-xl border-t border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-200"
                >
                  {failure.stackTrace || 'No stack trace captured.'}
                </pre>
              ) : null}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Failure Screenshot
                </span>
                {safeScreenshot !== undefined ? (
                  <button
                    type="button"
                    onClick={() => setZoomScreenshot((prev) => !prev)}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                  >
                    {zoomScreenshot ? 'Fit to Panel' : 'Expand Image'}
                  </button>
                ) : null}
              </div>

              {safeScreenshot !== undefined ? (
                <div className="mt-2.5 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                  <img
                    src={safeScreenshot}
                    alt={`Failure screenshot for ${test.title}`}
                    className={`w-full object-contain ${
                      zoomScreenshot ? 'max-h-[520px]' : 'max-h-64'
                    }`}
                  />
                </div>
              ) : (
                <div className="mt-2.5 flex h-40 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 text-center text-xs text-slate-500">
                  No failure screenshot available for this attempt.
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                CI Artifacts &amp; Execution Links
              </div>
              {safeTraceUrl === undefined &&
              safeVideoUrl === undefined &&
              safeBuildUrl === undefined ? (
                <p className="mt-2 text-xs text-slate-500">
                  No external Playwright trace, video, or CI build URLs attached.
                </p>
              ) : (
                <div className="mt-2.5 flex flex-col gap-2">
                  {safeTraceUrl !== undefined ? (
                    <a
                      href={safeTraceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                    >
                      <span>Open Playwright Trace</span>
                      <span aria-hidden="true">&nearr;</span>
                    </a>
                  ) : null}
                  {safeVideoUrl !== undefined ? (
                    <a
                      href={safeVideoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      <span>Watch Failure Video</span>
                      <span aria-hidden="true">&nearr;</span>
                    </a>
                  ) : null}
                  {safeBuildUrl !== undefined ? (
                    <a
                      href={safeBuildUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <span>Open CI Build Run</span>
                      <span aria-hidden="true">&nearr;</span>
                    </a>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
