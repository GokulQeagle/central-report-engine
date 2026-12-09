// @vitest-environment jsdom
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PAYLOAD_SCRIPT_ELEMENT_ID,
  deserializeDashboardPayloadFromGzipBase64,
} from '@org/central-report-core';
import { App } from '../../dashboard/src/App.js';
import { loadDashboardPayloadFromDocument } from '../../dashboard/src/utils/decompress.js';
import type { CliIo } from '../src/cli-utils.js';
import { runCli } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeSilentIo(cwd: string): {
  readonly io: CliIo;
  readonly logs: string[];
  readonly warnings: string[];
} {
  const logs: string[] = [];
  const warnings: string[] = [];
  return {
    logs,
    warnings,
    io: {
      cwd,
      log: (msg) => logs.push(msg),
      warn: (msg) => warnings.push(msg),
      error: (msg) => warnings.push(msg),
    },
  };
}

function extractEmbeddedBase64(html: string): string {
  const regex = new RegExp(
    `<script id="${PAYLOAD_SCRIPT_ELEMENT_ID}" type="application/x-central-report-gzip">([\\s\\S]*?)</script>`,
  );
  const match = regex.exec(html);
  expect(match).not.toBeNull();
  return match![1]!.trim();
}

async function createWideFailurePng(targetPath: string): Promise<void> {
  mkdirSync(join(targetPath, '..'), { recursive: true });
  const pngBuffer = await sharp({
    create: {
      width: 1600,
      height: 900,
      channels: 3,
      background: { r: 24, g: 24, b: 36 },
    },
  })
    .png()
    .toBuffer();
  writeFileSync(targetPath, pngBuffer);
}

afterEach(() => {
  cleanup();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    }
  }
});

describe('Central Report Engine end-to-end multi-team pipeline', () => {
  it(
    'ingests multi-project sharded Playwright suites across QA/SIT/UAT/PPE/PERF, fault-isolates corrupt history, compacts git, compiles central-report.html < 5MB, and renders in React',
    async () => {
      const workspace = makeTempDir('cre-e2e-full-');

      execFileSync('git', ['init'], { cwd: workspace, stdio: 'pipe' });
      execFileSync('git', ['config', 'user.email', 'qa-bot@example.com'], {
        cwd: workspace,
        stdio: 'pipe',
      });
      execFileSync('git', ['config', 'user.name', 'QA Automation'], {
        cwd: workspace,
        stdio: 'pipe',
      });

      const starterRules = readFileSync(
        resolve(process.cwd(), 'rules/classification.rules.json'),
        'utf8',
      );
      mkdirSync(join(workspace, 'rules'), { recursive: true });
      writeFileSync(
        join(workspace, 'rules/classification.rules.json'),
        starterRules,
        'utf8',
      );

      writeFileSync(
        join(workspace, 'report.config.json'),
        JSON.stringify({
          environments: {
            allowed: ['DEV', 'QA', 'SIT', 'UAT', 'PPE', 'STAGE', 'PROD'],
            allowCustom: true,
          },
          retention: { maxRunsPerTeam: 30 },
          storage: {
            type: 'git-json',
            gitJson: {
              branch: 'report-history',
              historyDir: 'history',
              repoPath: '.',
            },
          },
          mediaMode: 'hybrid',
          media: {
            maxScreenshotWidth: 1024,
            webpQuality: 75,
            maxHtmlBytes: 5 * 1024 * 1024,
          },
          rulesPath: 'rules/classification.rules.json',
          security: {
            customRedactPatterns: [
              { pattern: 'INTERNAL_SECRET_[A-Z0-9]+', label: 'Internal Key' },
            ],
          },
        }),
        'utf8',
      );

      await createWideFailurePng(
        join(workspace, 'test-results/checkout-econn.png'),
      );

      const { io } = makeSilentIo(workspace);

      await runCli(
        ['node', 'central-report', 'validate-rules'],
        io,
        { exitOverride: true },
      );

      // 1) Storefront / Checkout QA Run 1 (has secret leak + APP_BUG + SCRIPT_ISSUE)
      writeFileSync(
        join(workspace, 'qa-run1-shard1.json'),
        JSON.stringify({
          stats: { startTime: '2026-12-08T08:00:00.000Z' },
          suites: [
            {
              title: 'e2e/checkout.spec.ts',
              file: 'e2e/checkout.spec.ts',
              suites: [],
              specs: [
                {
                  title: 'charges customer credit card',
                  file: 'e2e/checkout.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        {
                          retry: 0,
                          status: 'failed',
                          duration: 1400,
                          error: {
                            message:
                              'HTTP 500 Internal Server Error Authorization: Bearer top-secret-bearer-token-999 token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.sig INTERNAL_SECRET_XYZ123',
                            stack: 'Error: HTTP 500\n  at checkout.spec.ts:40',
                          },
                        },
                      ],
                    },
                  ],
                },
                {
                  title: 'renders promo code input',
                  file: 'e2e/checkout.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        {
                          retry: 0,
                          status: 'failed',
                          duration: 900,
                          error: {
                            message: 'Error: strict mode violation resolved to 2 elements',
                            stack: 'Error: locator\n  at checkout.spec.ts:55',
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
        'utf8',
      );
      await runCli(
        [
          'node',
          'central-report',
          'ingest',
          '--project',
          'storefront',
          '--team',
          'checkout',
          '--env',
          'qa',
          '--adapter',
          'playwright',
          '--input',
          'qa-run1-shard1.json',
          '--branch',
          'main',
          '--commit-sha',
          '1111111aaa',
          '--no-sync',
        ],
        io,
        { exitOverride: true },
      );

      // 2) Storefront / Checkout QA Run 2 (2 merged shards -> FIXED card test, EXISTING script fail, NEW_FAIL env bug + WebP screenshot + FLAKY retry)
      writeFileSync(
        join(workspace, 'qa-run2-shard-1.json'),
        JSON.stringify({
          stats: { startTime: '2026-12-08T10:00:00.000Z' },
          suites: [
            {
              title: 'e2e/checkout.spec.ts',
              file: 'e2e/checkout.spec.ts',
              suites: [],
              specs: [
                {
                  title: 'charges customer credit card',
                  file: 'e2e/checkout.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        { retry: 0, status: 'failed', duration: 600, error: { message: 'transient' } },
                        { retry: 1, status: 'passed', duration: 500 },
                      ],
                    },
                  ],
                },
                {
                  title: 'renders promo code input',
                  file: 'e2e/checkout.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        {
                          retry: 0,
                          status: 'failed',
                          duration: 950,
                          error: { message: 'strict mode violation resolved to 2 elements' },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
        'utf8',
      );
      writeFileSync(
        join(workspace, 'qa-run2-shard-2.json'),
        JSON.stringify({
          stats: { startTime: '2026-12-08T10:00:05.000Z' },
          suites: [
            {
              title: 'e2e/shipping.spec.ts',
              file: 'e2e/shipping.spec.ts',
              suites: [],
              specs: [
                {
                  title: 'fetches carrier shipping quotes',
                  file: 'e2e/shipping.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        {
                          retry: 0,
                          status: 'failed',
                          duration: 3200,
                          error: { message: 'connect ECONNREFUSED 10.0.1.5:8080' },
                          attachments: [
                            {
                              name: 'screenshot',
                              contentType: 'image/png',
                              path: 'test-results/checkout-econn.png',
                            },
                            {
                              name: 'trace',
                              contentType: 'application/zip',
                              path: 'test-results/trace.zip',
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        }),
        'utf8',
      );
      await runCli(
        [
          'node',
          'central-report',
          'ingest',
          '--project',
          'storefront',
          '--team',
          'checkout',
          '--env',
          'QA',
          '--input',
          'qa-run2-shard-*.json',
          '--branch',
          'main',
          '--build-url',
          'https://ci.example.com/storefront/builds/102',
          '--artifact-base-url',
          'https://artifacts.example.com/storefront/102',
          '--no-sync',
        ],
        io,
        { exitOverride: true },
      );

      // 3) Additional teams/environments across SIT, UAT, PPE, and custom PERF
      const extraEnvs: Array<{
        project: string;
        team: string;
        env: string;
        ts: string;
      }> = [
        { project: 'payments', team: 'cards', env: 'SIT', ts: '2026-12-08T10:30:00.000Z' },
        { project: 'storefront', team: 'checkout', env: 'UAT', ts: '2026-12-08T10:45:00.000Z' },
        { project: 'payments', team: 'ledger', env: 'PPE', ts: '2026-12-08T11:00:00.000Z' },
        { project: 'payments', team: 'cards', env: 'perf', ts: '2026-12-08T11:15:00.000Z' },
      ];

      for (const item of extraEnvs) {
        const fileName = `${item.project}-${item.team}-${item.env}.json`;
        writeFileSync(
          join(workspace, fileName),
          JSON.stringify({
            stats: { startTime: item.ts },
            suites: [
              {
                title: 'e2e/health.spec.ts',
                file: 'e2e/health.spec.ts',
                suites: [],
                specs: [
                  {
                    title: `verifies ${item.team} health in ${item.env}`,
                    file: 'e2e/health.spec.ts',
                    tests: [
                      {
                        projectName: 'chromium',
                        results: [{ retry: 0, status: 'passed', duration: 250 }],
                      },
                    ],
                  },
                ],
              },
            ],
          }),
          'utf8',
        );

        await runCli(
          [
            'node',
            'central-report',
            'ingest',
            '--project',
            item.project,
            '--team',
            item.team,
            '--env',
            item.env,
            '--input',
            fileName,
            '--no-sync',
          ],
          io,
          { exitOverride: true },
        );
      }

      // Inject 1 corrupt JSON file to prove fault-isolation across real teams
      execFileSync('git', ['checkout', 'report-history'], {
        cwd: workspace,
        stdio: 'pipe',
      });
      mkdirSync(join(workspace, 'history/broken/legacy'), { recursive: true });
      writeFileSync(
        join(workspace, 'history/broken/legacy/corrupt.json'),
        '{"not":"valid-canonical-run"',
        'utf8',
      );
      execFileSync('git', ['add', 'history/broken/legacy/corrupt.json'], {
        cwd: workspace,
        stdio: 'pipe',
      });
      execFileSync('git', ['commit', '-m', 'corrupt artifact'], {
        cwd: workspace,
        stdio: 'pipe',
      });

      // Run compact via real CLI
      await runCli(
        ['node', 'central-report', 'compact', '--no-sync'],
        io,
        { exitOverride: true },
      );

      // Run compiled dist CLI binary subprocess to emit final standalone central-report.html
      const distEntry = resolve(process.cwd(), 'packages/cli/dist/index.js');
      const outputHtmlPath = join(workspace, 'out/central-report.html');
      const templatePath = resolve(
        process.cwd(),
        'packages/dashboard/dist/index.html',
      );

      const buildOut = execFileSync(
        'node',
        [
          distEntry,
          'build',
          '--output',
          outputHtmlPath,
          '--template',
          templatePath,
          '--no-sync',
          '--fail-on-budget',
        ],
        { cwd: workspace, encoding: 'utf8' },
      );
      expect(buildOut).toContain('Built standalone dashboard');
      expect(existsSync(outputHtmlPath)).toBe(true);

      const htmlSizeBytes = statSync(outputHtmlPath).size;
      expect(htmlSizeBytes).toBeLessThan(5 * 1024 * 1024);

      const finalHtml = readFileSync(outputHtmlPath, 'utf8');
      expect(finalHtml).not.toContain('top-secret-bearer-token-999');
      expect(finalHtml).not.toContain('eyJhbGciOiJIUzI1NiJ9');
      expect(finalHtml).not.toContain('INTERNAL_SECRET_XYZ123');

      const base64Payload = extractEmbeddedBase64(finalHtml);
      const decodedPayload =
        deserializeDashboardPayloadFromGzipBase64(base64Payload);

      expect(decodedPayload.environments).toEqual([
        'QA',
        'SIT',
        'UAT',
        'PPE',
        'PERF',
      ]);
      expect(decodedPayload.streams).toHaveLength(5);
      expect(decodedPayload.warnings.length).toBeGreaterThanOrEqual(1);

      const qaStream = decodedPayload.streams.find(
        (s) => s.streamKey === 'storefront::checkout::QA',
      );
      expect(qaStream).toBeDefined();
      expect(qaStream!.historyRuns).toHaveLength(1);
      expect(qaStream!.diffCounts.FIXED).toBe(1);
      expect(qaStream!.diffCounts.EXISTING_FAIL).toBe(1);
      expect(qaStream!.diffCounts.NEW_FAIL).toBe(1);
      expect(qaStream!.flakyTests.length).toBeGreaterThanOrEqual(1);

      const shippingTest = qaStream!.latestRun.tests.find(
        (t) => t.title === 'fetches carrier shipping quotes',
      );
      expect(shippingTest?.failure?.category).toBe('ENV_ISSUE');
      expect(shippingTest?.failure?.screenshot).toMatch(
        /^data:image\/webp;base64,/,
      );
      expect(shippingTest?.failure?.traceUrl).toBe(
        'https://artifacts.example.com/storefront/102/test-results/trace.zip',
      );

      // Verify compressed WebP screenshot width is <= 1024px
      const webpBase64 = shippingTest!.failure!.screenshot!.split(',')[1]!;
      const webpMeta = await sharp(Buffer.from(webpBase64, 'base64')).metadata();
      expect(webpMeta.format).toBe('webp');
      expect(webpMeta.width).toBeLessThanOrEqual(1024);

      // Verify genuine browser React <App> boot + filtering from compiled central-report.html
      const parsedDoc = new DOMParser().parseFromString(finalHtml, 'text/html');
      render(
        createElement(App, {
          loadPayload: () => loadDashboardPayloadFromDocument(parsedDoc),
        }),
      );

      await waitFor(() => {
        expect(screen.getByTestId('kpi-stream-count').textContent).toBe('5');
      });

      expect(screen.getByRole('button', { name: 'PPE (1)' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'PERF (1)' })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'PPE (1)' }));
      expect(screen.getByTestId('kpi-stream-count').textContent).toBe('1');
      expect(screen.getByText('ledger')).toBeTruthy();
    },
    45_000,
  );
});
