import { gunzipSync, gzipSync } from 'node:zlib';
import { ValidationError, getErrorMessage } from '../errors.js';
import { emitStorageWarning, type StorageLogger } from '../storage/store.utils.js';
import {
  DashboardPayloadSchema,
  type DashboardPayload,
} from './payload.builder.js';

export const DEFAULT_HTML_BUDGET_BYTES = 5 * 1024 * 1024;
export const PAYLOAD_SCRIPT_ELEMENT_ID = 'central-report-data';
export const PAYLOAD_SCRIPT_PLACEHOLDER =
  '<script id="central-report-data" type="application/x-central-report-gzip"></script>';

const STRICT_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;
const MAX_GUNZIP_BYTES = 128 * 1024 * 1024;

export interface GzipSerializeOptions {
  readonly compressionLevel?: number;
  readonly budgetBytes?: number;
  readonly validate?: boolean;
  readonly logger?: StorageLogger;
}

export interface SerializedGzipPayload {
  readonly base64: string;
  readonly rawJsonBytes: number;
  readonly gzipBytes: number;
  readonly base64Bytes: number;
  readonly compressionRatio: number;
  readonly budgetBytes: number;
  readonly exceedsBudget: boolean;
}

/**
 * Compress a DashboardPayload with gzipSync and encode it as Base64 for single-file HTML embedding.
 */
export function serializeDashboardPayloadToGzipBase64(
  payload: DashboardPayload,
  options: GzipSerializeOptions = {},
): SerializedGzipPayload {
  const shouldValidate = options.validate ?? true;
  let canonicalPayload = payload;
  if (shouldValidate) {
    const parsed = DashboardPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw ValidationError.fromIssues('DashboardPayload', parsed.error.issues);
    }
    canonicalPayload = parsed.data;
  }

  const level = Math.min(9, Math.max(1, Math.round(options.compressionLevel ?? 9)));
  const budgetBytes = Math.max(1, options.budgetBytes ?? DEFAULT_HTML_BUDGET_BYTES);

  const jsonBuffer = Buffer.from(JSON.stringify(canonicalPayload), 'utf8');
  const gzipBuffer = gzipSync(jsonBuffer, { level });
  const base64 = gzipBuffer.toString('base64');

  const rawJsonBytes = jsonBuffer.byteLength;
  const gzipBytes = gzipBuffer.byteLength;
  const base64Bytes = Buffer.byteLength(base64, 'ascii');
  const compressionRatio =
    rawJsonBytes > 0
      ? Math.round((gzipBytes / rawJsonBytes) * 10000) / 10000
      : 1;
  const exceedsBudget = base64Bytes > budgetBytes;

  if (exceedsBudget) {
    emitStorageWarning(
      options.logger,
      'Compressed dashboard payload exceeds configured HTML byte budget',
      {
        base64Bytes,
        budgetBytes,
        rawJsonBytes,
        gzipBytes,
      },
    );
  }

  return {
    base64,
    rawJsonBytes,
    gzipBytes,
    base64Bytes,
    compressionRatio,
    budgetBytes,
    exceedsBudget,
  };
}

/**
 * Decode and validate a Base64-encoded Gzip DashboardPayload back into a typed object.
 */
export function deserializeDashboardPayloadFromGzipBase64(
  base64Input: string,
): DashboardPayload {
  const trimmed = base64Input.trim();
  if (trimmed.length === 0 || !STRICT_BASE64_REGEX.test(trimmed)) {
    throw new ValidationError(
      'Invalid Base64 gzip payload string: expected non-empty valid Base64 content',
    );
  }

  let decompressed: Buffer;
  try {
    decompressed = gunzipSync(Buffer.from(trimmed, 'base64'), {
      maxOutputLength: MAX_GUNZIP_BYTES,
    });
  } catch (cause) {
    throw new ValidationError(
      `Failed to decompress gzip dashboard payload: ${getErrorMessage(cause)}`,
      { cause },
    );
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(decompressed.toString('utf8'));
  } catch (cause) {
    throw new ValidationError(
      `Invalid JSON inside decompressed dashboard payload: ${getErrorMessage(cause)}`,
      { cause },
    );
  }

  const parsed = DashboardPayloadSchema.safeParse(decoded);
  if (!parsed.success) {
    throw ValidationError.fromIssues('DashboardPayload', parsed.error.issues);
  }
  return parsed.data;
}

/**
 * Inject a validated Base64-encoded gzip payload into the standalone HTML template.
 */
export function embedGzipPayloadInHtml(
  htmlTemplate: string,
  gzipBase64: string,
): string {
  const trimmed = gzipBase64.trim();
  if (trimmed.length === 0 || !STRICT_BASE64_REGEX.test(trimmed)) {
    throw new ValidationError(
      'Refusing to embed non-Base64 payload into HTML template',
    );
  }

  const replacement = `<script id="${PAYLOAD_SCRIPT_ELEMENT_ID}" type="application/x-central-report-gzip">${trimmed}</script>`;
  const placeholderIndex = htmlTemplate.indexOf(PAYLOAD_SCRIPT_PLACEHOLDER);
  if (placeholderIndex !== -1) {
    return (
      htmlTemplate.slice(0, placeholderIndex) +
      replacement +
      htmlTemplate.slice(placeholderIndex + PAYLOAD_SCRIPT_PLACEHOLDER.length)
    );
  }

  const bodyCloseIndex = htmlTemplate.lastIndexOf('</body>');
  if (bodyCloseIndex !== -1) {
    return (
      htmlTemplate.slice(0, bodyCloseIndex) +
      `${replacement}\n` +
      htmlTemplate.slice(bodyCloseIndex)
    );
  }

  throw new ValidationError(
    `HTML template does not contain "${PAYLOAD_SCRIPT_PLACEHOLDER}" or a closing </body> tag`,
  );
}
