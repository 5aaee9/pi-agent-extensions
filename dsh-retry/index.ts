/**
 * Host entry for `@indexyz/dsh-retry`: registers the durable retry history
 * projection and the fallback `agent/request-finish` listener that retries
 * eligible failures within the open turn.
 *
 * @module @indexyz/dsh-retry
 */
import z from "@deepseek-ai/schemastery";
import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-session-projection";

import { retryProjection } from "./src/host/projection.ts";
import { registerRecovery } from "./src/host/recovery.ts";
import {
  DEFAULT_RETRYABLE_CODES,
  resolvePolicy,
  type RetryPolicyInput,
} from "./src/shared/policy.ts";

export type { RetryPolicy, RetryPolicyInput } from "./src/shared/policy.ts";
export type { RetryEntry, RetryOutcome, RetryView } from "./src/shared/view.ts";
export { DEFAULT_POLICY, DEFAULT_RETRYABLE_CODES } from "./src/shared/policy.ts";
export { retryProjection } from "./src/host/projection.ts";

export const name = "dsh-retry";
export const inject = ["sessionProjections"] as const;

/** A `.volatile()` Config field: the Loader parses it into a stable reference read with `get()`. */
export interface VolatileField<T> {
  get(): T | undefined;
}

/** Row configuration as `apply` receives it. */
export interface RetryConfig {
  enabled?: boolean | VolatileField<boolean>;
  maxRetries?: number | VolatileField<number>;
  maxElapsedMs?: number | VolatileField<number>;
  initialDelayMs?: number | VolatileField<number>;
  multiplier?: number | VolatileField<number>;
  maxDelayMs?: number | VolatileField<number>;
  jitterRatio?: number | VolatileField<number>;
  retryableCodes?: string[] | VolatileField<string[]>;
}

const CodeList = z.array(z.string().min(1)).min(1);

/**
 * Validated row configuration. Every field is `.volatile()` so the Settings
 * page writes them through `remote:settings` and the running plugin reads the
 * new value on the next retry decision without a restart.
 */
export const Config = z.object({
  enabled: z.boolean().default(true).volatile(),
  maxRetries: z.natural().default(5).volatile(),
  maxElapsedMs: z.number().min(1).default(120_000).volatile(),
  initialDelayMs: z.number().min(1).default(500).volatile(),
  multiplier: z.number().min(1).default(2).volatile(),
  maxDelayMs: z.number().min(1).default(10_000).volatile(),
  jitterRatio: z.number().min(0).max(1).default(0.1).volatile(),
  retryableCodes: z
    .union([CodeList, z.const(undefined)])
    .default([...DEFAULT_RETRYABLE_CODES])
    .volatile(),
});

function liveValue<T>(field: T | VolatileField<T> | undefined, fallback: T): T {
  if (field === undefined) return fallback;
  if (typeof field === "object" && field !== null) {
    const reference = field as VolatileField<T>;
    if (typeof reference.get === "function") return reference.get() ?? fallback;
  }
  return field as T;
}

function plainInput(config: RetryConfig): RetryPolicyInput {
  return {
    enabled: liveValue(config.enabled, true),
    maxRetries: liveValue(config.maxRetries, 5),
    maxElapsedMs: liveValue(config.maxElapsedMs, 120_000),
    initialDelayMs: liveValue(config.initialDelayMs, 500),
    multiplier: liveValue(config.multiplier, 2),
    maxDelayMs: liveValue(config.maxDelayMs, 10_000),
    jitterRatio: liveValue(config.jitterRatio, 0.1),
    retryableCodes: liveValue(config.retryableCodes, DEFAULT_RETRYABLE_CODES as string[]),
  };
}

/**
 * Register the retry history projection and the fallback recovery listener.
 * @param ctx - plugin context; the listener and projection disposed with it.
 * @param config - validated row configuration (volatile fields arrive as references).
 */
export async function apply(ctx: Context, config: RetryConfig = {}): Promise<void> {
  // Validate the initial values eagerly: invalid configuration fails plugin load.
  resolvePolicy(plainInput(config));
  const handle = await ctx.sessionProjections.register(retryProjection);
  registerRecovery(ctx, {
    policy: () => resolvePolicy(plainInput(config)),
    // The projection handle folds the session's log into RetryState (view + open location).
    stateOf: (session) => handle.stateOf(session),
  });
}
