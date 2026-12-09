export {
  CentralReportError,
  IngestionError,
  StorageConcurrencyError,
  ValidationError,
  err,
  getErrorMessage,
  isCentralReportError,
  ok,
  type CentralReportErrorCode,
  type CentralReportErrorOptions,
  type IngestionErrorOptions,
  type Result,
  type SerializedCentralReportError,
  type StorageConcurrencyErrorOptions,
  type ValidationErrorOptions,
  type ValidationIssue,
  type ZodLikeIssue,
} from './errors.js';

export {
  EnvironmentIdentifierSchema,
  ReportConfigSchema,
  STANDARD_ENVIRONMENTS,
  parseReportConfig,
  parseReportConfigJson,
  resolveEnvironment,
  safeParseReportConfig,
  type Environment,
  type MediaMode,
  type NormalizedCustomRedactPattern,
  type ReportConfig,
  type StandardEnvironment,
  type StorageType,
} from './schema/report-config.schema.js';

export {
  computeTestIdentity,
  generateTestId,
  normalizeFilePath,
  normalizeSuitePath,
  normalizeTestTitle,
  type NormalizedTestIdentity,
  type TestIdComponents,
} from './schema/test-id.js';

export {
  ByCategorySchema,
  CanonicalRunSchema,
  CanonicalTestResultSchema,
  DiffStatusSchema,
  FailureCategorySchema,
  FailureDetailSchema,
  RunSummarySchema,
  SafePathSegmentSchema,
  TestStatusSchema,
  computeRunSummary,
  parseCanonicalRun,
  parseCanonicalRunJson,
  safeParseCanonicalRun,
  safeParseCanonicalRunJson,
  type AdapterContext,
  type CanonicalRun,
  type CanonicalTestResult,
  type ClassificationRule,
  type DiffStatus,
  type FailureCategory,
  type FailureDetail,
  type IHistoryStore,
  type IReportAdapter,
  type RunSummary,
  type TestStatus,
} from './schema/canonical.schema.js';

export {
  REDACTED_PLACEHOLDER,
  createTextRedactor,
  redactCanonicalRun,
  redactText,
} from './security/redactor.js';

export {
  ClassificationRuleSchema,
  RuleCategorySchema,
  RulebookSchema,
  parseClassificationRules,
  parseClassificationRulesJson,
  safeParseClassificationRules,
  safeParseClassificationRulesJson,
  sortClassificationRules,
} from './classifier/rule-validator.js';

export {
  DEFAULT_UNKNOWN_ACTION,
  DEFAULT_UNKNOWN_SUMMARY,
  UNMATCHED_RULE_ID,
  classifyCanonicalRun,
  classifyFailureDetail,
  classifyFailureText,
  classifyTestResult,
  compileClassificationRules,
  createFailureClassifier,
  type ClassificationMatch,
  type CompiledClassificationRule,
} from './classifier/rule-engine.js';

export {
  assertNonEmptyRawInputs,
  formatFilenameTimestamp,
  generateRunId,
  mergeShardedTests,
  parseAdapterContext,
} from './adapters/adapter.utils.js';

export { PlaywrightAdapter } from './adapters/playwright.adapter.js';

export {
  CONSOLE_STORAGE_LOGGER,
  assertNonNegativeInteger,
  assertSafeStorageSegment,
  computeRetryDelayMs,
  emitStorageWarning,
  groupAndLimitAllRuns,
  sleepMs,
  sortRunsNewestFirst,
  sortRunsOldestFirst,
  type StorageLogger,
} from './storage/store.utils.js';

export {
  GitJsonHistoryStore,
  type GitCommandResult,
  type GitJsonStoreOptions,
  type GitRunner,
} from './storage/git-json.store.js';

export {
  SqliteHistoryStore,
  type SqliteStoreOptions,
} from './storage/sqlite.store.js';

export {
  closeHistoryStore,
  createHistoryStore,
  type HistoryStoreFactoryOptions,
} from './storage/store.factory.js';

export {
  mediaOptionsFromConfig,
  processFailureMedia,
  processRunMedia,
  processTestMedia,
  type MediaProcessOptions,
} from './media/processor.js';

export {
  classifyTestDiffStatus,
  computeDiffCounts,
  computeRunDiff,
  type DiffCounts,
  type RunDiffResult,
} from './analytics/diff.engine.js';

export {
  attachFlakinessRates,
  computeFlakinessRateForSequence,
  computeFlakyTestSummaries,
  computeTestFlakinessMap,
  computeTrendSeries,
  type FlakyTestSummary,
  type TrendPoint,
} from './analytics/trends.engine.js';

export {
  DashboardPayloadSchema,
  buildDashboardPayload,
  buildDashboardPayloadFromRawEntries,
  type BuildWarning,
  type DashboardBuildOptions,
  type DashboardPayload,
  type GlobalDashboardSummary,
  type HistoricalRunCompact,
  type RawBuildEntry,
  type TeamEnvironmentStream,
} from './analytics/payload.builder.js';

export {
  DEFAULT_HTML_BUDGET_BYTES,
  PAYLOAD_SCRIPT_ELEMENT_ID,
  PAYLOAD_SCRIPT_PLACEHOLDER,
  deserializeDashboardPayloadFromGzipBase64,
  embedGzipPayloadInHtml,
  serializeDashboardPayloadToGzipBase64,
  type GzipSerializeOptions,
  type SerializedGzipPayload,
} from './analytics/gzip.serializer.js';
