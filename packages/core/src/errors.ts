export type CentralReportErrorCode =
  | 'VALIDATION_ERROR'
  | 'INGESTION_ERROR'
  | 'STORAGE_CONCURRENCY_ERROR'
  | 'RULE_ERROR'
  | 'MEDIA_ERROR'
  | 'STORAGE_ERROR';

export interface CentralReportErrorOptions {
  readonly cause?: unknown;
  readonly context?: Readonly<Record<string, unknown>>;
}

export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
  readonly code?: string;
}

export interface ZodLikeIssue {
  readonly path: ReadonlyArray<string | number>;
  readonly message: string;
  readonly code?: string;
}

export interface SerializedCentralReportError {
  readonly name: string;
  readonly code: CentralReportErrorCode;
  readonly message: string;
  readonly context?: Readonly<Record<string, unknown>>;
  readonly cause?: string;
}

export interface ValidationErrorOptions extends CentralReportErrorOptions {
  readonly issues?: readonly ValidationIssue[];
}

export interface IngestionErrorOptions extends CentralReportErrorOptions {
  readonly adapter?: string;
  readonly source?: string;
}

export interface StorageConcurrencyErrorOptions extends CentralReportErrorOptions {
  readonly attempts: number;
  readonly backend: string;
}

export type Result<T, E extends Error = CentralReportError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

/**
 * Safely extract a human-readable message from an unknown caught value.
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (
    typeof error === 'number' ||
    typeof error === 'boolean' ||
    typeof error === 'bigint'
  ) {
    return String(error);
  }
  if (error === null || error === undefined) {
    return String(error);
  }
  try {
    return JSON.stringify(error);
  } catch {
    return 'Unknown non-serializable error';
  }
}

/**
 * Base structured error for all domain failures in Central Report Engine.
 */
export class CentralReportError extends Error {
  readonly code: CentralReportErrorCode;
  readonly context?: Readonly<Record<string, unknown>>;

  constructor(
    code: CentralReportErrorCode,
    message: string,
    options?: CentralReportErrorOptions,
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : {});
    this.name = new.target.name;
    this.code = code;
    if (options?.context !== undefined) {
      this.context = options.context;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }

  toJSON(): SerializedCentralReportError {
    const base: SerializedCentralReportError = {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.context !== undefined ? { context: this.context } : {}),
      ...(this.cause !== undefined ? { cause: getErrorMessage(this.cause) } : {}),
    };
    return base;
  }
}

/**
 * Raised when schema or configuration boundary validation fails.
 */
export class ValidationError extends CentralReportError {
  readonly issues: readonly ValidationIssue[];

  constructor(message: string, options?: ValidationErrorOptions) {
    super('VALIDATION_ERROR', message, options);
    this.issues = options?.issues ?? [];
  }

  /**
   * Build a ValidationError from Zod-compatible validation issues.
   */
  static fromIssues(
    subject: string,
    rawIssues: readonly ZodLikeIssue[],
    options?: CentralReportErrorOptions,
  ): ValidationError {
    const issues: ValidationIssue[] = rawIssues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '<root>',
      message: issue.message,
      ...(issue.code !== undefined ? { code: issue.code } : {}),
    }));

    const detail = issues
      .map((issue) => `${issue.path}: ${issue.message}`)
      .join('; ');
    const message =
      detail.length > 0
        ? `Invalid ${subject}: ${detail}`
        : `Invalid ${subject}`;

    return new ValidationError(message, {
      ...options,
      issues,
    });
  }

  override toJSON(): SerializedCentralReportError & {
    readonly issues: readonly ValidationIssue[];
  } {
    return {
      ...super.toJSON(),
      issues: this.issues,
    };
  }
}

/**
 * Raised when raw test-runner input cannot be parsed or ingested.
 */
export class IngestionError extends CentralReportError {
  readonly adapter?: string;
  readonly source?: string;

  constructor(message: string, options?: IngestionErrorOptions) {
    super('INGESTION_ERROR', message, options);
    if (options?.adapter !== undefined) {
      this.adapter = options.adapter;
    }
    if (options?.source !== undefined) {
      this.source = options.source;
    }
  }

  override toJSON(): SerializedCentralReportError & {
    readonly adapter?: string;
    readonly source?: string;
  } {
    return {
      ...super.toJSON(),
      ...(this.adapter !== undefined ? { adapter: this.adapter } : {}),
      ...(this.source !== undefined ? { source: this.source } : {}),
    };
  }
}

/**
 * Raised when concurrent storage access exhausts retry or lock limits.
 */
export class StorageConcurrencyError extends CentralReportError {
  readonly attempts: number;
  readonly backend: string;

  constructor(message: string, options: StorageConcurrencyErrorOptions) {
    super('STORAGE_CONCURRENCY_ERROR', message, options);
    this.attempts = options.attempts;
    this.backend = options.backend;
  }

  override toJSON(): SerializedCentralReportError & {
    readonly attempts: number;
    readonly backend: string;
  } {
    return {
      ...super.toJSON(),
      attempts: this.attempts,
      backend: this.backend,
    };
  }
}

export function isCentralReportError(error: unknown): error is CentralReportError {
  return error instanceof CentralReportError;
}

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E extends Error>(error: E): Result<never, E> {
  return { ok: false, error };
}
