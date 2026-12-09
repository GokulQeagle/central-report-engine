import { z } from 'zod';
import {
  ValidationError,
  err,
  getErrorMessage,
  ok,
  type Result,
} from '../errors.js';

export const STANDARD_ENVIRONMENTS = [
  'DEV',
  'QA',
  'SIT',
  'UAT',
  'PPE',
  'STAGE',
  'PROD',
] as const;

export type StandardEnvironment = (typeof STANDARD_ENVIRONMENTS)[number];
export type Environment = StandardEnvironment | (string & {});

export type MediaMode = 'hybrid' | 'offline';
export type StorageType = 'git-json' | 'sqlite';

const ENV_NAME_REGEX = /^[A-Z0-9][A-Z0-9_-]*$/;
const REGEX_FLAGS_REGEX = /^[gimsuy]*$/;

export const EnvironmentIdentifierSchema = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .refine((value) => value.length > 0, {
    message: 'Environment name must not be empty',
  })
  .refine((value) => ENV_NAME_REGEX.test(value), {
    message:
      'Environment name must start with an alphanumeric character and contain only A-Z, 0-9, "_" or "-"',
  });

const EnvironmentsConfigSchema = z
  .object({
    allowed: z
      .array(EnvironmentIdentifierSchema)
      .min(1, 'At least one allowed environment must be configured')
      .default([...STANDARD_ENVIRONMENTS])
      .transform((values) => Array.from(new Set(values))),
    allowCustom: z.boolean().default(true),
  })
  .strict()
  .default({});

const RetentionConfigSchema = z
  .object({
    maxRunsPerTeam: z
      .number()
      .int('retention.maxRunsPerTeam must be an integer')
      .min(1, 'retention.maxRunsPerTeam must be at least 1')
      .max(1000, 'retention.maxRunsPerTeam must not exceed 1000')
      .default(30),
  })
  .strict()
  .default({});

const GitJsonStorageConfigSchema = z
  .object({
    branch: z.string().trim().min(1).default('report-history'),
    historyDir: z.string().trim().min(1).default('history'),
    remote: z.string().trim().min(1).default('origin'),
    repoPath: z.string().trim().min(1).default('.'),
    maxRetries: z.number().int().min(1).max(10).default(3),
    baseBackoffMs: z.number().int().min(0).max(60000).default(500),
  })
  .strict()
  .default({});

const SqliteStorageConfigSchema = z
  .object({
    dbPath: z.string().trim().min(1).default('.central-report/history.db'),
    busyTimeoutMs: z.number().int().min(0).max(60000).default(5000),
    walMode: z.boolean().default(true),
  })
  .strict()
  .default({});

const StorageConfigSchema = z
  .object({
    type: z.enum(['git-json', 'sqlite']).default('git-json'),
    gitJson: GitJsonStorageConfigSchema,
    sqlite: SqliteStorageConfigSchema,
  })
  .strict()
  .default({});

const MediaSettingsSchema = z
  .object({
    maxScreenshotWidth: z.number().int().min(100).max(4096).default(1024),
    webpQuality: z.number().int().min(1).max(100).default(75),
    maxHtmlBytes: z.number().int().min(102400).default(5 * 1024 * 1024),
  })
  .strict()
  .default({});

export interface NormalizedCustomRedactPattern {
  readonly pattern: string;
  readonly flags: string;
  readonly replacement: string;
  readonly label?: string;
}

const CustomRedactPatternObjectSchema = z
  .object({
    pattern: z.string().min(1, 'Redaction regex pattern must not be empty'),
    flags: z
      .string()
      .default('gi')
      .refine((flags) => REGEX_FLAGS_REGEX.test(flags), {
        message: 'Regex flags may only include g, i, m, s, u, y',
      })
      .refine((flags) => new Set(flags).size === flags.length, {
        message: 'Regex flags must not contain duplicates',
      }),
    replacement: z.string().min(1).default('[REDACTED]'),
    label: z.string().trim().min(1).optional(),
  })
  .strict();

const CustomRedactPatternSchema = z
  .union([
    z.string().min(1, 'Redaction regex pattern must not be empty'),
    CustomRedactPatternObjectSchema,
  ])
  .superRefine((entry, ctx) => {
    const pattern = typeof entry === 'string' ? entry : entry.pattern;
    const flags = typeof entry === 'string' ? 'gi' : entry.flags;
    let compiled: RegExp;
    try {
      compiled = new RegExp(pattern, flags);
    } catch (cause) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid redaction regex "${pattern}": ${getErrorMessage(cause)}`,
      });
      return;
    }

    if (compiled.test('')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Redaction regex "${pattern}" must not match an empty string`,
      });
    }
  })
  .transform((entry): NormalizedCustomRedactPattern => {
    if (typeof entry === 'string') {
      return {
        pattern: entry,
        flags: 'gi',
        replacement: '[REDACTED]',
      };
    }

    return {
      pattern: entry.pattern,
      flags: entry.flags,
      replacement: entry.replacement,
      ...(entry.label !== undefined ? { label: entry.label } : {}),
    };
  });

const SecurityConfigSchema = z
  .object({
    customRedactPatterns: z.array(CustomRedactPatternSchema).default([]),
  })
  .strict()
  .default({});

const RawReportConfigSchema = z
  .object({
    $schema: z.string().min(1).optional(),
    environments: EnvironmentsConfigSchema,
    retention: RetentionConfigSchema,
    storage: StorageConfigSchema,
    mediaMode: z.enum(['hybrid', 'offline']).default('hybrid'),
    media: MediaSettingsSchema,
    rulesPath: z.string().trim().min(1).default('rules/classification.rules.json'),
    security: SecurityConfigSchema,
  })
  .strict();

export interface ReportConfig {
  readonly $schema?: string;
  readonly environments: {
    readonly allowed: Environment[];
    readonly allowCustom: boolean;
  };
  readonly retention: {
    readonly maxRunsPerTeam: number;
  };
  readonly storage: {
    readonly type: StorageType;
    readonly gitJson: {
      readonly branch: string;
      readonly historyDir: string;
      readonly remote: string;
      readonly repoPath: string;
      readonly maxRetries: number;
      readonly baseBackoffMs: number;
    };
    readonly sqlite: {
      readonly dbPath: string;
      readonly busyTimeoutMs: number;
      readonly walMode: boolean;
    };
  };
  readonly mediaMode: MediaMode;
  readonly media: {
    readonly maxScreenshotWidth: number;
    readonly webpQuality: number;
    readonly maxHtmlBytes: number;
  };
  readonly rulesPath: string;
  readonly security: {
    readonly customRedactPatterns: NormalizedCustomRedactPattern[];
  };
}

export const ReportConfigSchema: z.ZodType<ReportConfig, z.ZodTypeDef, unknown> =
  RawReportConfigSchema.transform((parsed): ReportConfig => ({
    ...(parsed.$schema !== undefined ? { $schema: parsed.$schema } : {}),
    environments: parsed.environments,
    retention: parsed.retention,
    storage: parsed.storage,
    mediaMode: parsed.mediaMode,
    media: parsed.media,
    rulesPath: parsed.rulesPath,
    security: parsed.security,
  }));

/**
 * Purely validate and normalize an unknown configuration object into ReportConfig.
 */
export function safeParseReportConfig(
  input: unknown,
): Result<ReportConfig, ValidationError> {
  const result = ReportConfigSchema.safeParse(input);
  if (!result.success) {
    return err(ValidationError.fromIssues('report.config.json', result.error.issues));
  }
  return ok(result.data);
}

/**
 * Purely validate and normalize an unknown configuration object, throwing ValidationError on failure.
 */
export function parseReportConfig(input: unknown): ReportConfig {
  const parsed = safeParseReportConfig(input);
  if (!parsed.ok) {
    throw parsed.error;
  }
  return parsed.value;
}

/**
 * Purely parse a JSON string and validate it as ReportConfig.
 */
export function parseReportConfigJson(rawJson: string): ReportConfig {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch (cause) {
    throw new ValidationError(
      `Invalid report.config.json syntax: ${getErrorMessage(cause)}`,
      { cause },
    );
  }
  return parseReportConfig(decoded);
}

/**
 * Normalize an environment string to uppercase and validate it against ReportConfig policy.
 */
export function resolveEnvironment(
  rawEnvironment: string,
  config: Pick<ReportConfig, 'environments'>,
): Environment {
  const parsed = EnvironmentIdentifierSchema.safeParse(rawEnvironment);
  if (!parsed.success) {
    throw ValidationError.fromIssues('environment', parsed.error.issues);
  }

  const normalized = parsed.data;
  if (config.environments.allowed.includes(normalized)) {
    return normalized;
  }

  if (config.environments.allowCustom) {
    return normalized;
  }

  throw new ValidationError(
    `Environment "${normalized}" is not allowed when allowCustom is false. Allowed: ${config.environments.allowed.join(', ')}`,
    {
      issues: [
        {
          path: 'environment',
          message: `Unsupported environment "${normalized}"`,
          code: 'custom',
        },
      ],
    },
  );
}
