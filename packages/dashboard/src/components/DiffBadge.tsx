import type {
  DiffStatus,
  Environment,
  FailureCategory,
  TestStatus,
} from '@org/central-report-core';

export type BadgeSize = 'sm' | 'md';

interface StyleToken {
  readonly label: string;
  readonly classes: string;
  readonly dotClass: string;
}

const DIFF_STYLES: Record<DiffStatus, StyleToken> = {
  NEW_FAIL: {
    label: 'New Failure',
    classes: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  FIXED: {
    label: 'Fixed',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  EXISTING_FAIL: {
    label: 'Existing Fail',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-600',
  },
  STABLE: {
    label: 'Stable',
    classes: 'bg-slate-100 text-slate-700 border-slate-200',
    dotClass: 'bg-slate-500',
  },
};

const CATEGORY_STYLES: Record<FailureCategory, StyleToken> = {
  SCRIPT_ISSUE: {
    label: 'Script Issue',
    classes: 'bg-violet-50 text-violet-800 border-violet-200',
    dotClass: 'bg-violet-600',
  },
  APP_BUG: {
    label: 'App Bug',
    classes: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  ENV_ISSUE: {
    label: 'Env Issue',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-600',
  },
  UNKNOWN: {
    label: 'Unknown',
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
  },
};

const TEST_STATUS_STYLES: Record<TestStatus, StyleToken> = {
  PASSED: {
    label: 'Passed',
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
  FAILED: {
    label: 'Failed',
    classes: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-600',
  },
  FLAKY: {
    label: 'Flaky',
    classes: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  SKIPPED: {
    label: 'Skipped',
    classes: 'bg-slate-100 text-slate-600 border-slate-200',
    dotClass: 'bg-slate-400',
  },
};

const ENV_STYLES: Record<string, string> = {
  PROD: 'bg-rose-950 text-white border-rose-900',
  PPE: 'bg-purple-100 text-purple-900 border-purple-200',
  STAGE: 'bg-indigo-100 text-indigo-900 border-indigo-200',
  UAT: 'bg-sky-100 text-sky-900 border-sky-200',
  SIT: 'bg-cyan-100 text-cyan-900 border-cyan-200',
  QA: 'bg-teal-100 text-teal-900 border-teal-200',
  DEV: 'bg-slate-100 text-slate-800 border-slate-200',
};

function sizeClasses(size: BadgeSize): string {
  return size === 'md'
    ? 'px-2.5 py-1 text-xs gap-1.5'
    : 'px-2 py-0.5 text-[11px] gap-1';
}

export interface DiffBadgeProps {
  readonly status: DiffStatus;
  readonly count?: number;
  readonly size?: BadgeSize;
}

export function DiffBadge({ status, count, size = 'sm' }: DiffBadgeProps) {
  const token = DIFF_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium leading-none ${sizeClasses(size)} ${token.classes}`}
      data-diff-status={status}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${token.dotClass}`}
        aria-hidden="true"
      />
      <span>{token.label}</span>
      {count !== undefined ? (
        <span className="font-semibold tabular-nums">{count}</span>
      ) : null}
    </span>
  );
}

export interface ClassificationBadgeProps {
  readonly category: FailureCategory;
  readonly count?: number;
  readonly size?: BadgeSize;
}

export function ClassificationBadge({
  category,
  count,
  size = 'sm',
}: ClassificationBadgeProps) {
  const token = CATEGORY_STYLES[category];
  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium leading-none ${sizeClasses(size)} ${token.classes}`}
      data-failure-category={category}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${token.dotClass}`}
        aria-hidden="true"
      />
      <span>{token.label}</span>
      {count !== undefined ? (
        <span className="font-semibold tabular-nums">{count}</span>
      ) : null}
    </span>
  );
}

export interface TestStatusBadgeProps {
  readonly status: TestStatus;
  readonly retryCount?: number;
  readonly size?: BadgeSize;
}

export function TestStatusBadge({
  status,
  retryCount,
  size = 'sm',
}: TestStatusBadgeProps) {
  const token = TEST_STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium leading-none ${sizeClasses(size)} ${token.classes}`}
      data-test-status={status}
    >
      <span
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${token.dotClass}`}
        aria-hidden="true"
      />
      <span>{token.label}</span>
      {retryCount !== undefined && retryCount > 0 ? (
        <span className="text-[10px] opacity-80">
          ({retryCount} {retryCount === 1 ? 'retry' : 'retries'})
        </span>
      ) : null}
    </span>
  );
}

export interface EnvironmentBadgeProps {
  readonly environment: Environment;
  readonly size?: BadgeSize;
}

export function EnvironmentBadge({
  environment,
  size = 'sm',
}: EnvironmentBadgeProps) {
  const normalized = environment.toUpperCase();
  const colorClass =
    ENV_STYLES[normalized] ?? 'bg-indigo-50 text-indigo-800 border-indigo-200';
  return (
    <span
      className={`inline-flex items-center rounded-md border font-semibold uppercase tracking-wide leading-none ${sizeClasses(size)} ${colorClass}`}
      data-environment={normalized}
    >
      {normalized}
    </span>
  );
}
