import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ClassificationRule, FailureCategory } from '@org/central-report-core';
import {
  DEFAULT_CONFIG_PATH,
  DEFAULT_RULES_PATH,
  createDefaultCliIo,
  loadClassificationRulesFromFile,
  loadEngineConfig,
  type CliIo,
} from '../cli-utils.js';

export interface ValidateRulesOptions {
  readonly rules?: string;
  readonly config?: string;
}

export interface ValidateRulesResult {
  readonly rulesPath: string;
  readonly ruleCount: number;
  readonly byCategory: Record<Exclude<FailureCategory, 'UNKNOWN'>, number>;
  readonly rules: ClassificationRule[];
}

function resolveRulesTargetPath(
  cwd: string,
  options: ValidateRulesOptions,
): string {
  if (options.rules !== undefined && options.rules.trim().length > 0) {
    return options.rules.trim();
  }

  if (options.config !== undefined && options.config.trim().length > 0) {
    const { config } = loadEngineConfig(cwd, options.config.trim());
    return config.rulesPath;
  }

  const defaultCfgAbs = resolve(cwd, DEFAULT_CONFIG_PATH);
  if (existsSync(defaultCfgAbs)) {
    const { config } = loadEngineConfig(cwd, DEFAULT_CONFIG_PATH);
    return config.rulesPath;
  }

  return DEFAULT_RULES_PATH;
}

/**
 * Execute `central-report validate-rules` against a classification rulebook file.
 */
export function runValidateRulesCommand(
  options: ValidateRulesOptions = {},
  io: CliIo = createDefaultCliIo(),
): ValidateRulesResult {
  const targetRulesPath = resolveRulesTargetPath(io.cwd, options);
  const { rules, resolvedPath } = loadClassificationRulesFromFile(
    io.cwd,
    targetRulesPath,
  );

  const byCategory: Record<Exclude<FailureCategory, 'UNKNOWN'>, number> = {
    SCRIPT_ISSUE: 0,
    APP_BUG: 0,
    ENV_ISSUE: 0,
  };

  for (const rule of rules) {
    byCategory[rule.category] += 1;
  }

  io.log(
    `[OK] Validated ${rules.length} classification rules in "${resolvedPath}" (` +
      `ENV_ISSUE=${byCategory.ENV_ISSUE}, SCRIPT_ISSUE=${byCategory.SCRIPT_ISSUE}, APP_BUG=${byCategory.APP_BUG}).`,
  );

  return {
    rulesPath: resolvedPath,
    ruleCount: rules.length,
    byCategory,
    rules,
  };
}
