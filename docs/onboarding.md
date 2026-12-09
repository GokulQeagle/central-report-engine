# Central Report Engine — 5-Minute Team Onboarding Guide

This guide walks engineering and QA teams through connecting Playwright (or future framework adapters) to **Central Report Engine** without disrupting existing QMetry JUnit reporting, and producing a standalone single-file `central-report.html` dashboard.

---

## Prerequisites

* **Node.js** `>= 20.0.0` and **npm** `>= 10.0.0` (matches `engines` in [package.json](../package.json))
* Modern browser (`Chrome`, `Edge`, `Firefox`, or `Safari`) supporting `DecompressionStream('gzip')` to open compiled HTML reports offline or in CI artifacts

---

## Step 1: Keep QMetry Intact & Enable Playwright JSON Output

Keep your existing `junit` reporter unchanged so QMetry uploads continue uninterrupted. Add Playwright's built-in `json` reporter in `playwright.config.ts`:

```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  reporter: [
    // 1. Keep JUnit reporter untouched for QMetry uploads
    ['junit', { outputFile: 'test-results/junit.xml' }],

    // 2. Add JSON reporter for Central Report Engine
    ['json', { outputFile: process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ?? 'test-results/results.json' }],
  ],
});
```

> **Using Playwright Sharding (`--shard=1/4`, `--shard=2/4`, ...)?**  
> Output one JSON file per shard (for example `test-results/results-shard-1.json`, `test-results/results-shard-2.json`).  
> `central-report ingest --input "test-results/results-*.json"` automatically merges all matching shard files into a single logical run before redaction, classification, and storage.

---

## Step 2: Choose Your Execution Mode

Central Report Engine works identically through either an internal NPM registry package or direct Git cloning.

### Option A — Published Internal NPM Package

```bash
# Validate external failure classification rules
npx @org/central-report-engine validate-rules --rules rules/classification.rules.json

# Ingest sharded Playwright JSON results for a project / team / environment
npx @org/central-report-engine ingest \
  --project storefront \
  --team checkout \
  --env QA \
  --adapter playwright \
  --input "test-results/results-*.json" \
  --branch "$GIT_BRANCH" \
  --commit-sha "$GIT_COMMIT" \
  --build-url "$CI_BUILD_URL"

# Build the single standalone HTML dashboard
npx @org/central-report-engine build --output central-report.html --fail-on-budget
```

*(Once `@org/central-report-engine` is installed globally or in `devDependencies`, you can invoke `npx central-report ...` directly.)*

### Option B — Direct Git Clone (No NPM Registry Required)

Use `--depth=1` so CI clones stay lightweight even as history accumulates:

```bash
git clone --depth=1 <your-central-report-engine-git-url> central-report-engine
cd central-report-engine
npm ci
npm run build

# Invoke CLI commands from source via tsx or compiled dist binary
npm run cli -- validate-rules --rules rules/classification.rules.json
npm run cli -- ingest \
  --project storefront \
  --team checkout \
  --env UAT \
  --adapter playwright \
  --input "../app/test-results/results-*.json"
npm run cli -- build --output central-report.html --fail-on-budget
```

---

## Step 3: CI Pipeline Integration Examples

### GitHub Actions (Sharded Test Matrix -> Aggregated Report)

```yaml
name: E2E Tests & Central Report
on: [push, pull_request]

jobs:
  playwright:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        shardIndex: [1, 2]
        shardTotal: [2]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - run: npm ci
      - name: Run Playwright Shard
        env:
          PLAYWRIGHT_JSON_OUTPUT_NAME: test-results/results-${{ matrix.shardIndex }}.json
        run: npx playwright test --shard=${{ matrix.shardIndex }}/${{ matrix.shardTotal }}

      - name: Upload QMetry JUnit + Playwright Shard JSON
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: shard-${{ matrix.shardIndex }}-results
          path: test-results/

  publish-central-report:
    needs: playwright
    if: always()
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Download Shard Results
        uses: actions/download-artifact@v4
        with:
          pattern: shard-*-results
          path: collected-results

      - name: Checkout Report Engine (Depth 1)
        run: |
          git clone --depth=1 <your-central-report-engine-git-url> report-engine
          cd report-engine && npm ci && npm run build

      - name: Ingest & Build Single-File HTML Report
        run: |
          cd report-engine
          node packages/cli/dist/index.js ingest \
            --project storefront \
            --team checkout \
            --env QA \
            --adapter playwright \
            --input "../collected-results/**/results-*.json" \
            --branch "${{ github.ref_name }}" \
            --commit-sha "${{ github.sha }}" \
            --build-url "${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}"

          node packages/cli/dist/index.js build \
            --output ../central-report.html \
            --fail-on-budget

      - name: Archive Standalone Report
        uses: actions/upload-artifact@v4
        with:
          name: central-report-html
          path: central-report.html
```

### Jenkins / Bitbucket Pipelines Shell Snippet

```bash
# Keep existing QMetry JUnit step unchanged:
# junit 'test-results/junit.xml'

git clone --depth=1 <your-central-report-engine-git-url> .report-engine
npm --prefix .report-engine ci
npm --prefix .report-engine run build

node .report-engine/packages/cli/dist/index.js ingest \
  --project payments \
  --team cards \
  --env "${TARGET_ENV:-SIT}" \
  --adapter playwright \
  --input "${WORKSPACE}/test-results/results-*.json" \
  --branch "${GIT_BRANCH:-main}" \
  --commit-sha "${GIT_COMMIT:-}" \
  --build-url "${BUILD_URL:-}" \
  --artifact-base-url "${BUILD_URL:-}artifact"

node .report-engine/packages/cli/dist/index.js build \
  --output "${WORKSPACE}/central-report.html" \
  --fail-on-budget
```

---

## Step 4: Scheduled History Compaction

Over weeks of parallel CI runs, compact history regularly (`git-json` squashes the `report-history` branch down to 1 commit; `sqlite` runs a WAL checkpoint + `VACUUM`):

```bash
# Run on a weekly cron schedule or maintenance pipeline
npx @org/central-report-engine compact --config report.config.json
```

---

## Step 5: Customizing Configuration & Classification Rules

### Environments, Retention, Media & Storage (`report.config.json`)

| Key | Default | Description |
| :--- | :--- | :--- |
| `environments.allowed` | `["DEV","QA","SIT","UAT","PPE","STAGE","PROD"]` | Uppercase base environment list. |
| `environments.allowCustom` | `true` | Allows new tags (e.g., `PREPROD`, `PERF`, `SANDBOX`, `DR`) without engine changes. |
| `retention.maxRunsPerTeam` | `30` | Rolling history window retained per team. |
| `storage.type` | `"git-json"` | Swappable backend: `"git-json"` (isolated branch files + push retries) or `"sqlite"` (WAL + `busy_timeout = 5000`). |
| `mediaMode` | `"hybrid"` | `"hybrid"` embeds `<=1024px` WebP screenshots and links traces/videos to `--artifact-base-url`; `"offline"` embeds screenshots directly as self-contained WebP data URIs. |
| `media.maxHtmlBytes` | `5242880` | `5 MB` standalone HTML size budget guarded during `build`. |
| `security.customRedactPatterns` | `[]` | Additional regex patterns masked before writing to history alongside built-in Bearer, Basic, JWT, API key, password, and URL credential scrubbers. |

### Adding Deterministic Classification Rules (`rules/classification.rules.json`)

Rules evaluate in **ascending `priority`** order (lowest integer wins; first match wins). Valid categories are `ENV_ISSUE`, `SCRIPT_ISSUE`, and `APP_BUG`. Unmatched failures fall back to `UNKNOWN` with the raw error preserved.

```json
{
  "id": "APP-004",
  "priority": 40,
  "category": "APP_BUG",
  "match": {
    "errorRegex": "CheckoutError:\\s+PAYMENT_GATEWAY_DOWN",
    "flags": "i"
  },
  "summary": "Checkout API rejected transaction because upstream payment gateway was down.",
  "suggestedAction": "Escalate to Payments service on-call and inspect gateway health checks."
}
```

Always lint rule syntax and ReDoS safety in PR checks before merging:

```bash
npm run cli -- validate-rules --rules rules/classification.rules.json
```
