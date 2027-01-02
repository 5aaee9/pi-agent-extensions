/**
 * Retry policy: defaults, validation, and the bounded exponential backoff used
 * by the host recovery listener. Pure functions, no host imports, so the same
 * numbers drive the settings form's preview and the runtime decision.
 *
 * @module @indexyz/dsh-retry/src/shared/policy
 */

/** A validated, fully resolved retry policy. */
export interface RetryPolicy {
  readonly enabled: boolean;
  /** Maximum retries for one failed step chain (0 disables the fallback). */
  readonly maxRetries: number;
  /** Longest total wait since the first scheduled retry of a chain. */
  readonly maxElapsedMs: number;
  /** First retry's base wait before jitter. */
  readonly initialDelayMs: number;
  /** Exponential growth factor applied per retry; at least 1. */
  readonly multiplier: number;
  /** Cap on one retry's wait, after jitter. */
  readonly maxDelayMs: number;
  /** Symmetric random spread around the base delay, 0..1. */
  readonly jitterRatio: number;
  /** Failure codes this plugin retries when the built-in policy declined. */
  readonly retryableCodes: readonly string[];
}

/** Default retryable failure codes; `PI_AI_ERROR` is the case the built-in policy leaves out. */
export const DEFAULT_RETRYABLE_CODES: readonly string[] = Object.freeze([
  "PI_AI_ERROR",
  "RATE_LIMIT",
  "SERVER",
  "TIMEOUT",
  "TRANSPORT",
  "STREAM_CLOSED",
]);

/** Default policy applied when the row config omits fields. */
export const DEFAULT_POLICY: RetryPolicy = Object.freeze({
  enabled: true,
  maxRetries: 5,
  maxElapsedMs: 120_000,
  initialDelayMs: 500,
  multiplier: 2,
  maxDelayMs: 10_000,
  jitterRatio: 0.1,
  retryableCodes: DEFAULT_RETRYABLE_CODES,
});

/** Largest delay a Node timer can schedule reliably. */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

/** The partially specified policy as a row config or settings edit carries it. */
export type RetryPolicyInput = Partial<{
  enabled: boolean;
  maxRetries: number;
  maxElapsedMs: number;
  initialDelayMs: number;
  multiplier: number;
  maxDelayMs: number;
  jitterRatio: number;
  retryableCodes: readonly string[];
}>;

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Validate a policy input and fill omitted fields from `DEFAULT_POLICY`.
 * @param input - untrusted partial policy (row config, tests, or settings form).
 * @returns the resolved policy.
 * @throws Error naming the offending field when a value is outside its bounds.
 */
export function resolvePolicy(input: RetryPolicyInput): RetryPolicy {
  const enabled = input.enabled ?? DEFAULT_POLICY.enabled;
  if (typeof enabled !== "boolean") throw new Error("retry.enabled must be a boolean");

  const maxRetries = input.maxRetries ?? DEFAULT_POLICY.maxRetries;
  if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
    throw new Error("retry.maxRetries must be a non-negative safe integer");
  }

  const maxElapsedMs = input.maxElapsedMs ?? DEFAULT_POLICY.maxElapsedMs;
  if (!isPositiveFinite(maxElapsedMs) || maxElapsedMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `retry.maxElapsedMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`,
    );
  }

  const maxDelayMs = input.maxDelayMs ?? DEFAULT_POLICY.maxDelayMs;
  if (!isPositiveFinite(maxDelayMs) || maxDelayMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `retry.maxDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`,
    );
  }

  const initialDelayMs = input.initialDelayMs ?? DEFAULT_POLICY.initialDelayMs;
  if (!isPositiveFinite(initialDelayMs) || initialDelayMs > MAX_TIMER_DELAY_MS) {
    throw new Error(
      `retry.initialDelayMs must be a positive finite number no greater than ${MAX_TIMER_DELAY_MS}`,
    );
  }
  if (initialDelayMs > maxDelayMs) {
    throw new Error("retry.initialDelayMs must be less than or equal to retry.maxDelayMs");
  }

  const multiplier = input.multiplier ?? DEFAULT_POLICY.multiplier;
  if (!isPositiveFinite(multiplier) || multiplier < 1 || multiplier > 1_000) {
    throw new Error("retry.multiplier must be a finite number between 1 and 1000");
  }

  const jitterRatio = input.jitterRatio ?? DEFAULT_POLICY.jitterRatio;
  if (
    typeof jitterRatio !== "number" ||
    !Number.isFinite(jitterRatio) ||
    jitterRatio < 0 ||
    jitterRatio > 1
  ) {
    throw new Error("retry.jitterRatio must be a number between 0 and 1");
  }

  const rawCodes = input.retryableCodes ?? DEFAULT_POLICY.retryableCodes;
  if (!Array.isArray(rawCodes) || rawCodes.length === 0) {
    throw new Error("retry.retryableCodes must be a non-empty list of failure codes");
  }
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const code of rawCodes) {
    if (typeof code !== "string" || code.length === 0) {
      throw new Error("retry.retryableCodes must contain only non-empty strings");
    }
    if (seen.has(code)) throw new Error(`retry.retryableCodes contains duplicate code "${code}"`);
    seen.add(code);
    codes.push(code);
  }

  return Object.freeze({
    enabled,
    maxRetries,
    maxElapsedMs,
    initialDelayMs,
    multiplier,
    maxDelayMs,
    jitterRatio,
    retryableCodes: Object.freeze(codes),
  });
}

/**
 * The base (pre-jitter) wait for retry number `retry` (1-based).
 * @param policy - resolved policy.
 * @param retry - 1-based retry number within the chain.
 * @returns the capped exponential base delay in milliseconds.
 */
export function baseDelayMs(policy: RetryPolicy, retry: number): number {
  const exponent = Math.min(Math.max(1, retry) - 1, 1024);
  const raw = policy.initialDelayMs * policy.multiplier ** exponent;
  if (!Number.isFinite(raw)) return policy.maxDelayMs;
  return Math.min(raw, policy.maxDelayMs);
}

/**
 * One retry's local delay: capped exponential base with symmetric jitter.
 * The result never exceeds `policy.maxDelayMs`.
 * @param policy - resolved policy.
 * @param retry - 1-based retry number within the chain.
 * @param random - sample in [0, 1]; defaults to `Math.random`.
 * @returns the delay in milliseconds.
 */
export function retryDelayMs(
  policy: RetryPolicy,
  retry: number,
  random: () => number = Math.random,
): number {
  const base = baseDelayMs(policy, retry);
  const sample = Math.min(1, Math.max(0, random()));
  const factor = 1 - policy.jitterRatio + 2 * policy.jitterRatio * sample;
  return Math.min(base * factor, policy.maxDelayMs);
}

/**
 * Whether another retry fits the elapsed budget: the planned delay must finish
 * within `maxElapsedMs` of the first scheduled retry in the chain.
 * @param policy - resolved policy.
 * @param startedAt - epoch milliseconds of the first scheduled retry, or `undefined` before one exists.
 * @param now - current epoch milliseconds.
 * @param delayMs - the planned wait for the candidate retry.
 */
export function fitsElapsedBudget(
  policy: RetryPolicy,
  startedAt: number | undefined,
  now: number,
  delayMs: number,
): boolean {
  if (startedAt === undefined) return delayMs <= policy.maxElapsedMs;
  return now - startedAt + delayMs <= policy.maxElapsedMs;
}

/**
 * Stable key for this plugin's effective policy: a chain restarts when any
 * field that changes its behavior changes. Sorted codes keep set order irrelevant.
 * @param policy - resolved policy.
 */
export function policyKeyOf(policy: RetryPolicy): string {
  return JSON.stringify([
    "dsh-retry",
    policy.enabled,
    policy.maxRetries,
    policy.maxElapsedMs,
    policy.initialDelayMs,
    policy.multiplier,
    policy.maxDelayMs,
    policy.jitterRatio,
    [...policy.retryableCodes].sort(),
  ]);
}

/** Whether the resolved policy would retry a failure with `code`. */
export function isRetryable(policy: RetryPolicy, code: string): boolean {
  return policy.enabled && policy.maxRetries > 0 && policy.retryableCodes.includes(code);
}
