# Central Report Engine — Micro-Development Progress Tracker

**Governance Model:** Strict Freeze & Incremental Progression (SFIP)  
**Active Phase:** COMPLETED — All Phases (0–5) Delivered & Validated  
**Next Micro-Task:** None (All Phases Completed & Frozen)

---

## 1. Phased Roadmap Status

| Phase | Name | Status |
| :--- | :--- | :--- |
| **Phase 0** | Workspace & Governance Foundation | `COMPLETED` |
| **Phase 1** | Core Ingestion, Security & Classification | `COMPLETED` |
| **Phase 2** | Concurrency-Safe Storage & Media Engine | `COMPLETED` |
| **Phase 3** | Analytics, Diffing & Two-Tier Gzip Payload | `COMPLETED` |
| **Phase 4** | Single-File React Dashboard | `COMPLETED` |
| **Phase 5** | CLI, Dual Distribution & End-to-End Verification | `COMPLETED` |

---

## 2. Phase 0 Final Status & Phase 1 TODO Plan

### Phase 0 (Completed)

| Task | Description | Target File(s) | Status |
| :--- | :--- | :--- | :--- |
| `0.1` | Initialize Governance Tracker | `PROGRESS.md` | `COMPLETED` (Tracker) |
| `0.2` | Root Monorepo Manifest | `package.json` | `FROZEN` |
| `0.3` | Shared Strict TypeScript Config | `tsconfig.base.json` | `FROZEN` |
| `0.4` | Workspace Vitest Configuration | `vitest.config.ts` | `FROZEN` |
| `0.5` | Core Package Manifest | `packages/core/package.json` | `FROZEN` |
| `0.6` | Core TypeScript Config | `packages/core/tsconfig.json` | `FROZEN` |
| `0.7` | Structured Domain Error Classes & Tests | `packages/core/src/errors.ts`, `packages/core/tests/errors.test.ts` | `FROZEN` |
| `0.8` | Pure Zod Config Schema, Env Normalizer & Tests | `packages/core/src/schema/report-config.schema.ts`, `packages/core/tests/report-config.schema.test.ts` | `FROZEN` |
| `0.9` | Default Engine Configuration | `report.config.json` | `FROZEN` |
| `0.10` | Starter Failure Classification Rulebook | `rules/classification.rules.json` | `FROZEN` |

### Phase 1 Micro-Task TODO List

| Task | Description | Target File(s) | Status |
| :--- | :--- | :--- | :--- |
| `1.1` | Deterministic `testId` Hasher & Path Normalizer | `packages/core/src/schema/test-id.ts`, `packages/core/tests/test-id.test.ts` | `FROZEN` |
| `1.2` | Canonical Contracts & Zod Boundary Schemas | `packages/core/src/schema/canonical.schema.ts`, `packages/core/tests/canonical.schema.test.ts` | `FROZEN` |
| `1.3` | Pure Secret Redactor Middleware | `packages/core/src/security/redactor.ts`, `packages/core/tests/redactor.test.ts` | `FROZEN` |
| `1.4` | Rule Schema Validator & Rulebook Parser | `packages/core/src/classifier/rule-validator.ts`, `packages/core/tests/rule-validator.test.ts` | `FROZEN` |
| `1.5` | Deterministic Rule-Based Failure Classifier | `packages/core/src/classifier/rule-engine.ts`, `packages/core/tests/rule-engine.test.ts` | `FROZEN` |
| `1.6` | Pure Adapter Utilities & Context Validator | `packages/core/src/adapters/adapter.utils.ts`, `packages/core/tests/adapter.utils.test.ts` | `FROZEN` |
| `1.7` | Playwright Adapter & Multi-Shard Fixtures | `packages/core/src/adapters/playwright.adapter.ts`, `packages/core/tests/playwright.adapter.test.ts`, `packages/core/tests/fixtures/*.json` | `FROZEN` |
| `1.8` | Core Package Public Barrel Exports | `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` | `FROZEN` |

### Phase 2 Micro-Task TODO List

| Task | Description | Target File(s) | Status |
| :--- | :--- | :--- | :--- |
| `2.1` | Phase 2 Dependencies (`sharp`, `better-sqlite3`) *(Contract Extension)* | `packages/core/package.json` | `FROZEN` |
| `2.2` | Storage Utilities, Sorting & Logger Contract | `packages/core/src/storage/store.utils.ts`, `packages/core/tests/store.utils.test.ts` | `FROZEN` |
| `2.3` | Git-Backed JSON History Store | `packages/core/src/storage/git-json.store.ts`, `packages/core/tests/git-json.store.test.ts` | `FROZEN` |
| `2.4` | SQLite WAL History Store | `packages/core/src/storage/sqlite.store.ts`, `packages/core/tests/sqlite.store.test.ts` | `FROZEN` |
| `2.5` | Swappable History Store Factory | `packages/core/src/storage/store.factory.ts`, `packages/core/tests/store.factory.test.ts` | `FROZEN` |
| `2.6` | Media Processor (`hybrid` WebP Resize & `offline` Base64) | `packages/core/src/media/processor.ts`, `packages/core/tests/processor.test.ts` | `FROZEN` |
| `2.7` | Core Barrel Exports Update *(Contract Extension)* | `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` | `FROZEN` |

### Phase 3 Micro-Task TODO List

| Task | Description | Target File(s) | Status |
| :--- | :--- | :--- | :--- |
| `3.1` | Run-to-Run Diff Engine | `packages/core/src/analytics/diff.engine.ts`, `packages/core/tests/diff.engine.test.ts` | `FROZEN` |
| `3.2` | Flakiness & Trend Calculator | `packages/core/src/analytics/trends.engine.ts`, `packages/core/tests/trends.engine.test.ts` | `FROZEN` |
| `3.3` | Two-Tier Payload Schemas & Fault-Isolated Builder | `packages/core/src/analytics/payload.builder.ts`, `packages/core/tests/payload.builder.test.ts` | `FROZEN` |
| `3.4` | Gzip Base64 Serializer & Size Budget Guard | `packages/core/src/analytics/gzip.serializer.ts`, `packages/core/tests/gzip.serializer.test.ts` | `FROZEN` |
| `3.5` | Core Barrel Exports Update *(Contract Extension)* | `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` | `FROZEN` |

### Phase 4 Micro-Task TODO List

| Task | Description | Target File(s) | Status |
| :--- | :--- | :--- | :--- |
| `4.1` | Dashboard Workspace, Single-File Vite & Tailwind Configuration | `packages/dashboard/package.json`, `packages/dashboard/tsconfig.json`, `packages/dashboard/vite.config.ts`, `packages/dashboard/tailwind.config.ts`, `packages/dashboard/postcss.config.cjs`, `packages/dashboard/index.html`, `packages/dashboard/src/index.css` | `FROZEN` |
| `4.2` | Browser Gzip Payload Decompressor & Formatting Helpers | `packages/dashboard/src/utils/decompress.ts`, `packages/dashboard/tests/decompress.test.ts` | `FROZEN` |
| `4.3` | Status/Diff Badges & Team Health Card Components | `packages/dashboard/src/components/DiffBadge.tsx`, `packages/dashboard/src/components/HealthCard.tsx`, `packages/dashboard/tests/HealthCard.test.tsx` | `FROZEN` |
| `4.4` | Interactive SVG Pass-Rate, Failure & Duration Trend Charts | `packages/dashboard/src/components/TrendChart.tsx`, `packages/dashboard/tests/TrendChart.test.tsx` | `FROZEN` |
| `4.5` | Failure Triage Modal & Inspector Split Panel | `packages/dashboard/src/components/FailureModal.tsx`, `packages/dashboard/src/views/TriageInspector.tsx`, `packages/dashboard/tests/TriageInspector.test.tsx` | `FROZEN` |
| `4.6` | Executive Overview & Dynamic Environment Filter View | `packages/dashboard/src/views/ExecutiveOverview.tsx`, `packages/dashboard/tests/ExecutiveOverview.test.tsx` | `FROZEN` |
| `4.7` | Team Drill-Down Timeline, Flaky Table & Diff Filters View | `packages/dashboard/src/views/TeamDrillDown.tsx`, `packages/dashboard/tests/TeamDrillDown.test.tsx` | `FROZEN` |
| `4.8` | Root Dashboard App, Entrypoint & Standalone Single-File Build | `packages/dashboard/src/App.tsx`, `packages/dashboard/src/main.tsx`, `packages/dashboard/tests/App.test.tsx` | `FROZEN` |

### Phase 5 Micro-Task TODO List

| Task | Description | Target File(s) | Status |
| :--- | :--- | :--- | :--- |
| `5.1` | CLI Workspace Manifest, Strict TS Config & Shared CLI Utilities | `packages/cli/package.json`, `packages/cli/tsconfig.json`, `packages/cli/src/cli-utils.ts`, `packages/cli/tests/cli-utils.test.ts` | `FROZEN` |
| `5.2` | `validate-rules` & `compact` CLI Command Modules | `packages/cli/src/commands/validate-rules.ts`, `packages/cli/src/commands/compact.ts`, `packages/cli/tests/validate-compact.test.ts` | `FROZEN` |
| `5.3` | `ingest` CLI Command (Glob Shard Merge, Redact, Classify & Media) | `packages/cli/src/commands/ingest.ts`, `packages/cli/tests/ingest.test.ts` | `FROZEN` |
| `5.4` | `build` CLI Command (Fault-Isolated Two-Tier Analytics & HTML Writer) | `packages/cli/src/commands/build.ts`, `packages/cli/tests/build.test.ts` | `FROZEN` |
| `5.5` | Commander CLI Entrypoint, Shebang Build & Dual Execution Check | `packages/cli/src/index.ts`, `packages/cli/tests/index.test.ts` | `FROZEN` |
| `5.6` | Full End-to-End Multi-Team Smoke Test (`QA`/`SIT`/`UAT`/`PPE` HTML) | `packages/cli/tests/e2e-pipeline.test.ts` | `FROZEN` |
| `5.7` | Enterprise Onboarding & CI Pipeline Documentation | `docs/onboarding.md` | `FROZEN` |

---

## 3. Completed Tasks Log

| Task | Summary | File(s) | Validation Verdict |
| :--- | :--- | :--- | :--- |
| `0.1` | Initialized SFIP persistent state tracker at repository root | `PROGRESS.md` | `PASS` |
| `0.2` | Created root NPM workspaces manifest, CLI `bin`, scripts, and shared devDependencies | `package.json` | `PASS` |
| `0.3` | Created shared strict TypeScript configuration (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `NodeNext`) | `tsconfig.base.json` | `PASS` |
| `0.4` | Created root Vitest workspace configuration targeting `packages/*/tests/**/*.test.{ts,tsx}` | `vitest.config.ts` | `PASS` |
| `0.5` | Created `@org/central-report-core` workspace manifest with ESM exports and `zod` dependency | `packages/core/package.json` | `PASS` |
| `0.6` | Created `packages/core/tsconfig.json` extending `tsconfig.base.json` with `rootDir: "src"` and `outDir: "dist"` | `packages/core/tsconfig.json` | `PASS` |
| `0.7` | Implemented structured error classes (`CentralReportError`, `ValidationError`, `IngestionError`, `StorageConcurrencyError`), `Result` helpers, and 8 passing Vitest unit tests | `packages/core/src/errors.ts`, `packages/core/tests/errors.test.ts` | `PASS` |
| `0.8` | Implemented pure Zod config schema, extensible uppercase environment resolver, regex safety validation, and 8 passing Vitest unit tests | `packages/core/src/schema/report-config.schema.ts`, `packages/core/tests/report-config.schema.test.ts` | `PASS` |
| `0.9` | Created default central engine configuration validated cleanly by `parseReportConfigJson` | `report.config.json` | `PASS` |
| `0.10` | Created starter 10-rule Playwright failure classification rulebook (`ENV_ISSUE`, `SCRIPT_ISSUE`, `APP_BUG`) | `rules/classification.rules.json` | `PASS` |
| `1.1` | Implemented cross-platform path normalizer, deterministic SHA-256 `testId` generator, and 5 passing Vitest unit tests | `packages/core/src/schema/test-id.ts`, `packages/core/tests/test-id.test.ts` | `PASS` |
| `1.2` | Implemented all Section 5 canonical TS contracts, strict Zod boundary schemas, `computeRunSummary`, JSON parsers, and 5 passing Vitest unit tests | `packages/core/src/schema/canonical.schema.ts`, `packages/core/tests/canonical.schema.test.ts` | `PASS` |
| `1.3` | Implemented pure secret redactor middleware masking Bearer/Basic/JWT/API-key/password/URL creds + custom config patterns with 6 passing Vitest unit tests | `packages/core/src/security/redactor.ts`, `packages/core/tests/redactor.test.ts` | `PASS` |
| `1.4` | Implemented Zod classification rulebook validator, regex safety/uniqueness checks, ascending priority sorter, and 4 passing Vitest unit tests | `packages/core/src/classifier/rule-validator.ts`, `packages/core/tests/rule-validator.test.ts` | `PASS` |
| `1.5` | Implemented deterministic priority-sorted rule classifier (`SCRIPT_ISSUE`, `APP_BUG`, `ENV_ISSUE`, `UNKNOWN`), stateless RegExp handling, and 5 passing Vitest unit tests | `packages/core/src/classifier/rule-engine.ts`, `packages/core/tests/rule-engine.test.ts` | `PASS` |
| `1.6` | Implemented pure AdapterContext validator, cross-platform `runId` generator, deterministic shard test merger, and 5 passing Vitest unit tests | `packages/core/src/adapters/adapter.utils.ts`, `packages/core/tests/adapter.utils.test.ts` | `PASS` |
| `1.7` | Implemented `PlaywrightAdapter` (parallel suites, multi-attempt retries/`FLAKY`, shard merging, ANSI stripping, attachment extraction), 2 JSON fixtures, and 4 passing Vitest unit tests | `packages/core/src/adapters/playwright.adapter.ts`, `packages/core/tests/playwright.adapter.test.ts`, `packages/core/tests/fixtures/*.json` | `PASS` |
| `1.8` | Exposed `@org/central-report-core` public barrel exports, verified `61` ESM exports, and passed end-to-end Phase 1 barrel integration test | `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` | `PASS` |
| `2.1` | Added `better-sqlite3`, `sharp`, and `@types/better-sqlite3` to `packages/core/package.json`; verified native binary load & all 51 tests pass | `packages/core/package.json`, `package-lock.json` | `PASS` |
| `2.2` | Implemented storage path safety validation, deterministic chronological run sorting, per-team grouping/limiting, exponential backoff, and structured warning logger with 4 passing Vitest unit tests | `packages/core/src/storage/store.utils.ts`, `packages/core/tests/store.utils.test.ts` | `PASS` |
| `2.3` | Implemented `GitJsonHistoryStore` (`history/<project>/<team>/<runId>.json`, atomic temp+rename writes, `pull --rebase && push` retry loop, fault-isolated reads, pruning, `commit-tree` compaction) with 4 passing Vitest tests | `packages/core/src/storage/git-json.store.ts`, `packages/core/tests/git-json.store.test.ts` | `PASS` |
| `2.4` | Implemented `SqliteHistoryStore` (`better-sqlite3`, WAL mode, `busy_timeout = 5000`, `SQLITE_BUSY` retry, fault-isolated reads, atomic pruning, `VACUUM` compact) with 4 passing Vitest tests | `packages/core/src/storage/sqlite.store.ts`, `packages/core/tests/sqlite.store.test.ts` | `PASS` |
| `2.5` | Implemented `createHistoryStore` factory and `closeHistoryStore` helper swapping between `git-json` and `sqlite` via `ReportConfig` with 2 passing Vitest tests | `packages/core/src/storage/store.factory.ts`, `packages/core/tests/store.factory.test.ts` | `PASS` |
| `2.6` | Implemented Sharp-powered `processRunMedia` (`hybrid` <=1024px WebP Base64 + CI artifact linking, `offline` Base64, traversal/missing-file resilience) with 3 passing Vitest tests | `packages/core/src/media/processor.ts`, `packages/core/tests/processor.test.ts` | `PASS` |
| `2.7` | Extended `@org/central-report-core` barrel exports (`78` runtime exports) with Phase 2 storage/media APIs and integration test (`69/69` passing) | `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` | `PASS` |
| `3.1` | Implemented pure scoped Run-to-Run Diff Engine (`NEW_FAIL`, `FIXED`, `EXISTING_FAIL`, `STABLE`) with 3 passing Vitest tests | `packages/core/src/analytics/diff.engine.ts`, `packages/core/tests/diff.engine.test.ts` | `PASS` |
| `3.2` | Implemented pure chronological `TrendPoint` calculator and rolling-window per-`testId` flakiness engine with 2 passing Vitest tests | `packages/core/src/analytics/trends.engine.ts`, `packages/core/tests/trends.engine.test.ts` | `PASS` |
| `3.3` | Implemented Two-Tier `DashboardPayload` Zod schema, Tier 1/Tier 2 stream compilation, dynamic environment ordering, and fault-isolated builder with 3 passing Vitest tests | `packages/core/src/analytics/payload.builder.ts`, `packages/core/tests/payload.builder.test.ts` | `PASS` |
| `3.4` | Implemented `zlib.gzipSync` -> Base64 serializer, bounded `gunzipSync` + Zod deserializer, HTML template embedder, and budget guard with 4 passing Vitest tests | `packages/core/src/analytics/gzip.serializer.ts`, `packages/core/tests/gzip.serializer.test.ts` | `PASS` |
| `3.5` | Extended `@org/central-report-core` barrel exports with Phase 3 analytics/gzip APIs (95 runtime exports) and added full multi-run store -> gzip HTML payload round-trip test (3 index tests; 82 total) | `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` | `PASS` |
| `4.1` | Configured `@org/central-report-dashboard` workspace with React 18, Tailwind CSS v3, `vite-plugin-singlefile`, strict browser `tsconfig`, and HTML shell containing `PAYLOAD_SCRIPT_PLACEHOLDER`; installed deps cleanly & verified CSS/Vite/Vitest | `packages/dashboard/*`, `package-lock.json` | `PASS` |
| `4.2` | Implemented browser `DecompressionStream('gzip')` Base64 loader, `BrowserDashboardPayloadSchema` Zod boundary guard, byte-limit protection, URL/image XSS sanitizers, and formatters with 4 passing JSDOM Vitest tests (86/86 total) | `packages/dashboard/src/utils/decompress.ts`, `packages/dashboard/tests/decompress.test.ts` | `PASS` |
| `4.3` | Implemented accessible `DiffBadge`, `ClassificationBadge`, `TestStatusBadge`, `EnvironmentBadge`, and `HealthCard` components with progress gauge, failure/diff badges, branch/history metadata, and 3 passing JSDOM tests (89/89 total) | `packages/dashboard/src/components/DiffBadge.tsx`, `packages/dashboard/src/components/HealthCard.tsx`, `packages/dashboard/tests/HealthCard.test.tsx` | `PASS` |
| `4.4` | Implemented zero-dependency responsive SVG `TrendChart` rendering pass rate, categorized failure bars, duration line, and synchronized hover/focus/click run inspector with 3 passing JSDOM tests (92/92 total) | `packages/dashboard/src/components/TrendChart.tsx`, `packages/dashboard/tests/TrendChart.test.tsx` | `PASS` |
| `4.5` | Implemented split-panel `TriageInspector` and accessible `FailureModal` dialog (classification, matched rule, diagnosis, suggested action, collapsible stack trace, sanitized screenshot/CI links, Prev/Next/Escape controls) with 3 passing JSDOM tests (95/95 total) | `packages/dashboard/src/components/FailureModal.tsx`, `packages/dashboard/src/views/TriageInspector.tsx`, `packages/dashboard/tests/TriageInspector.test.tsx` | `PASS` |
| `4.6` | Implemented `ExecutiveOverview` dashboard view with global/sliced KPIs, category distribution bar, diff impact summary, fault-isolated build warning alert, dynamic Environment filter pills, project/search/failing filters, and `HealthCard` grid with 2 passing JSDOM tests (97/97 total) | `packages/dashboard/src/views/ExecutiveOverview.tsx`, `packages/dashboard/tests/ExecutiveOverview.test.tsx` | `PASS` |
| `4.7` | Implemented `TeamDrillDown` view with rolling Tier-1/Tier-2 history timeline, `TrendChart`, flaky watchlist table, Run-to-Run Diff quick filters, category/text filters, sibling env switching, and `FailureModal` triage loop with 2 passing JSDOM tests (99/99 total) | `packages/dashboard/src/views/TeamDrillDown.tsx`, `packages/dashboard/tests/TeamDrillDown.test.tsx` | `PASS` |
| `4.8` | Implemented root `App`, `main.tsx` entrypoint, single-file `vite build` (`dist/index.html` 280.76 kB inlined preserving `#central-report-data`), and end-to-end decompression/navigation JSDOM tests (101/101 total) | `packages/dashboard/src/App.tsx`, `packages/dashboard/src/main.tsx`, `packages/dashboard/tests/App.test.tsx`, `packages/dashboard/dist/index.html` | `PASS` |
| `5.1` | Configured `@org/central-report-cli` workspace (`commander`, `tinyglobby`, strict TypeScript) and implemented config/rulebook loaders, Windows+POSIX glob shard expansion, atomic writer, and template resolver with 3 passing Vitest tests (104/104 total) | `packages/cli/package.json`, `packages/cli/tsconfig.json`, `packages/cli/src/cli-utils.ts`, `packages/cli/tests/cli-utils.test.ts`, `package-lock.json` | `PASS` |
| `5.2` | Implemented `runValidateRulesCommand` (starter + standalone rulebook schema/regex validation) and `runCompactCommand` (SQLite VACUUM & Git commit-tree branch squash) with 3 passing Vitest tests (107/107 total) | `packages/cli/src/commands/validate-rules.ts`, `packages/cli/src/commands/compact.ts`, `packages/cli/tests/validate-compact.test.ts` | `PASS` |
| `5.3` | Implemented `runIngestCommand` merging sharded globs, normalizing custom environments, masking built-in & custom secrets, classifying failures, compressing Sharp WebP screenshots, saving to Git/SQLite, and pruning retention with 2 passing Vitest tests (109/109 total) | `packages/cli/src/commands/ingest.ts`, `packages/cli/tests/ingest.test.ts` | `PASS` |
| `5.4` | Implemented `runBuildCommand` (fault-isolated `getAllRuns`, Two-Tier analytics, gzip serialization, atomic standalone HTML injection, `maxHtmlBytes` budget enforcement) and hardened approved `validate-compact.test.ts` `30s` Git timeout (`111/111` total tests passing) | `packages/cli/src/commands/build.ts`, `packages/cli/tests/build.test.ts`, `packages/cli/tests/validate-compact.test.ts` | `PASS` |
| `5.5` | Implemented Commander CLI (`ingest`, `build`, `validate-rules`, `compact`), compiled `dist/index.js` with `#!/usr/bin/env node`, symlink-safe entrypoint detection, and verified both `node dist/index.js` and `tsx src/index.ts` execution (`113/113` total tests passing) | `packages/cli/src/index.ts`, `packages/cli/tests/index.test.ts` | `PASS` |
| `5.6` | Verified full E2E pipeline: multi-team Playwright shards across `QA`/`SIT`/`UAT`/`PPE`/`PERF`, redaction, classification, Sharp <=1024px WebP resize, Git corrupt-file fault isolation & compact, `central-report build` < 5MB, and live React DOM rendering (`114/114` total passing) | `packages/cli/tests/e2e-pipeline.test.ts` | `PASS` |
| `5.7` | Authored 5-minute team onboarding guide (`docs/onboarding.md` covering QMetry JUnit coexistence, sharding, NPM `npx` + `git clone --depth=1` execution, GitHub Actions & Jenkins snippets, compaction, config/rules) and passed full workspace typecheck, build, 114/114 Vitest tests & CLI validation | `docs/onboarding.md` | `PASS` |

---

## 4. Frozen Modules Registry

* `0.1` — `PROGRESS.md` *(Living governance tracker updated after each validated micro-task; ACK'd)*
* `0.2` — `package.json` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.3` — `tsconfig.base.json` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.4` — `vitest.config.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.5` — `packages/core/package.json` *(FROZEN — Extended in `2.1`, re-frozen `PASS` & ACK'd)*
* `2.2` — `packages/core/src/storage/store.utils.ts`, `packages/core/tests/store.utils.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `2.3` — `packages/core/src/storage/git-json.store.ts`, `packages/core/tests/git-json.store.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `2.4` — `packages/core/src/storage/sqlite.store.ts`, `packages/core/tests/sqlite.store.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `2.5` — `packages/core/src/storage/store.factory.ts`, `packages/core/tests/store.factory.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `2.6` — `packages/core/src/media/processor.ts`, `packages/core/tests/processor.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.8` — `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` *(FROZEN — Extended in `2.7` & `3.5`, re-frozen `PASS` & ACK'd)*
* `3.1` — `packages/core/src/analytics/diff.engine.ts`, `packages/core/tests/diff.engine.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `3.2` — `packages/core/src/analytics/trends.engine.ts`, `packages/core/tests/trends.engine.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `3.3` — `packages/core/src/analytics/payload.builder.ts`, `packages/core/tests/payload.builder.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `3.4` — `packages/core/src/analytics/gzip.serializer.ts`, `packages/core/tests/gzip.serializer.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `3.5` — `packages/core/src/index.ts`, `packages/core/tests/index.test.ts` *(FROZEN — Contract extension validated `PASS` & ACK'd)*
* `4.1` — `packages/dashboard/package.json`, `packages/dashboard/tsconfig.json`, `packages/dashboard/vite.config.ts`, `packages/dashboard/tailwind.config.ts`, `packages/dashboard/postcss.config.cjs`, `packages/dashboard/index.html`, `packages/dashboard/src/index.css` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.2` — `packages/dashboard/src/utils/decompress.ts`, `packages/dashboard/tests/decompress.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.3` — `packages/dashboard/src/components/DiffBadge.tsx`, `packages/dashboard/src/components/HealthCard.tsx`, `packages/dashboard/tests/HealthCard.test.tsx` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.4` — `packages/dashboard/src/components/TrendChart.tsx`, `packages/dashboard/tests/TrendChart.test.tsx` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.5` — `packages/dashboard/src/components/FailureModal.tsx`, `packages/dashboard/src/views/TriageInspector.tsx`, `packages/dashboard/tests/TriageInspector.test.tsx` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.6` — `packages/dashboard/src/views/ExecutiveOverview.tsx`, `packages/dashboard/tests/ExecutiveOverview.test.tsx` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.7` — `packages/dashboard/src/views/TeamDrillDown.tsx`, `packages/dashboard/tests/TeamDrillDown.test.tsx` *(FROZEN — Validated `PASS` & ACK'd)*
* `4.8` — `packages/dashboard/src/App.tsx`, `packages/dashboard/src/main.tsx`, `packages/dashboard/tests/App.test.tsx` *(FROZEN — Validated `PASS` & ACK'd)*
* `5.1` — `packages/cli/package.json`, `packages/cli/tsconfig.json`, `packages/cli/src/cli-utils.ts`, `packages/cli/tests/cli-utils.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `5.2` — `packages/cli/src/commands/validate-rules.ts`, `packages/cli/src/commands/compact.ts`, `packages/cli/tests/validate-compact.test.ts` *(FROZEN — Test timeout hardened `PASS` & re-frozen)*
* `5.3` — `packages/cli/src/commands/ingest.ts`, `packages/cli/tests/ingest.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `5.4` — `packages/cli/src/commands/build.ts`, `packages/cli/tests/build.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `5.5` — `packages/cli/src/index.ts`, `packages/cli/tests/index.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `5.6` — `packages/cli/tests/e2e-pipeline.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `5.7` — `docs/onboarding.md` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.6` — `packages/core/tsconfig.json` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.7` — `packages/core/src/errors.ts`, `packages/core/tests/errors.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.8` — `packages/core/src/schema/report-config.schema.ts`, `packages/core/tests/report-config.schema.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.9` — `report.config.json` *(FROZEN — Validated `PASS` & ACK'd)*
* `0.10` — `rules/classification.rules.json` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.1` — `packages/core/src/schema/test-id.ts`, `packages/core/tests/test-id.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.2` — `packages/core/src/schema/canonical.schema.ts`, `packages/core/tests/canonical.schema.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.3` — `packages/core/src/security/redactor.ts`, `packages/core/tests/redactor.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.4` — `packages/core/src/classifier/rule-validator.ts`, `packages/core/tests/rule-validator.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.5` — `packages/core/src/classifier/rule-engine.ts`, `packages/core/tests/rule-engine.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.6` — `packages/core/src/adapters/adapter.utils.ts`, `packages/core/tests/adapter.utils.test.ts` *(FROZEN — Validated `PASS` & ACK'd)*
* `1.7` — `packages/core/src/adapters/playwright.adapter.ts`, `packages/core/tests/playwright.adapter.test.ts`, `packages/core/tests/fixtures/playwright-shard-1.json`, `packages/core/tests/fixtures/playwright-shard-2.json` *(FROZEN — Validated `PASS` & ACK'd)*

