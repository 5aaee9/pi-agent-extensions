/**
 * Host-side fallback retry: after the provider's own retry policy (and every
 * earlier `agent/request-finish` listener) has declined a failed model request,
 * schedule another attempt in the same open step with bounded exponential
 * backoff when the failure code is in the configured eligible set.
 *
 * Each scheduled retry is recorded as the existing durable `llm/retry` event
 * before its cancellable wait, and `llm/retry-started` after the wait and
 * before the re-sent request — the same records the built-in executor uses, so
 * the host chat view, session persistence and this package's projection all
 * read one history.
 *
 * @module @indexyz/dsh-retry/src/host/recovery
 */
import { randomUUID } from "node:crypto";

import type { Context } from "@deepseek-ai/cordis";
import type { RequestFinishAction, RequestFinishPayload } from "@deepseek-ai/dsh-agent";
import type { LlmFailure } from "@deepseek-ai/dsh-llm";
import type { RetryId } from "@deepseek-ai/dsh-llm-retry";

import type { RetryState } from "./projection.ts";
import type { RetryPolicy } from "../shared/policy.ts";
import { fitsElapsedBudget, isRetryable, policyKeyOf, retryDelayMs } from "../shared/policy.ts";

/** One retry chain: contiguous retries of one open step under one policy. */
export interface Chain {
  readonly retryId: string;
  /** Retry number of the latest scheduled retry in the chain. */
  readonly retry: number;
  /** Epoch milliseconds when the first retry of the chain was scheduled. */
  readonly startedAt: number;
}

/** What the listener reads at failure time. */
export interface RecoveryDepsComplete {
  /** Current resolved policy, re-read on every decision. */
  readonly policy: () => RetryPolicy;
  /** Fold a session's log into the durable retry state. */
  readonly stateOf: (session: RequestFinishPayload["agent"]["session"]) => RetryState;
  /** Epoch milliseconds; injectable for deterministic tests. */
  readonly now?: () => number;
  /** Jitter source returning a value in [0, 1]. */
  readonly random?: () => number;
}

/**
 * Chain derived from durable retry entries for one open step: the newest entry
 * must still be waiting (`scheduled`) or in flight (`started`), and the first
 * entry carrying its `retryId` gives the chain start time.
 */
export function chainFromEntries(state: RetryState, turn: number, step: number): Chain | undefined {
  const { entries } = state.view;
  let index = entries.length - 1;
  while (index >= 0) {
    const entry = entries[index];
    if (entry !== undefined && entry.turn === turn && entry.step === step) break;
    index -= 1;
  }
  const newest = index < 0 ? undefined : entries[index];
  if (newest === undefined) return undefined;
  if (newest.state !== "scheduled" && newest.state !== "started") return undefined;
  let first = newest;
  for (let back = index - 1; back >= 0; back -= 1) {
    const prior = entries[back];
    if (prior !== undefined && prior.retryId === newest.retryId) first = prior;
  }
  return { retryId: newest.retryId, retry: newest.retry, startedAt: first.time };
}

/** Cancellable wait: resolves `true` when the timer fires, `false` on abort or disposal. */
function cancellableDelay(delayMs: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, delayMs);
    function onAbort(): void {
      clearTimeout(timer);
      resolve(false);
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** What the listener reads at failure time. */
export interface RecoveryDepsComplete {
  /** Current resolved policy, re-read on every decision. */
  readonly policy: () => RetryPolicy;
  /** Fold a session's log into the durable retry state. */
  readonly stateOf: (session: RequestFinishPayload["agent"]["session"]) => RetryState;
  /** Epoch milliseconds; injectable for deterministic tests. */
  readonly now?: () => number;
  /** Jitter source returning a value in [0, 1]. */
  readonly random?: () => number;
}

/**
 * Attach the fallback retry listener to the plugin context.
 * @param ctx - plugin context owning the listener and active waits.
 * @param deps - policy reader, projection reader, clock and jitter sources.
 */
export function registerRecovery(ctx: Context, deps: RecoveryDepsComplete): void {
  const lifetime = new AbortController();
  const active = new Set<Promise<RequestFinishAction>>();
  const random = deps.random ?? Math.random;
  const now = deps.now ?? Date.now;

  function track(operation: Promise<RequestFinishAction>): Promise<RequestFinishAction> {
    const tracked = operation.finally(() => active.delete(tracked));
    active.add(tracked);
    return tracked;
  }

  async function backoff(
    payload: RequestFinishPayload,
    policy: RetryPolicy,
    policyKey: string,
    chain: Chain,
    failure: LlmFailure,
    delayMs: number,
  ): Promise<RequestFinishAction> {
    const { agent, turn, step, config, signal } = payload;
    const fused = AbortSignal.any([signal, lifetime.signal]);
    agent.session.append("llm/retry", {
      retryId: chain.retryId as RetryId,
      turn,
      step,
      provider: config.provider,
      mode: "normal",
      policyKey,
      retry: chain.retry,
      maxRetries: policy.maxRetries,
      delayMs,
      failure,
    });
    if (!(await cancellableDelay(delayMs, fused))) return undefined;
    agent.session.append("llm/retry-started", {
      retryId: chain.retryId as RetryId,
      turn,
      step,
      retry: chain.retry,
    });
    return { kind: "retry" };
  }

  async function recover(
    payload: RequestFinishPayload,
    next: () => Promise<RequestFinishAction>,
  ): Promise<RequestFinishAction> {
    // Let the provider's own policy and any earlier listener decide first.
    const downstream = await next();
    if (downstream?.kind === "retry") return downstream;
    const { agent, turn, step, reason, signal } = payload;
    if (reason.kind !== "error") return undefined;
    if (lifetime.signal.aborted || signal.aborted) return undefined;
    const policy = deps.policy();
    const { failure } = reason;
    if (!isRetryable(policy, failure.code)) return undefined;

    const previous = chainFromEntries(deps.stateOf(agent.session), turn, step);
    if (previous !== undefined && previous.retry >= policy.maxRetries) return undefined;
    const retry = (previous?.retry ?? 0) + 1;
    const delayMs = retryDelayMs(policy, retry, random);
    if (!fitsElapsedBudget(policy, previous?.startedAt, now(), delayMs)) return undefined;
    const chain: Chain =
      previous === undefined
        ? { retryId: randomUUID(), retry, startedAt: now() }
        : { retryId: previous.retryId, retry, startedAt: previous.startedAt };
    return await backoff(payload, policy, policyKeyOf(policy), chain, failure, delayMs);
  }

  const disposeListener = ctx.on("agent/request-finish", (payload, next) =>
    track(recover(payload, next)),
  );

  ctx.effect(
    () => async () => {
      disposeListener();
      lifetime.abort(new Error("dsh-retry plugin disposed"));
      await Promise.allSettled(active);
    },
    "dsh-retry: abort and drain active recovery",
  );
}
