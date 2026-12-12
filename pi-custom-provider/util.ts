import type { JsonRecord } from "./types.ts";

const REQUEST_TIMEOUT_MS = 5_000;
const MAX_MODEL_TOKEN_LIMIT = 10_000_000;
const MAX_RESPONSE_BYTES = 1024 * 1024;

// Unicode category Cc matches U+0000..U+001F and U+007F..U+009F.
const CONTROL_CHAR_RE = /\p{Cc}/u;
const CONTROL_CHAR_GLOBAL_RE = /\p{Cc}/gu;
const BOOLEAN_KEYS = ["enabled", "supported", "available", "value"] as const;
const FALSE_TYPES = new Set(["disabled", "off", "none"]);
const TRUE_TYPES = new Set(["enabled", "adaptive", "budget"]);

export function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

export function hasKeys(record: JsonRecord): boolean {
  for (const _ in record) return true;
  return false;
}

export function hasHeader(headers: Record<string, string>, lowerName: string): boolean {
  for (const key in headers) {
    if (key.toLowerCase() === lowerName) return true;
  }
  return false;
}

export function hasControlCharacters(value: string): boolean {
  return CONTROL_CHAR_RE.test(value);
}

export function sanitizeDisplayString(value: string, maxLength = 256): string {
  const cleaned = CONTROL_CHAR_RE.test(value) ? value.replace(CONTROL_CHAR_GLOBAL_RE, "") : value;
  return cleaned.trim().slice(0, maxLength);
}

export function isSafeModelId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    value === value.trim() &&
    !CONTROL_CHAR_RE.test(value)
  );
}

export function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string") return value;
  }
  return undefined;
}

export function firstNonBlankString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value;
  }
  return undefined;
}

export function toPositiveInteger(value: unknown): number | undefined {
  const parsed =
    typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= MAX_MODEL_TOKEN_LIMIT
    ? parsed
    : undefined;
}

export function toNonNegativeNumber(value: unknown): number | undefined {
  const parsed =
    typeof value === "number" || (typeof value === "string" && value.trim())
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function firstNonNegativeNumber(...values: unknown[]): number | undefined {
  for (const value of values) {
    const parsed = toNonNegativeNumber(value);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

export function pickField<T>(
  source: JsonRecord | undefined,
  keys: readonly string[],
  parse: (value: unknown) => T | undefined,
): T | undefined {
  if (!source) return undefined;
  for (const key of keys) {
    const parsed = parse(source[key]);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

export function readBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  const record = asRecord(value);
  if (!record) return undefined;
  for (const key of BOOLEAN_KEYS) {
    if (typeof record[key] === "boolean") return record[key];
  }
  if (typeof record.type === "string") {
    const type = record.type.toLowerCase();
    if (FALSE_TYPES.has(type)) return false;
    if (TRUE_TYPES.has(type)) return true;
  }
  return undefined;
}

export function mergeCompat(...values: (JsonRecord | undefined)[]): JsonRecord | undefined {
  let merged: JsonRecord | undefined;
  for (const value of values) {
    if (value) merged = Object.assign(merged ?? {}, value);
  }
  return merged && hasKeys(merged) ? merged : undefined;
}

export async function readResponseText(
  response: Response,
  maxBytes = MAX_RESPONSE_BYTES,
): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error(`response exceeds ${maxBytes} bytes`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytesRead = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytesRead += value.byteLength;
    if (bytesRead > maxBytes) {
      await reader.cancel();
      throw new Error(`response exceeds ${maxBytes} bytes`);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function fetchJson(
  url: string,
  signal: AbortSignal,
  headers: Record<string, string> = {},
  maxBytes = MAX_RESPONSE_BYTES,
  body?: string,
): Promise<unknown> {
  const response = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
    body,
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
  }
  return JSON.parse(await readResponseText(response, maxBytes)) as unknown;
}
