# Central Report Engine

An enterprise, CI-agnostic **Central Report Engine** in strict TypeScript that aggregates multi-project, multi-team, sharded Playwright test results into **one standalone single-file HTML dashboard (`central-report.html`)** — without disrupting your existing JUnit / QMetry reporting pipelines.

---

## Key Capabilities

* **Zero QMetry Disruption:** Keep Playwright's `junit` reporter intact for QMetry uploads while adding Playwright's `json` reporter (`results.json` or sharded `results-*.json`).
* **Deterministic Sharded Ingestion:** Merges Playwright worker shards (`--input "test-results/results-*.json"`) into one logical run with platform-independent SHA-256 `testId` tracking across Windows, macOS, and Linux.
* **Built-In Security Guardrails:** Automatically masks `Authorization: Bearer ...`, `Basic ...`, JWTs (`eyJ...`), URL userinfo passwords, `api_key`/`password` fields, and custom regex patterns **before** writing any run to storage.
* **Rule-Based Root Cause Classification:** Evaluates externalized priority-ordered rules in [`rules/classification.rules.json`](./rules/classification.rules.json) (`ENV_ISSUE`, `SCRIPT_ISSUE`, `APP_BUG`, or `UNKNOWN` fallback) with plain-English diagnoses and actionable triage steps.
* **Concurrency-Safe Swappable Storage:**
  * `git-json` *(default)*: Writes isolated files to `history/<project>/<team>/<runId>.json` on the `report-history` branch with automatic `git pull --rebase && git push` conflict retries and branch compaction.
  * `sqlite`: Single-file WAL-mode database (`busy_timeout = 5000`) with atomic pruning and `VACUUM` compaction.
* **Two-Tier Payload & Offline Single-File UI (`< 5 MB` Budget):**
  * Heavy diffing (`NEW_FAIL`, `FIXED`, `EXISTING_FAIL`, `STABLE`), rolling-window flakiness (`flakinessRate`), and 30-run trend series run in Node during `build`.
  * Compresses Tier 1 (latest full tests + `<=1024px` WebP failure screenshots) + Tier 2 (compact history for runs #2–30) using `gzip` + Base64 inside React 18 + Tailwind HTML, decoded in the browser via native `DecompressionStream('gzip')`.
* **Fault-Isolated Compilation:** Corrupt or truncated historical JSON files from one team trigger a warning banner instead of failing dashboard builds for healthy teams.

---

## Monorepo Architecture

```text
central-report-engine/
├── package.json                        # NPM workspaces root & `central-report` CLI bin
├── tsconfig.base.json                  # Shared strict TS configuration
├── vitest.config.ts                    # Workspace Vitest runner configuration
├── report.config.json                  # Central storage, env, media & retention config
├── rules/
│   └── classification.rules.json       # External priority-sorted failure classification rules
├── packages/
│   ├── core/                           # Pure domain schemas, redactor, classifier, Playwright adapter, stores, media, analytics
│   ├── dashboard/                      # Single-file React + Tailwind + SVG analytics UI (vite-plugin-singlefile)
│   └── cli/                            # Commander CLI (`ingest`, `build`, `validate-rules`, `compact`)
└── docs/
    └── onboarding.md                   # Quick team CI setup templates (GitHub Actions & Jenkins)
```

---

## Prerequisites

* **Node.js:** `>= 20.0.0`
* **npm:** `>= 10.0.0`
* **Git CLI:** Required when using `storage.type: "git-json"`
* **Modern Browser:** Chromium/Chrome, Edge, Firefox, or Safari with native `DecompressionStream('gzip')` support to open `central-report.html`

---

## 1. Clone, Install & Build From Git

```bash
# 1. Clone the repository (--depth=1 keeps CI clones lightweight)
git clone --depth=1 <your-central-report-engine-repo-url> central-report-engine
cd central-report-engine

# 2. Install workspace dependencies
npm ci

# 3. Typecheck and build all workspaces (core, dashboard single-file HTML shell, and CLI binary)
npm run typecheck
npm run build

# 4. (Optional) Verify the test suite passes on your machine
npm test
```

After `npm run build`, the compiled assets live at:
* Core library: `packages/core/dist/index.js`
* Single-file React HTML shell: `packages/dashboard/dist/index.html`
* CLI binary: `packages/cli/dist/index.js` (`#!/usr/bin/env node`)

Verify CLI availability via either execution mode:

```bash
# Via compiled CLI binary
node packages/cli/dist/index.js --help

# Via workspace TypeScript runner (tsx)
npm run cli -- --help
```

---

## 2. Quick 2-Minute Local Demo (Using Included Sample Fixtures)

Try the full pipeline locally using the included sharded Playwright fixtures in [`packages/core/tests/fixtures/`](./packages/core/tests/fixtures/) and a temporary SQLite config so your Git branch stays untouched:

```bash
# Create a scratch demo config using local SQLite
mkdir -p .demo-out
cat > .demo-out/demo.config.json <<'EOF'
{
  "storage": {
    "type": "sqlite",
    "sqlite": { "dbPath": ".demo-out/demo-history.db", "walMode": false }
  },
  "rulesPath": "rules/classification.rules.json",
  "mediaMode": "hybrid"
}
EOF

# 1. Validate starter classification rules
node packages/cli/dist/index.js validate-rules --config .demo-out/demo.config.json

# 2. Ingest merged Playwright shards for Team Checkout in QA
node packages/cli/dist/index.js ingest \
  --config .demo-out/demo.config.json \
  --project storefront \
  --team checkout \
  --env QA \
  --adapter playwright \
  --input "packages/core/tests/fixtures/playwright-shard-*.json" \
  --branch main

# 3. Compile standalone single-file HTML report
node packages/cli/dist/index.js build \
  --config .demo-out/demo.config.json \
  --output .demo-out/central-report.html

# Open .demo-out/central-report.html in any modern browser, then remove .demo-out/ when done
```

*(On Windows PowerShell 5.1, avoid `Set-Content -Encoding UTF8` since it adds a UTF-8 BOM that breaks `JSON.parse`; write `.demo-out/demo.config.json` via Node cleanly instead:)*
```powershell
New-Item -ItemType Directory -Force .demo-out | Out-Null
node -e "require('fs').writeFileSync('.demo-out/demo.config.json', JSON.stringify({ storage: { type: 'sqlite', sqlite: { dbPath: '.demo-out/demo-history.db', walMode: false } }, rulesPath: 'rules/classification.rules.json', mediaMode: 'hybrid' }, null, 2))"
```

---

## 3. Setting Up Across All Your Projects & Teams

### Step A — Configure Playwright & Connect Each Project Repo

In **every** Playwright project repository (`storefront`, `payments`, `identity`, etc.), keep your existing QMetry `junit` reporter intact, add the `json` reporter, and enable failure evidence capture (`screenshot`, `trace`, `video`):

```ts
// playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  use: {
    // Capture visual evidence automatically for Triage Inspector
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  reporter: [
    // Unchanged: continues feeding QMetry XML uploads
    ['junit', { outputFile: 'test-results/junit.xml' }],

    // Added: feeds Central Report Engine (supports sharding via env var)
    [
      'json',
      {
        outputFile:
          process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ?? 'test-results/results.json',
      },
    ],
  ],
});
```

1. **Keep QMetry working:** Your CI QMetry step still reads `test-results/junit.xml` identically.
2. **Support Playwright Sharding (Optional):** When running `--shard=1/4`, `2/4`, etc., set `PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/results-shard-${SHARD_INDEX}.json` per matrix job and pass `--input "test-results/results-shard-*.json"` to `ingest`.
3. **Map Screenshot & Trace Paths:** Pass `--media-base-dir <project-root>` so local failure PNGs compress into `<=1024px` WebP images, and pass `--artifact-base-url <ci-artifacts-url>` in `hybrid` mode so Playwright traces/videos link directly back to your CI build artifacts.
4. **Git Push Permissions (`git-json` backend):** Ensure your CI job token (e.g. GitHub `GITHUB_TOKEN` with `contents: write` or a deploy key / service PAT) has push access to the `report-history` branch of your central repo (`remote` defaults to `origin`). No manual branch initialization is needed — the engine auto-creates the orphan `report-history` branch on the first push and retries concurrent pushes (`git pull --rebase && git push`).

**(Optional) Add a helper script inside each project's `package.json`:**
```json
{
  "scripts": {
    "report:publish": "central-report ingest --project storefront --team checkout --env QA --adapter playwright --input \"test-results/results-*.json\" && central-report build --output central-report.html"
  }
}
```

---

### Step B — Choose How Teams Share & Build Reports

#### Approach 1: Shared Git Repository (`git-json`, Default — Recommended for Multi-Repo CI)
All projects share **one** central `central-report-engine` Git repository (storing run JSON files cleanly on an orphan `report-history` branch without merge conflicts because each run writes `history/<project>/<team>/<runId>.json`).

**Example — Project 1 (`storefront`, Team `checkout`, running in `QA`):**
```bash
git clone --depth=1 <your-central-report-engine-repo-url> .report-engine
cd .report-engine && npm ci && npm run build

node packages/cli/dist/index.js ingest \
  --project storefront \
  --team checkout \
  --env QA \
  --adapter playwright \
  --input "../test-results/results-*.json" \
  --branch "$GIT_BRANCH" \
  --commit-sha "$GIT_COMMIT" \
  --build-url "$CI_BUILD_URL" \
  --artifact-base-url "$CI_ARTIFACT_BASE_URL" \
  --media-base-dir ".."
```

**Example — Project 2 (`payments`, Team `cards`, running in `SIT`, `PPE`, or custom `PERF`):**
```bash
node packages/cli/dist/index.js ingest \
  --project payments \
  --team cards \
  --env PPE \
  --adapter playwright \
  --input "../payments-e2e/test-results/results.json" \
  --branch "release/2026.12" \
  --build-url "https://ci.example.com/payments/builds/842"
```

**Compile One Unified Dashboard Across All Projects, Teams & Environments:**
```bash
node packages/cli/dist/index.js build \
  --output central-report.html \
  --fail-on-budget
```

The resulting `central-report.html` automatically discovers all ingested projects, teams, and environments (standard `DEV`, `QA`, `SIT`, `UAT`, `PPE`, `STAGE`, `PROD` plus custom tags like `PERF` or `SANDBOX` when `environments.allowCustom: true`), rendering interactive filter pills, run-to-run diffs, flaky tracking, trend charts, and root-cause triage modals.

#### Approach 2: Shared SQLite Database (`sqlite` — Single-Host Runners / Jenkins Agents)
Point [`report.config.json`](./report.config.json) to a shared SQLite file path accessible on the CI controller/host:

```json
{
  "storage": {
    "type": "sqlite",
    "sqlite": {
      "dbPath": "/var/lib/central-report/history.db",
      "busyTimeoutMs": 5000,
      "walMode": true
    }
  }
}
```

#### Approach 3: Published Internal NPM Package (`@org/central-report-engine`)
If you publish this package to your internal NPM/Artifactory registry, teams skip cloning and building altogether:

```bash
npx @org/central-report-engine validate-rules --rules rules/classification.rules.json
npx @org/central-report-engine ingest --project storefront --team checkout --env UAT --input "test-results/results-*.json"
npx @org/central-report-engine build --output central-report.html --fail-on-budget
npx @org/central-report-engine compact
```

For full copy-paste GitHub Actions and Jenkins pipeline templates, see [`docs/onboarding.md`](./docs/onboarding.md).

---

## 4. CLI Command Reference

Invoke via `npx @org/central-report-engine <command>`, `node packages/cli/dist/index.js <command>`, or `npm run cli -- <command>`:

### `ingest`
Merges sharded inputs, normalizes environments, redacts secrets, classifies failures, processes screenshots/artifacts, writes to storage, and prunes runs older than `retention.maxRunsPerTeam`.

| Option | Required | Description |
| :--- | :--- | :--- |
| `--project <name>` | Yes | Project identifier (e.g., `storefront`, `payments`). |
| `--team <name>` | Yes | Team identifier (e.g., `checkout`, `cards`). |
| `--env <environment>` | Yes | Target environment (`DEV`, `QA`, `SIT`, `UAT`, `PPE`, `STAGE`, `PROD`, or custom tag). |
| `--input <glob>` | Yes | Literal file path or glob pattern (repeatable or comma-separated, e.g. `"test-results/results-*.json"`). |
| `--adapter <name>` | No | Report adapter (`playwright`, default: `playwright`). |
| `--config <path>` | No | Path to config file (default: `report.config.json`). |
| `--rules <path>` | No | Override rules file path from config. |
| `--branch <name>` | No | Source Git branch metadata. |
| `--commit-sha <sha>` | No | Commit SHA metadata. |
| `--build-url <url>` | No | External CI build link displayed in dashboard. |
| `--artifact-base-url <url>` | No | Base URL prefix for Playwright traces/videos in `hybrid` media mode. |
| `--media-base-dir <dir>` | No | Base directory for resolving relative failure screenshot paths. |
| `--no-sync` | No | Skip remote Git `pull --rebase` and `push` (useful for local testing). |

### `build`
Loads retained history (fault-isolated per file), computes diffs/trends/flakiness, compresses payload with `gzipSync` + Base64, and writes standalone HTML.

| Option | Default | Description |
| :--- | :--- | :--- |
| `-o, --output <path>` | `central-report.html` | Output HTML path. |
| `--config <path>` | `report.config.json` | Config file path. |
| `--template <path>` | Built `packages/dashboard/dist/index.html` | Custom HTML template path. |
| `--limit <count>` | `retention.maxRunsPerTeam` (`30`) | Max runs per team/stream (`1..1000`). |
| `--no-sync` | Sync enabled | Read local Git history without fetching remote first. |
| `--fail-on-budget` | `false` | Exit non-zero if generated HTML exceeds `media.maxHtmlBytes`. |

### `validate-rules`
Validates classification rule schema, unique rule IDs, regex compilation, and empty-string ReDoS guards.

```bash
node packages/cli/dist/index.js validate-rules --rules rules/classification.rules.json
```

### `compact`
Squashes the `git-json` `report-history` branch down to a single clean root commit (or runs `PRAGMA wal_checkpoint(TRUNCATE); VACUUM;` on `sqlite`):

```bash
node packages/cli/dist/index.js compact --config report.config.json
```

---

## 5. Detailed Configuration & Classification Rules

### Central Configuration ([`report.config.json`](./report.config.json))

Below is a full annotated [`report.config.json`](./report.config.json) showing every available setting:

```json
{
  "environments": {
    "allowed": ["DEV", "QA", "SIT", "UAT", "PPE", "STAGE", "PROD"],
    "allowCustom": true
  },
  "retention": {
    "maxRunsPerTeam": 30
  },
  "storage": {
    "type": "git-json",
    "gitJson": {
      "branch": "report-history",
      "historyDir": "history",
      "remote": "origin",
      "repoPath": ".",
      "maxRetries": 3,
      "baseBackoffMs": 500
    },
    "sqlite": {
      "dbPath": ".central-report/history.db",
      "busyTimeoutMs": 5000,
      "walMode": true
    }
  },
  "mediaMode": "hybrid",
  "media": {
    "maxScreenshotWidth": 1024,
    "webpQuality": 75,
    "maxHtmlBytes": 5242880
  },
  "rulesPath": "rules/classification.rules.json",
  "security": {
    "customRedactPatterns": [
      {
        "pattern": "CORP_SECRET_[A-Z0-9_]+",
        "flags": "gi",
        "replacement": "[REDACTED]",
        "label": "Corporate Secret Token"
      }
    ]
  }
}
```

* **`environments`:** Normalized to uppercase automatically. Set `"allowCustom": false` if you want to strictly enforce only the `allowed` array.
* **`retention.maxRunsPerTeam`:** Number of historical runs kept per team (`1..1000`, default: `30`). Older runs are automatically pruned during `ingest`.
* **`storage.type`:** Switch cleanly between `"git-json"` (distributed multi-repo CI) and `"sqlite"` (shared single-host WAL DB).
* **`mediaMode`:**
  * `"hybrid"` *(default)*: Resizes failure screenshots to `<=1024px` WebP Base64 URIs inside the HTML and keeps traces/videos as external CI links (`--artifact-base-url`). Target total HTML size `< 5 MB`.
  * `"offline"`: Embeds WebP failure screenshots directly into HTML for 100% air-gapped sharing without linking local trace paths externally.
* **`security.customRedactPatterns`:** Masked **before** persistence alongside built-in scrubbers (`Authorization: Bearer ...`, `Basic ...`, JWTs, URL credentials, `api_key`, `password`, `token`).

### Custom Classification Rules ([`rules/classification.rules.json`](./rules/classification.rules.json))
Rules are sorted in **ascending `priority`** order (lowest integer wins). Supported categories: `ENV_ISSUE`, `SCRIPT_ISSUE`, and `APP_BUG`. Unmatched failures fall back to `UNKNOWN` with raw Playwright stack traces preserved.

```json
{
  "rules": [
    {
      "id": "APP-004",
      "priority": 45,
      "category": "APP_BUG",
      "match": {
        "errorRegex": "CheckoutError:\\s+PAYMENT_GATEWAY_DOWN",
        "flags": "i"
      },
      "summary": "Checkout service failed because upstream payment gateway returned an outage error.",
      "suggestedAction": "Page Payments on-call and inspect gateway pod health checks."
    }
  ]
}
```

Validate changes in CI before merging:
```bash
npm run cli -- validate-rules --rules rules/classification.rules.json
```

---

## 6. How to View & Navigate the Report (`central-report.html`)

### Opening the Report

`central-report.html` is a **100% self-contained single HTML file** with all React UI code, Tailwind styles, SVG charts, WebP screenshots, and gzipped execution data inlined (zero external CDNs or backend API servers required).

* **Local Machine (Offline):** Double-click `central-report.html` or open it directly via `file:///path/to/central-report.html` in any modern Chrome, Edge, Firefox, or Safari browser.
  * *Windows PowerShell:* `Start-Process .\central-report.html`
  * *macOS:* `open ./central-report.html`
  * *Linux:* `xdg-open ./central-report.html`
* **From CI Builds:** Download `central-report.html` from GitHub Actions Artifacts / Jenkins Workspace / Artifactory and open it in your browser (or publish directly to GitHub Pages / GitLab Pages / S3 / Nginx as static HTML).

### Using the 3 Interactive Views

1. **Executive Overview (Landing View):**
   * Inspect **Global Pass Rate**, **Failure Classification** bar (`App Bug`, `Script Issue`, `Env Issue`, `Unknown`), **Run-to-Run Diff Impact** (`New Failure`, `Fixed`, `Existing Fail`, `Stable`), and **Active Coverage Scope**.
   * Filter dynamically using the **Environment pills** (`All`, `QA`, `SIT`, `UAT`, `PPE`, plus custom envs like `PERF`), **Project dropdown**, search box (project/team/branch), or **Only Failing / Flaky** toggle.
   * Review fault-isolated ingestion warnings if any team stored a corrupt JSON file.
2. **Team Drill-Down (Click any Team Health Card):**
   * Switch sibling environments for the same team (`QA` / `UAT` / `PROD`) from the header bar.
   * Inspect synchronized **Pass Rate & Category Breakdown** + **Execution Duration** SVG charts across the retained rolling history (hover or keyboard-focus any run point).
   * Scan the **Execution History Timeline** (runs #1–30) and the **Flaky Test Watchlist** sorted by `flakinessRate`.
   * Filter latest test results using quick diff pills (`All Tests`, `Failed & Flaky`, `New Failures`, `Fixed`, `Existing Failures`), failure category dropdown, or search.
3. **Failure Triage Inspector (Click any Test Row):**
   * Opens a split-panel modal showing **Classification Badge**, **Matched Rule ID**, **Plain-English Diagnosis**, **Suggested Action**, raw error output, and an expandable **Raw Stack Trace**.
   * View the compressed failure **WebP screenshot** (with **Expand Image** zoom toggle) and safe CI **Trace / Video / Build** links, plus `Prev` / `Next` buttons (`Esc` to close) and header **Print / Export PDF** support.

### Troubleshooting Report Viewing & Setup

| Symptom | Cause & Fix |
| :--- | :--- |
| **`EMPTY_PAYLOAD` screen (`Unable to Render Central Report`)** | You opened the unpopulated template `packages/dashboard/dist/index.html` instead of the compiled report output. Run `central-report build --output central-report.html` and open `central-report.html`. |
| **JSON syntax error on Windows (`Unexpected token '﻿'`)** | PowerShell 5.1 `Set-Content -Encoding UTF8` writes a UTF-8 BOM. Write JSON files via Node (`node -e "fs.writeFileSync(...)"`) or UTF-8 without BOM. |
| **Missing screenshots or trace links in Triage Inspector** | Ensure Playwright `playwright.config.ts` sets `screenshot: 'only-on-failure'` / `trace: 'retain-on-failure'`, and pass `--media-base-dir <project-root>` (plus `--artifact-base-url <url>` in `hybrid` mode) during `ingest`. |

---

## 7. Workspace Development Scripts

| Script | Command | Purpose |
| :--- | :--- | :--- |
| Typecheck all packages | `npm run typecheck` | Runs strict `tsc --noEmit` across `core`, `dashboard`, and `cli`. |
| Build all packages | `npm run build` | Compiles `core`, single-file `dashboard/dist/index.html`, and `cli`. |
| Run full test suite | `npm test` | Runs Vitest across unit, React JSDOM, storage, and E2E pipeline suites. |
| Watch tests | `npm run test:watch` | Interactive Vitest watch mode. |
| Run CLI from TypeScript | `npm run cli -- <args>` | Executes `packages/cli/src/index.ts` directly via `tsx`. |
