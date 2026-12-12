import { randomUUID } from "node:crypto";
import { chmod, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { MAX_RESPONSE_BYTES, REQUEST_TIMEOUT_MS } from "./types.ts";

const MAX_MODEL_TOKEN_LIMIT = 10_000_000;
const ESC = String.fromCharCode(27);
const ANSI_ESCAPE = new RegExp(`${ESC}\\[[0-?]*[ -/]*[@-~]`, "g");
const RETRYABLE_DOM_ERRORS = new Set(["AbortError", "NetworkError", "TimeoutError"]);
const RETRYABLE_ERROR_CODES = new Set([
  "eai_again",
  "econnrefused",
  "econnreset",
  "enotfound",
  "etimedout",
]);
const RETRYABLE_MESSAGE = /fetch failed|socket hang up|terminated|timeout/;

// Pi's extension API has no accessor for this. `--offline` reaches extensions as
// PI_OFFLINE=1, which Pi sets before it loads them.
export function isOffline() {
  const value = process.env.PI_OFFLINE?.toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export function hasControlCharacters(value: string) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

export function sanitizeDisplayString(value: string, maxLength = 256) {
  const stripped = value.includes(ESC) ? value.replace(ANSI_ESCAPE, "") : value;
  if (!hasControlCharacters(stripped)) return stripped.trim().slice(0, maxLength);
  let clean = "";
  for (let i = 0; i < stripped.length; i += 1) {
    const code = stripped.charCodeAt(i);
    if (code > 0x1f && (code < 0x7f || code > 0x9f)) clean += stripped[i]!;
  }
  return clean.trim().slice(0, maxLength);
}

export function isSafeModelId(value: unknown, maxLength = 256): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    value === value.trim() &&
    !hasControlCharacters(value)
  );
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function isRetryableError(error: unknown) {
  if (error instanceof DOMException) return RETRYABLE_DOM_ERRORS.has(error.name);
  if (!(error instanceof Error)) return false;
  const cause = error.cause as { code?: unknown } | undefined;
  const code = typeof cause?.code === "string" ? cause.code.toLowerCase() : "";
  return RETRYABLE_ERROR_CODES.has(code) || RETRYABLE_MESSAGE.test(error.message.toLowerCase());
}

export function discardResponse(response: Response) {
  void response.body?.cancel().catch(() => undefined);
}

async function readResponseText(response: Response) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    discardResponse(response);
    throw new Error(`response exceeds ${MAX_RESPONSE_BYTES} bytes`);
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
    if (bytesRead > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error(`response exceeds ${MAX_RESPONSE_BYTES} bytes`);
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

type TextFetchResult =
  | { response: Response; text: string }
  | { response: Response; bodyError: unknown }
  | { response: Response };

export async function fetchText(
  url: string,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<TextFetchResult | null> {
  if (init.signal?.aborted) return null;
  try {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
    const response = await fetch(url, { ...init, redirect: "error", signal });
    if (!response.ok) return { response };
    try {
      return { response, text: await readResponseText(response) };
    } catch (bodyError) {
      discardResponse(response);
      return { response, bodyError };
    }
  } catch {
    return null;
  }
}

export async function atomicWriteJson(path: string, data: unknown, permissions: number) {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    const file = await open(temporary, "wx", permissions);
    try {
      await file.writeFile(`${JSON.stringify(data, null, 2)}\n`);
      // Flush before the rename so a crash cannot leave an empty replacement.
      await file.sync();
    } finally {
      await file.close();
    }
    await chmod(temporary, permissions);
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export function createSerialQueue() {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work);
    queue = run.catch(() => undefined);
    return run;
  };
}

export function toInputModalities(value: unknown): ("text" | "image")[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const input: ("text" | "image")[] = [];
  for (const entry of value) {
    if ((entry === "text" || entry === "image") && !input.includes(entry)) input.push(entry);
  }
  return input.length ? input : undefined;
}

export function toPositiveInteger(value: unknown) {
  const parsed =
    typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= MAX_MODEL_TOKEN_LIMIT
    ? parsed
    : undefined;
}

function toFiniteNumber(value: unknown) {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function toNonNegativeNumber(value: unknown) {
  const parsed = toFiniteNumber(value);
  return parsed === undefined ? undefined : Math.max(0, parsed);
}

function toStrictNonNegativeNumber(value: unknown) {
  const parsed = toFiniteNumber(value);
  return parsed !== undefined && parsed >= 0 ? parsed : undefined;
}

function firstMatching<T>(values: unknown[], parse: (value: unknown) => T | undefined) {
  for (const value of values) {
    const parsed = parse(value);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

export const firstPositiveInteger = (...values: unknown[]) =>
  firstMatching(values, toPositiveInteger);
export const firstNumber = (...values: unknown[]) => firstMatching(values, toNonNegativeNumber);
export const firstStrictNonNegativeNumber = (...values: unknown[]) =>
  firstMatching(values, toStrictNonNegativeNumber);
export const firstString = (...values: unknown[]) =>
  firstMatching(values, (value) =>
    typeof value === "string" ? sanitizeDisplayString(value) || undefined : undefined,
  );

export function firstMaxTokensWithinContext(
  contextWindow: number | undefined,
  ...values: (number | undefined)[]
) {
  for (const value of values) {
    if (value !== undefined && (contextWindow === undefined || value <= contextWindow)) {
      return value;
    }
  }
  return undefined;
}
