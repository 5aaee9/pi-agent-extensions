import { describe, expect, it } from "vitest";

import { retryProjection } from "../src/host/projection.ts";
import type { RetryState } from "../src/host/projection.ts";
import type { RetryEntry, RetryView } from "../src/shared/view.ts";

const fresh = (): RetryState => retryProjection.init();

/** Fold one event the way the registry drives the unit. */
function fold(state: RetryState, type: string, data: unknown, time: number): RetryState {
  return retryProjection.apply(state, { type, data, seq: 1, time } as never);
}

const failure = { code: "PI_AI_ERROR", message: "pi-ai stream ended pending" };

function scheduled(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    retryId: "r1",
    turn: 1,
    step: 1,
    provider: "chat",
    mode: "normal",
    policyKey: "k",
    retry: 1,
    maxRetries: 2,
    delayMs: 100,
    failure,
    ...overrides,
  };
}

describe("retry projection", () => {
  it("reports the live retry count while scheduled", () => {
    const state = fold(fresh(), "llm/retry", scheduled({ retry: 2, delayMs: 1000 }), 1000);
    const view: RetryView = retryProjection.wire.view(state);
    expect(view.active).toMatchObject({ retry: 2, maxRetries: 2, turn: 1, step: 1 });
    expect(view.entries).toHaveLength(1);
    expect(view.entries[0]).toMatchObject({
      retry: 2,
      state: "scheduled",
      code: "PI_AI_ERROR",
      delayMs: 1000,
    });
    expect(view.totals.retries).toBe(1);
  });

  it("keeps the count active while the retried request runs, then marks success", () => {
    let state = fold(fresh(), "llm/retry", scheduled(), 1000);
    state = fold(state, "llm/retry-started", { retryId: "r1", turn: 1, step: 1, retry: 1 }, 1100);
    expect(state.view.active?.retry).toBe(1);
    expect(state.view.entries[0]?.state).toBe("started");
    state = fold(
      state,
      "assistant/message",
      { turn: 1, step: 1, message: { source: { provider: "chat", model: "m" } } },
      1200,
    );
    expect(retryProjection.wire.view(state).active).toBeNull();
    expect(state.view.entries[0]?.state).toBe("succeeded");
  });

  it("classifies failure and cancellation from turn endings", () => {
    const run = (kind: string): RetryView => {
      let state = fold(fresh(), "llm/retry", scheduled(), 1);
      state = fold(state, "llm/retry-started", { retryId: "r1", turn: 1, step: 1, retry: 1 }, 2);
      state = fold(state, "turn/end", { turn: 1, reason: { kind } }, 3);
      return state.view;
    };
    expect(run("error").entries[0]?.state).toBe("failed");
    expect(run("error").active).toBeNull();
    expect(run("aborted").entries[0]?.state).toBe("cancelled");
    expect(run("completed").entries[0]?.state).toBe("succeeded");
  });

  it("settles only the pending entry, never a settled one", () => {
    let state = fold(fresh(), "llm/retry", scheduled(), 1);
    state = fold(state, "llm/retry-started", { retryId: "r1", turn: 1, step: 1, retry: 1 }, 2);
    state = fold(state, "turn/end", { turn: 1, reason: { kind: "error" } }, 3);
    state = fold(state, "turn/end", { turn: 1, reason: { kind: "error" } }, 4);
    expect(state.view.entries[0]?.state).toBe("failed");
  });

  it("handles empty history and ignores malformed events", () => {
    let state = fresh();
    expect(state.view).toMatchObject({ active: null, entries: [], lastFailure: null });
    expect(state.view.totals).toEqual({ retries: 0, turns: 0, byDay: {} });
    state = fold(state, "llm/retry", { retryId: "x" }, 1);
    expect(state.view.entries).toHaveLength(0);
    expect(state).toBe(state);
  });

  it("builds totals, byDay, and lastFailure across turns", () => {
    const day1 = new Date(2026, 0, 1, 10, 0, 0).getTime();
    const day2 = new Date(2026, 0, 2, 10, 0, 0).getTime();
    let state = fold(
      fresh(),
      "llm/retry",
      scheduled({ retry: 1, maxRetries: 5, failure: { code: "RATE_LIMIT", message: "slow" } }),
      day1,
    );
    state = fold(state, "llm/retry-started", { retryId: "r1", turn: 1, step: 1, retry: 1 }, day1);
    state = fold(
      state,
      "assistant/message",
      { turn: 1, step: 1, message: { source: { provider: "chat", model: "m" } } },
      day1,
    );
    state = fold(
      state,
      "llm/retry",
      scheduled({ retryId: "r2", turn: 3, step: 2, retry: 1, maxRetries: 5 }),
      day2,
    );
    state = fold(state, "llm/retry-started", { retryId: "r2", turn: 3, step: 2, retry: 1 }, day2);
    state = fold(state, "turn/end", { turn: 3, reason: { kind: "error" } }, day2);
    const view: RetryView = retryProjection.wire.view(state);
    expect(view.totals.retries).toBe(2);
    expect(view.totals.turns).toBe(2);
    const total = Object.values(view.totals.byDay).reduce((a, b) => a + b, 0);
    expect(total).toBe(2);
    expect(view.lastFailure).toMatchObject({ code: "PI_AI_ERROR", message: failure.message });
    expect(view.entries.map((e: RetryEntry) => e.state)).toEqual(["succeeded", "failed"]);
  });

  it("returns the same state reference for unrelated events", () => {
    const state = fold(fresh(), "llm/retry", scheduled(), 1);
    const next = fold(state, "tool/call", { id: "t" }, 2);
    expect(next).toBe(state);
  });
});
