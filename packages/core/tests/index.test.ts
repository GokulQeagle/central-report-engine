import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  PAYLOAD_SCRIPT_PLACEHOLDER,
  PlaywrightAdapter,
  REDACTED_PLACEHOLDER,
  buildDashboardPayload,
  classifyCanonicalRun,
  closeHistoryStore,
  createHistoryStore,
  deserializeDashboardPayloadFromGzipBase64,
  embedGzipPayloadInHtml,
  mediaOptionsFromConfig,
  parseCanonicalRun,
  parseClassificationRulesJson,
  parseReportConfig,
  parseReportConfigJson,
  processRunMedia,
  redactCanonicalRun,
  resolveEnvironment,
  serializeDashboardPayloadToGzipBase64,
} from '../src/index.js';

describe('@org/central-report-core barrel pipeline', () => {
  it('runs the full Phase 1 ingestion pipeline (config -> adapter -> redactor -> classifier -> canonical validation)', () => {
    const configJson = readFileSync(
      new URL('../../../report.config.json', import.meta.url),
      'utf8',
    );
    const rulesJson = readFileSync(
      new URL('../../../rules/classification.rules.json', import.meta.url),
      'utf8',
    );

    const config = parseReportConfigJson(configJson);
    const rules = parseClassificationRulesJson(rulesJson);
    const environment = resolveEnvironment('preprod', config);
    expect(environment).toBe('PREPROD');

    const adapter = new PlaywrightAdapter();
    const rawPlaywrightPayload = {
      suites: [
        {
          title: 'api/orders.spec.ts',
          file: 'api/orders.spec.ts',
          suites: [
            {
              title: 'Orders API',
              file: 'api/orders.spec.ts',
              specs: [
                {
                  title: 'authenticates checkout call',
                  file: 'api/orders.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        {
                          retry: 0,
                          status: 'failed',
                          duration: 1200,
                          error: {
                            message:
                              'HTTP 500 Internal Server Error with Authorization: Bearer super_secret_tok_999',
                            stack:
                              'at orders.spec.ts:18 (https://svc:pw123@preprod.local/orders?api_key=ak_999)',
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
              suites: [],
            },
          ],
          specs: [],
        },
      ],
      stats: { startTime: '2026-12-08T18:00:00.000Z' },
    };

    const adapted = adapter.parse([rawPlaywrightPayload], {
      project: 'checkout-platform',
      team: 'orders-qa',
      environment,
      buildUrl: 'https://ci.example.com/job/55?token=ci_tok_123',
    });

    const redacted = redactCanonicalRun(
      adapted,
      config.security.customRedactPatterns,
    );
    const classified = classifyCanonicalRun(redacted, rules);
    const validated = parseCanonicalRun(classified);

    expect(validated.environment).toBe('PREPROD');
    expect(validated.buildUrl).toBe(
      `https://ci.example.com/job/55?token=${REDACTED_PLACEHOLDER}`,
    );
    expect(validated.summary.byCategory.APP_BUG).toBe(1);
    expect(validated.tests[0]!.failure!.matchedRuleId).toBe('APP-001');
    expect(validated.tests[0]!.failure!.rawError).toBe(
      `HTTP 500 Internal Server Error with Authorization: Bearer ${REDACTED_PLACEHOLDER}`,
    );
    expect(validated.tests[0]!.failure!.stackTrace).toContain(
      `https://svc:${REDACTED_PLACEHOLDER}@preprod.local/orders?api_key=${REDACTED_PLACEHOLDER}`,
    );
    expect(validated.tests[0]!.failure!.rawError).not.toContain(
      'super_secret_tok_999',
    );
  });

  it('persists media-processed runs through the swappable store factory barrel API', async () => {
    const pngBuffer = await sharp({
      create: {
        width: 1280,
        height: 720,
        channels: 3,
        background: { r: 200, g: 30, b: 30 },
      },
    })
      .png()
      .toBuffer();

    const config = parseReportConfig({
      storage: { type: 'sqlite', sqlite: { dbPath: ':memory:', walMode: false } },
      mediaMode: 'hybrid',
    });
    const rules = parseClassificationRulesJson(
      readFileSync(
        new URL('../../../rules/classification.rules.json', import.meta.url),
        'utf8',
      ),
    );

    const adapter = new PlaywrightAdapter();
    const adapted = adapter.parse(
      [
        {
          suites: [
            {
              title: 'checkout.spec.ts',
              file: 'checkout.spec.ts',
              suites: [],
              specs: [
                {
                  title: 'charges card',
                  file: 'checkout.spec.ts',
                  tests: [
                    {
                      projectName: 'chromium',
                      results: [
                        {
                          retry: 0,
                          status: 'failed',
                          duration: 900,
                          error: { message: 'HTTP 502 Bad Gateway' },
                          attachments: [
                            {
                              name: 'screenshot',
                              contentType: 'image/png',
                              body: pngBuffer.toString('base64'),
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
          stats: { startTime: '2026-12-08T19:00:00.000Z' },
        },
      ],
      { project: 'payments', team: 'cards', environment: 'qa' },
    );

    const redacted = redactCanonicalRun(adapted);
    const classified = classifyCanonicalRun(redacted, rules);
    const mediaProcessed = await processRunMedia(
      classified,
      mediaOptionsFromConfig(config),
    );

    const store = createHistoryStore(config, { dbPathOverride: ':memory:' });
    try {
      await store.saveRun(mediaProcessed);
      const loaded = await store.getTeamRuns('payments', 'cards', 10);
      expect(loaded).toHaveLength(1);
      expect(loaded[0]!.tests[0]!.failure!.category).toBe('ENV_ISSUE');
      expect(loaded[0]!.tests[0]!.failure!.screenshot).toMatch(
        /^data:image\/webp;base64,/,
      );
    } finally {
      closeHistoryStore(store);
    }
  });

  it('builds a two-tier gzipped HTML payload across stored multi-run history via barrel exports', async () => {
    const config = parseReportConfig({
      storage: { type: 'sqlite', sqlite: { dbPath: ':memory:', walMode: false } },
    });
    const rules = parseClassificationRulesJson(
      readFileSync(
        new URL('../../../rules/classification.rules.json', import.meta.url),
        'utf8',
      ),
    );
    const adapter = new PlaywrightAdapter();

    const makePlaywrightRun = (startTime: string, failCheckout: boolean) => ({
      suites: [
        {
          title: 'e2e/pay.spec.ts',
          file: 'e2e/pay.spec.ts',
          suites: [],
          specs: [
            {
              title: 'completes payment',
              file: 'e2e/pay.spec.ts',
              tests: [
                {
                  projectName: 'chromium',
                  results: [
                    failCheckout
                      ? {
                          retry: 0,
                          status: 'failed',
                          duration: 1100,
                          error: { message: 'HTTP 500 Internal Server Error' },
                        }
                      : { retry: 0, status: 'passed', duration: 400 },
                  ],
                },
              ],
            },
          ],
        },
      ],
      stats: { startTime },
    });

    const store = createHistoryStore(config, { dbPathOverride: ':memory:' });
    try {
      const run1 = classifyCanonicalRun(
        redactCanonicalRun(
          adapter.parse([makePlaywrightRun('2026-12-08T10:00:00.000Z', true)], {
            project: 'payments',
            team: 'core',
            environment: 'qa',
          }),
        ),
        rules,
      );
      const run2 = classifyCanonicalRun(
        redactCanonicalRun(
          adapter.parse([makePlaywrightRun('2026-12-08T11:00:00.000Z', false)], {
            project: 'payments',
            team: 'core',
            environment: 'qa',
          }),
        ),
        rules,
      );

      await store.saveRun(run1);
      await store.saveRun(run2);

      const loaded = await store.getAllRuns(30);
      const payload = buildDashboardPayload(loaded, {
        maxRunsPerTeam: config.retention.maxRunsPerTeam,
        generatedAt: '2026-12-08T12:00:00.000Z',
      });

      expect(payload.streams[0]!.diffCounts.FIXED).toBe(1);
      expect(payload.streams[0]!.historyRuns).toHaveLength(1);

      const gzipped = serializeDashboardPayloadToGzipBase64(payload, {
        budgetBytes: config.media.maxHtmlBytes,
      });
      const html = embedGzipPayloadInHtml(
        `<!doctype html><html><head>${PAYLOAD_SCRIPT_PLACEHOLDER}</head><body></body></html>`,
        gzipped.base64,
      );
      expect(html).toContain(gzipped.base64);

      const roundTripped = deserializeDashboardPayloadFromGzipBase64(
        gzipped.base64,
      );
      expect(roundTripped).toEqual(payload);
    } finally {
      closeHistoryStore(store);
    }
  });
});
