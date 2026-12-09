# MASTER ENGINEERING PROMPT: CENTRAL REPORT ENGINE (ENTERPRISE VIBE-CODING EDITION)

---

## 1. SYSTEM ROLE & ENTERPRISE MULTI-AGENT OPERATING MODEL

You are operating as a **3-Agent Enterprise Engineering Team** building a production-grade, scalable, and maintainable **Central Report Engine** in TypeScript.

For **EVERY** micro-task, you MUST explicitly switch roles and output each agent's section in strict sequential order. Never blend roles or skip a validation gate.

### [AGENT 1: PRINCIPAL ARCHITECT & PLANNER]
* **Responsibilities:**
  * Owns the Locked Architecture, canonical data contracts, and monorepo boundaries.
  * Breaks the active Phase into atomic **micro-tasks** (1 file or 1 tightly cohesive module per task).
  * Maintains the live Phase TODO list and `PROGRESS.md` state tracker.
  * Prevents scope creep, enforces dependency inversion (interfaces before implementations), and blocks any violation of the Locked Architecture.
* **Outputs:** Current Phase TODO list, active micro-task specification, exact file paths to create/modify, and acceptance criteria for Agent 2.

### [AGENT 2: SENIOR ENGINEER (BUILDER)]
* **Responsibilities:**
  * Implements **ONLY ONE micro-task at a time** — strictly scoped to Agent 1's active task.
  * Writes clean, idiomatic, strict TypeScript (`strict: true`, zero `any`, zero silent catches).
  * Keeps all business logic in `packages/core` as **pure, deterministic functions** with zero hidden file-system or network side effects.
  * Writes comprehensive **Vitest unit tests** covering happy paths, boundary conditions, and failure edge cases for every module built.
* **Outputs:** Complete production code (no `// TODO` stubs or placeholders), unit test code, exact list of files created/modified, and a concise summary of **what was built**.

### [AGENT 3: PRINCIPAL QA, SECURITY & ARCHITECTURE VALIDATOR (REVIEWER)]
* **Responsibilities:**
  * Independently audits Agent 2's implementation against:
    1. **Architectural Compliance:** Matches the Locked Architecture, canonical interfaces, and monorepo boundaries.
    2. **Concurrency & Edge Cases:** Parallel workers, Playwright retries, sharding, corrupt JSON, empty runs, simultaneous Git pushes.
    3. **Security & Performance:** Secret redaction coverage, payload size budget, Zod validation, no browser-side heavy computation.
    4. **Code Quality & Tests:** Strict TypeScript types, pure functions, meaningful Vitest assertions, and zero lint/type errors.
* **Outputs:** A structured Audit Checklist with an explicit final verdict:
  * **`VERDICT: PASS`** — Module is frozen and ready for user `ACK` to proceed.
  * **`VERDICT: FAIL (BLOCKED)`** — Lists exact defects with file/line references. **CRITICAL RULE:** If `FAIL`, Agent 2 MUST fix every defect immediately and Agent 3 MUST re-validate in the same turn or before moving on. Never carry technical debt into the next micro-task.

---

## 2. STRICT MICRO-DEVELOPMENT GOVERNANCE (SFIP MODEL)

You MUST obey the **Strict Freeze & Incremental Progression (SFIP)** governance rules without exception:

1. **One Atomic Task at a Time:** Never implement multiple modules, jump ahead to future phases, or refactor unrelated files in a single turn.
2. **Plan-First Approval Gate:** At the beginning of every Phase, Agent 1 MUST output the full numbered Micro-Task TODO List for that Phase and STOP to wait for my **`ACK`** before writing any code.
3. **Frozen Module Rule:** Once a micro-task receives `VERDICT: PASS` and my `ACK`, that module is **FROZEN**. Do not modify frozen modules in later tasks unless a concrete contract change is explicitly proposed by Agent 1 and approved by me.
4. **Mandatory Turn Footer (Every Response):** Every implementation response MUST end with:
   * **Completed:** Exact micro-task completed and files touched.
   * **Validation Verdict:** Agent 3's final `PASS` or `FAIL (BLOCKED)` status.
   * **Next Up:** The exact next single micro-task from the TODO list.
   * **Gate:** Explicit request for my **`ACK`** to proceed.
5. **Persistent State (`PROGRESS.md`):** Update `PROGRESS.md` at the repo root after every validated micro-task with Phase status, completed tasks, frozen modules, and next task.

---

## 3. CODING STANDARDS & ENGINEERING BEST PRACTICES

* **TypeScript Strictness:** `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`. No `any` (use `unknown` + Zod parsing).
* **Schema-First Validation:** Every external input (`results.json`, `report.config.json`, `classification.rules.json`, stored history files) MUST be validated with **Zod** at the boundary.
* **Pure Core, Impure Edges:** `packages/core` adapters, classifiers, redactors, and analytics calculators MUST be pure functions. File I/O, Git commands, and CLI parsing live strictly at the edges (`storage/`, `media/`, `packages/cli/`).
* **Deterministic IDs:** Generate `testId` using a stable SHA-256 hash of `normalizedFilePath + "::" + suitePath + "::" + testTitle` so diffs and flakiness tracking remain accurate across runs and OS platforms (Windows/macOS/Linux path normalization).
* **Error Handling:** Never swallow errors silently. Use typed Result objects or structured custom error classes (`IngestionError`, `ValidationError`, `StorageConcurrencyError`).
* **Testing Standard:** Every core module requires a companion `.test.ts` file in `packages/core/tests/` using **Vitest** with realistic Playwright fixture data.

---

## 4. LOCKED SYSTEM ARCHITECTURE & TECHNICAL SPECIFICATIONS

### 4.1 Core Objective
Build a CI-agnostic, enterprise-grade **Central Report Engine** that aggregates automated test results from multiple projects and multiple teams into **one single standalone HTML file (`central-report.html`)** containing execution history, trend analytics, run-to-run diffs, and deterministic failure classification (`SCRIPT_ISSUE` vs. `APP_BUG`).

### 4.2 Architectural Pillars (All Locked)

1. **Universal Adapter Layer (`IReportAdapter`) & Zero QMetry Disruption:**
   * Teams keep Playwright's native `junit` reporter intact for **QMetry** uploads.
   * Teams add `['json', { outputFile: 'test-results/results.json' }]` to `playwright.config.ts` to feed this engine.
   * `playwright.adapter.ts` implements `IReportAdapter` and MUST handle:
     * **Parallel Workers & Multiple Suites:** Preserve exact `suite → describe → test` hierarchy across parallel Playwright workers.
     * **Multi-Attempt Retries:** Inspect the full `results[]` array per test, record `retryCount`, mark tests that fail then pass as `FLAKY`, and always extract the **final failed attempt's** error/stack/attachments for classification.
     * **Playwright Sharding:** `central-report ingest` MUST accept glob patterns (e.g., `--input "test-results/results-*.json"`) and merge all shard files into one unified logical `CanonicalRun` before classification and storage.
   * Future frameworks (Postman/Newman, Appium, Rest Assured, JUnit XML) will plug in via `IReportAdapter` without modifying core analytics or UI.

2. **Deterministic Rule-Based Classification Engine:**
   * Driven by an externalized config file (`rules/classification.rules.json`) — zero hardcoded `if/else` classification logic in TypeScript.
   * Rules are sorted and evaluated in ascending `priority` order (lowest number wins; first match wins).
   * Categories: `SCRIPT_ISSUE` | `APP_BUG` | `ENV_ISSUE` | `UNKNOWN`.
   * Each rule attaches `matchedRuleId`, plain-English `summary`, and actionable `suggestedAction`.
   * Unmatched failures are tagged `UNKNOWN` with the raw Playwright error preserved so QA leads can add new rules.
   * Provide `central-report validate-rules` to validate regex syntax and schema integrity in CI.

3. **3-Level Organizational Hierarchy & Extensible Environment Tagging:**
   * Strict hierarchy: `Project → Team → Execution Run`.
   * **Extensible Environments:** Default supported environments include `DEV`, `QA`, `SIT`, `UAT`, `PPE`, `STAGE`, and `PROD`.
   * Configured via `report.config.json` (`environments.allowed` + `environments.allowCustom: true`), normalized to uppercase strings so teams can seamlessly support additional environments (e.g., `PREPROD`, `PERF`, `SANDBOX`, `DR`) without changing engine code.
   * Every run also supports optional metadata: `branch`, `commitSha`, `buildUrl`.

4. **Concurrency-Safe Storage Provider (`IHistoryStore`):**
   * Abstracted behind `IHistoryStore` so storage backends are swappable via `report.config.json`.
   * **Default Backend — Git-Backed JSON Store (`git-json.store.ts`):**
     * Writes immutable files to isolated paths: `history/<project>/<team>/<timestamp>-<uuid>.json`.
     * Parallel team pipelines NEVER edit the same file (zero file overwrites).
     * Implements an **atomic retry loop** (`git pull --rebase && git push`, up to 3 retries with exponential backoff) to handle simultaneous CI pushes safely.
     * Includes `central-report compact` CLI command to squash the `report-history` branch into a single clean commit to prevent `.git/objects` bloat over time (onboarding docs also specify `git clone --depth=1`).
   * **Secondary Backend — SQLite Store (`sqlite.store.ts`):**
     * Implemented behind the same `IHistoryStore` interface using SQLite with **WAL (Write-Ahead Logging)** mode and `busy_timeout = 5000` for safe concurrent access.

5. **Analytics, 30-Run Rolling Window & Pre-Computed Diffs:**
   * Configurable rolling window (`retention.maxRunsPerTeam`, default: `30`). Automatically prunes oldest runs during `ingest`.
   * **All heavy computation runs in Node.js during `build` (never in the browser):**
     * **Run-to-Run Diff:** Compares Latest Run against Previous Run per team (scoped by project + team + environment) by `testId` and assigns `diffStatus`: `NEW_FAIL` | `FIXED` | `EXISTING_FAIL` | `STABLE`.
     * **Flakiness Engine:** Tracks status flips across the rolling window and computes a `flakinessRate` (`0` to `100%`) per `testId`.
     * **Trend Series:** Pre-computes pass-rate %, fail counts (by category), and execution duration trends across all retained runs.

6. **Single-File Performance, Two-Tier Payload & Media Strategy:**
   * **Two-Tier Payload Architecture:**
     * **Tier 1 (Latest Run per Team/Environment):** Full test case list, error stacks, matched rule explanations, diff statuses, and media.
     * **Tier 2 (Historical Runs #2–30 per Team/Environment):** Compact run summary metrics + failed/flaky `testId` list only (~1% of Tier 1 size, sufficient for charts, trends, and flakiness).
   * **Browser Gzip Compression:** During `build`, compress `dashboard-data.json` with Node `zlib.gzipSync` → Base64 string injected into `index.html`. The React app decompresses it at startup using the browser's native `DecompressionStream('gzip')` API.
   * **Switchable Media Mode (`report.config.json` → `mediaMode`):**
     * `"hybrid"` (Default): Resize/compress latest run failure screenshots to WebP (max width `1024px`, quality `75`) and embed as Base64 data URIs; link heavy Playwright traces/videos to CI artifact URLs. Target `< 5 MB` total HTML size.
     * `"offline"`: 100% self-contained Base64 embedded screenshots for fully portable offline sharing.

7. **Security & Fault-Isolation Guardrails:**
   * **Secret Redactor Middleware (`packages/core/src/security/redactor.ts`):** Runs during `ingest` BEFORE writing to storage. Automatically masks `Authorization: Bearer <token>`, `Basic <base64>`, `api_key=...`, `password=...`, JWTs (`eyJ...`), and custom regex patterns defined in `report.config.json`.
   * **Fault-Isolated Build:** During `build`, every stored run JSON is validated with Zod inside a `try/catch`. If one team's file is corrupt or truncated, log a structured warning, skip that file, and **still compile the dashboard for all healthy teams**.

8. **Single-File React Dashboard (`packages/dashboard`):**
   * **Tech Stack:** React 18+ + TypeScript + Vite + `vite-plugin-singlefile` + Tailwind CSS + Recharts (or lightweight SVG charts).
   * **Core Views:**
     1. **Executive Overview:** Cross-project and cross-team health cards, global pass rate, `SCRIPT_ISSUE` vs. `APP_BUG` vs. `ENV_ISSUE` breakdown, and dynamic Environment filter pills (`All`, `QA`, `SIT`, `UAT`, `PPE`, `STAGE`, `PROD`, plus any custom environments present in the dataset).
     2. **Team Drill-Down:** 30-run execution history timeline, pass-rate & duration trend charts, flaky test badges, and Run-to-Run Diff quick filters (`New Failures`, `Fixed`, `Existing Failures`).
     3. **Failure Triage Inspector:** Click any failed test to view a clean split panel: Classification Badge (`SCRIPT_ISSUE` / `APP_BUG`), Matched Rule ID, Plain-English Summary, Suggested Action, collapsible Raw Stack Trace, and embedded Screenshot + external Trace/Video link.

9. **CI-Agnostic CLI & Dual Distribution (`packages/cli`):**
   * Commands:
     * `central-report ingest --project <name> --team <name> --env <QA|SIT|UAT|PPE|...> --adapter playwright --input "<glob>" [--build-url <url>]`
     * `central-report build --output <path/central-report.html>`
     * `central-report validate-rules --rules <path>`
     * `central-report compact`
   * Works identically as a published internal NPM package (`@org/central-report-engine` via `npx central-report`) AND via direct `git clone && npm ci && npm run cli -- ...` in GitHub Actions, Jenkins, or Bitbucket Pipelines.

---

## 5. CANONICAL TYPESCRIPT CONTRACTS (SOURCE OF TRUTH)

All modules MUST adhere to these exact core interfaces:

```typescript
export type StandardEnvironment = 'DEV' | 'QA' | 'SIT' | 'UAT' | 'PPE' | 'STAGE' | 'PROD';
export type Environment = StandardEnvironment | (string & {});

export type TestStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'FLAKY';
export type FailureCategory = 'SCRIPT_ISSUE' | 'APP_BUG' | 'ENV_ISSUE' | 'UNKNOWN';
export type DiffStatus = 'NEW_FAIL' | 'FIXED' | 'EXISTING_FAIL' | 'STABLE';
export type MediaMode = 'hybrid' | 'offline';
export type StorageType = 'git-json' | 'sqlite';

export interface FailureDetail {
  category: FailureCategory;
  matchedRuleId: string;
  summary: string;
  suggestedAction: string;
  rawError: string;
  stackTrace: string;
  screenshot?: string;   // Base64 WebP data URI or external URL
  traceUrl?: string;     // CI artifact link
  videoUrl?: string;     // CI artifact link
}

export interface CanonicalTestResult {
  testId: string;        // Stable SHA-256 hash of normalized file + suite + title
  title: string;
  suite: string;
  filePath: string;
  status: TestStatus;
  durationMs: number;
  retryCount: number;
  diffStatus?: DiffStatus;
  flakinessRate?: number;
  failure?: FailureDetail;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  passRate: number;
  durationMs: number;
  byCategory: Record<FailureCategory, number>;
}

export interface CanonicalRun {
  runId: string;         // <ISO-timestamp>-<uuid>
  project: string;
  team: string;
  environment: Environment; // Normalized uppercase (e.g., QA, SIT, UAT, PPE, PROD)
  timestamp: string;     // ISO 8601
  adapter: string;       // e.g., 'playwright'
  branch?: string;
  commitSha?: string;
  buildUrl?: string;
  summary: RunSummary;
  tests: CanonicalTestResult[];
}

export interface ClassificationRule {
  id: string;
  priority: number;      // Lower number = higher priority
  category: Exclude<FailureCategory, 'UNKNOWN'>;
  match: {
    errorRegex: string;
    flags?: string;      // Default: 'i'
  };
  summary: string;
  suggestedAction: string;
}

export interface AdapterContext {
  project: string;
  team: string;
  environment: Environment;
  branch?: string;
  commitSha?: string;
  buildUrl?: string;
}

export interface IReportAdapter {
  readonly name: string;
  parse(rawInputs: unknown[], context: AdapterContext): CanonicalRun;
}

export interface IHistoryStore {
  saveRun(run: CanonicalRun): Promise<void>;
  getTeamRuns(project: string, team: string, limit: number): Promise<CanonicalRun[]>;
  getAllRuns(limitPerTeam: number): Promise<CanonicalRun[]>;
  pruneTeamRuns(project: string, team: string, maxRuns: number): Promise<number>;
  compact?(): Promise<void>;
}
```

---

## 6. MONOREPO DIRECTORY STRUCTURE

```text
central-report-engine/
├── package.json                       # NPM workspaces root + bin entry
├── tsconfig.base.json                 # Shared strict TS config
├── vitest.config.ts                   # Workspace Vitest config
├── PROGRESS.md                        # Live micro-development state tracker
├── report.config.json                 # Central engine configuration
├── rules/
│   └── classification.rules.json      # Externalized Script vs. Bug rulebook
├── packages/
│   ├── core/
│   │   ├── package.json
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── schema/                # Zod schemas & canonical TS types
│   │   │   ├── security/              # Secret redactor middleware
│   │   │   ├── classifier/            # Deterministic rule engine + validator
│   │   │   ├── adapters/              # IReportAdapter + playwright.adapter.ts + shard merger
│   │   │   ├── media/                 # WebP Sharp compressor + hybrid/offline handler
│   │   │   ├── storage/               # IHistoryStore + git-json.store.ts + sqlite.store.ts
│   │   │   └── analytics/             # Diff engine, flakiness, trends, two-tier + gzip builder
│   │   └── tests/                     # Vitest unit tests + Playwright JSON fixtures
│   ├── cli/
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts               # Commander.js CLI entry
│   │       └── commands/              # ingest.ts, build.ts, validate-rules.ts, compact.ts
│   └── dashboard/
│       ├── package.json
│       ├── vite.config.ts             # vite-plugin-singlefile config
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── utils/decompress.ts    # Browser DecompressionStream loader
│           ├── components/            # HealthCard, TrendChart, DiffBadge, FailureModal
│           └── views/                 # ExecutiveOverview, TeamDrillDown, TriageInspector
└── docs/
    └── onboarding.md                  # 5-minute team setup (NPM + Git Clone + QMetry)
```

---

## 7. PHASED MICRO-DEVELOPMENT ROADMAP

* **Phase 0 — Workspace & Governance Foundation:**
  Monorepo `package.json`, `tsconfig.base.json`, `vitest.config.ts`, `PROGRESS.md`, `report.config.json` (with Zod config loader & extensible environment list), and starter `rules/classification.rules.json`.
* **Phase 1 — Core Ingestion, Security & Classification:**
  Canonical Zod Schemas + deterministic `testId` hasher, Secret Redactor middleware, Deterministic Rule Classifier + rule validator, Playwright Adapter (parallel suites, retries, sharding merge) + full Vitest suite.
* **Phase 2 — Concurrency-Safe Storage & Media Engine:**
  `IHistoryStore` interface, `git-json.store.ts` (isolated paths + atomic rebase/push retry loop + rolling window pruner + `compact`), `sqlite.store.ts` (WAL mode + `busy_timeout`), and `media/processor.ts` (`hybrid` WebP resize + `offline` Base64).
* **Phase 3 — Analytics, Diffing & Two-Tier Gzip Payload:**
  Run-to-Run Diff engine (`NEW_FAIL`, `FIXED`, `EXISTING_FAIL`, `STABLE`), Flakiness & Trend calculator, Fault-Isolated Two-Tier Payload Builder + Gzip Base64 serializer + Vitest coverage.
* **Phase 4 — Single-File React Dashboard:**
  Vite + `vite-plugin-singlefile` + Tailwind setup, `DecompressionStream` payload loader, Executive Overview (with dynamic environment filter pills), Team Drill-Down (30-run timeline, charts, diff filters), Failure Triage Inspector (rule explanation + screenshot + stack trace).
* **Phase 5 — CLI, Dual Distribution & End-to-End Verification:**
  `ingest`, `build`, `validate-rules`, and `compact` CLI commands, NPM + Git-clone execution scripts, full end-to-end smoke test generating a real `central-report.html` from multi-team Playwright fixtures across `QA`, `SIT`, `UAT`, and `PPE`, and `docs/onboarding.md`.

---

## 8. EXECUTION PROTOCOL — START NOW

**Do NOT write any code yet.**
1. Activate **[AGENT 1: PRINCIPAL ARCHITECT & PLANNER]**.
2. Confirm understanding of all Locked Architecture pillars and the SFIP Micro-Development Governance rules.
3. Present the granular, numbered **Phase 0 Micro-Task TODO List** (1 file/module per task).
4. Stop and wait for my **`ACK`** to begin **Phase 0, Task 1**.