import { useEffect } from 'react';
import type { CanonicalTestResult } from '@org/central-report-core';
import { TriageInspector } from '../views/TriageInspector.js';

export interface FailureModalProps {
  readonly test: CanonicalTestResult | null;
  readonly runBuildUrl?: string;
  readonly onClose: () => void;
  readonly onPrevious?: () => void;
  readonly onNext?: () => void;
  readonly positionLabel?: string;
}

export function FailureModal({
  test,
  runBuildUrl,
  onClose,
  onPrevious,
  onNext,
  positionLabel,
}: FailureModalProps) {
  useEffect(() => {
    if (test === null) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [test, onClose]);

  if (test === null) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      role="presentation"
      data-testid="failure-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="triage-modal-title"
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-600">
            <span>Failure Triage Inspector</span>
            {positionLabel !== undefined ? (
              <span className="rounded bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                {positionLabel}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {onPrevious !== undefined ? (
              <button
                type="button"
                onClick={onPrevious}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                &larr; Prev
              </button>
            ) : null}
            {onNext !== undefined ? (
              <button
                type="button"
                onClick={onNext}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                Next &rarr;
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close failure triage inspector"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              Close
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-6">
          <TriageInspector
            test={test}
            {...(runBuildUrl !== undefined ? { runBuildUrl } : {})}
          />
        </div>
      </div>
    </div>
  );
}
