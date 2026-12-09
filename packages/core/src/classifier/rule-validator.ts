import { z } from 'zod';
import {
  ValidationError,
  err,
  getErrorMessage,
  ok,
  type Result,
} from '../errors.js';
import type { ClassificationRule } from '../schema/canonical.schema.js';

const REGEX_FLAGS_REGEX = /^[gimsuy]*$/;

export const RuleCategorySchema = z.enum([
  'SCRIPT_ISSUE',
  'APP_BUG',
  'ENV_ISSUE',
]);

const RawRuleMatchSchema = z
  .object({
    errorRegex: z.string().min(1, 'match.errorRegex must not be empty'),
    flags: z
      .string()
      .refine((flags) => REGEX_FLAGS_REGEX.test(flags), {
        message: 'match.flags may only include g, i, m, s, u, y',
      })
      .refine((flags) => new Set(flags).size === flags.length, {
        message: 'match.flags must not contain duplicate characters',
      })
      .optional(),
  })
  .strict()
  .superRefine((match, ctx) => {
    const flags = match.flags ?? 'i';
    let compiled: RegExp;
    try {
      compiled = new RegExp(match.errorRegex, flags);
    } catch (cause) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['errorRegex'],
        message: `Invalid regex "${match.errorRegex}": ${getErrorMessage(cause)}`,
      });
      return;
    }

    if (compiled.test('')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['errorRegex'],
        message: `Regex "${match.errorRegex}" must not match an empty string`,
      });
    }
  });

const RawClassificationRuleSchema = z
  .object({
    id: z.string().trim().min(1, 'Rule id must not be empty'),
    priority: z
      .number()
      .int('Rule priority must be an integer')
      .min(0, 'Rule priority must be >= 0'),
    category: RuleCategorySchema,
    match: RawRuleMatchSchema,
    summary: z.string().trim().min(1, 'Rule summary must not be empty'),
    suggestedAction: z
      .string()
      .trim()
      .min(1, 'Rule suggestedAction must not be empty'),
  })
  .strict();

export const ClassificationRuleSchema: z.ZodType<
  ClassificationRule,
  z.ZodTypeDef,
  unknown
> = RawClassificationRuleSchema.transform(
  (rule): ClassificationRule => ({
    id: rule.id,
    priority: rule.priority,
    category: rule.category,
    match: {
      errorRegex: rule.match.errorRegex,
      ...(rule.match.flags !== undefined ? { flags: rule.match.flags } : {}),
    },
    summary: rule.summary,
    suggestedAction: rule.suggestedAction,
  }),
);

const RuleArrayWithUniqueIdsSchema = z
  .array(ClassificationRuleSchema)
  .superRefine((rules, ctx) => {
    const seen = new Set<string>();
    rules.forEach((rule, index) => {
      if (seen.has(rule.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'id'],
          message: `Duplicate rule id "${rule.id}"`,
        });
      }
      seen.add(rule.id);
    });
  });

const RulebookObjectSchema = z
  .object({
    $schema: z.string().min(1).optional(),
    rules: RuleArrayWithUniqueIdsSchema,
  })
  .strict();

export const RulebookSchema: z.ZodType<
  ClassificationRule[],
  z.ZodTypeDef,
  unknown
> = z
  .union([RuleArrayWithUniqueIdsSchema, RulebookObjectSchema])
  .transform((parsed) =>
    sortClassificationRules(Array.isArray(parsed) ? parsed : parsed.rules),
  );

/**
 * Purely return a new array of rules sorted by ascending priority (lowest number first),
 * preserving file order stably on priority ties.
 */
export function sortClassificationRules(
  rules: readonly ClassificationRule[],
): ClassificationRule[] {
  return [...rules].sort((a, b) => a.priority - b.priority);
}

/**
 * Purely validate an unknown rulebook (array or { rules: [...] }) and return sorted rules as a Result.
 */
export function safeParseClassificationRules(
  input: unknown,
): Result<ClassificationRule[], ValidationError> {
  const result = RulebookSchema.safeParse(input);
  if (!result.success) {
    return err(
      ValidationError.fromIssues('classification.rules.json', result.error.issues),
    );
  }
  return ok(result.data);
}

/**
 * Purely validate an unknown rulebook and return priority-sorted rules, throwing ValidationError on failure.
 */
export function parseClassificationRules(
  input: unknown,
): ClassificationRule[] {
  const parsed = safeParseClassificationRules(input);
  if (!parsed.ok) {
    throw parsed.error;
  }
  return parsed.value;
}

/**
 * Purely parse a JSON string and validate it as a classification rulebook, returning a typed Result.
 */
export function safeParseClassificationRulesJson(
  rawJson: string,
): Result<ClassificationRule[], ValidationError> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch (cause) {
    return err(
      new ValidationError(
        `Invalid classification.rules.json syntax: ${getErrorMessage(cause)}`,
        { cause },
      ),
    );
  }
  return safeParseClassificationRules(decoded);
}

/**
 * Purely parse a JSON string and validate it as a classification rulebook, throwing ValidationError on failure.
 */
export function parseClassificationRulesJson(
  rawJson: string,
): ClassificationRule[] {
  const parsed = safeParseClassificationRulesJson(rawJson);
  if (!parsed.ok) {
    throw parsed.error;
  }
  return parsed.value;
}
