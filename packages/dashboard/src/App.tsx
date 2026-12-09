import { useEffect, useMemo, useState } from 'react';
import type { DashboardPayload } from '@org/central-report-core';
import {
  formatTimestamp,
  loadDashboardPayloadFromDocument,
  PayloadDecodeError,
} from './utils/decompress.js';
import { ExecutiveOverview } from './views/ExecutiveOverview.js';
import { TeamDrillDown } from './views/TeamDrillDown.js';

export interface AppProps {
  readonly initialPayload?: DashboardPayload;
  readonly loadPayload?: () => Promise<DashboardPayload>;
}

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly code: string; readonly message: string }
  | { readonly kind: 'ready'; readonly payload: DashboardPayload };

export function App({ initialPayload, loadPayload }: AppProps) {
  const [state, setState] = useState<LoadState>(() =>
    initialPayload !== undefined
      ? { kind: 'ready', payload: initialPayload }
      : { kind: 'loading' },
  );
  const [selectedEnvironment, setSelectedEnvironment] = useState<string>('ALL');
  const [activeStreamKey, setActiveStreamKey] = useState<string | null>(null);

  useEffect(() => {
    if (initialPayload !== undefined) {
      setState({ kind: 'ready', payload: initialPayload });
      return undefined;
    }

    let cancelled = false;
    const loader =
      loadPayload ?? (() => loadDashboardPayloadFromDocument(document));

    loader()
      .then((payload) => {
        if (!cancelled) {
          setState({ kind: 'ready', payload });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (error instanceof PayloadDecodeError) {
          setState({
            kind: 'error',
            code: error.code,
            message: error.message,
          });
          return;
        }
        setState({
          kind: 'error',
          code: 'UNKNOWN_ERROR',
          message:
            error instanceof Error
              ? error.message
              : 'Failed to load dashboard payload.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [initialPayload, loadPayload]);

  const activeStream = useMemo(() => {
    if (state.kind !== 'ready' || activeStreamKey === null) {
      return undefined;
    }
    return state.payload.streams.find(
      (stream) => stream.streamKey === activeStreamKey,
    );
  }, [state, activeStreamKey]);

  const siblingStreams = useMemo(() => {
    if (state.kind !== 'ready' || activeStream === undefined) {
      return undefined;
    }
    return state.payload.streams.filter(
      (candidate) =>
        candidate.project === activeStream.project &&
        candidate.team === activeStream.team,
    );
  }, [state, activeStream]);

  if (state.kind === 'loading') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div
          role="status"
          className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-8 py-7 text-center shadow-sm"
        >
          <div
            className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-slate-800">
            Decompressing embedded test execution payload&hellip;
          </p>
        </div>
      </main>
    );
  }

  if (state.kind === 'error') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6">
        <div
          role="alert"
          className="max-w-lg rounded-2xl border border-rose-200 bg-white p-7 shadow-sm"
        >
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-700">
            <span>Payload Load Failed</span>
            <span className="rounded bg-rose-100 px-2 py-0.5 font-mono text-[11px]">
              {state.code}
            </span>
          </div>
          <h1 className="mt-2 text-lg font-bold text-slate-900">
            Unable to Render Central Report
          </h1>
          <p className="mt-2 text-sm text-slate-600">{state.message}</p>
          <div className="mt-4 rounded-lg bg-slate-900 p-3 font-mono text-xs text-slate-200">
            npx central-report build --output central-report.html
          </div>
        </div>
      </main>
    );
  }

  const { payload } = state;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white shadow-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveStreamKey(null)}
                className="text-left text-lg font-bold tracking-tight text-slate-900 hover:text-indigo-700 focus:outline-none"
              >
                Central Report Engine
              </button>
              <span className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                v{payload.schemaVersion}
              </span>
            </div>
            <nav
              aria-label="Breadcrumb"
              className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500"
            >
              <button
                type="button"
                onClick={() => setActiveStreamKey(null)}
                className={`hover:text-indigo-700 ${
                  activeStream === undefined
                    ? 'font-semibold text-slate-700'
                    : ''
                }`}
              >
                Executive Overview
              </button>
              {activeStream !== undefined ? (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="font-semibold text-slate-800">
                    {activeStream.project} &middot; {activeStream.team} (
                    {activeStream.environment})
                  </span>
                </>
              ) : null}
            </nav>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>
              Generated{' '}
              <strong className="font-medium text-slate-700">
                {formatTimestamp(payload.generatedAt)}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              Print / Export PDF
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {activeStream !== undefined ? (
          <TeamDrillDown
            stream={activeStream}
            {...(siblingStreams !== undefined ? { siblingStreams } : {})}
            onBack={() => setActiveStreamKey(null)}
            onSelectStream={(nextKey) => setActiveStreamKey(nextKey)}
          />
        ) : (
          <ExecutiveOverview
            payload={payload}
            selectedEnvironment={selectedEnvironment}
            onEnvironmentChange={(nextEnv) => setSelectedEnvironment(nextEnv)}
            onSelectStream={(streamKey) => setActiveStreamKey(streamKey)}
          />
        )}
      </main>
    </div>
  );
}
