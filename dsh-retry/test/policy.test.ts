import { describe, expect, it } from "vitest";

import { Config } from "../index.ts";
import {
  DEFAULT_POLICY,
  baseDelayMs,
  fitsElapsedBudget,
  isRetryable,
  policyKeyOf,
  resolvePolicy,
  retryDelayMs,
} from "../src/shared/policy.ts";

describe("policy defaults and validation", () => {
  it("uses the documented defaults and includes PI_AI_ERROR", () => {
    const policy = resolvePolicy({});
    expect(policy).toEqual({
      enabled: true,
      maxRetries: 5,
      maxElapsedMs: 120_000,
      initialDelayMs: 500,
      multiplier: 2,
      maxDelayMs: 10_000,
      jitterRatio: 0.1,
      retryableCodes: [
        "PI_AI_ERROR",
        "RATE_LIMIT",
        "SERVER",
        "TIMEOUT",
        "TRANSPORT",
        "STREAM_CLOSED",
      ],
    });
    expect(isRetryable(policy, "PI_AI_ERROR")).toBe(true);
    expect(isRetryable(policy, "AUTH")).toBe(false);
  });

  it("rejects invalid bounds with the offending field named", () => {
    expect(() => resolvePolicy({ initialDelayMs: 5000, maxDelayMs: 1000 })).toThrow(
      /initialDelayMs/,
    );
    expect(() => resolvePolicy({ initialDelayMs: 0 })).toThrow(/initialDelayMs/);
    expect(() => resolvePolicy({ multiplier: 0.5 })).toThrow(/multiplier/);
    expect(() => resolvePolicy({ jitterRatio: 1.5 })).toThrow(/jitterRatio/);
    expect(() => resolvePolicy({ maxRetries: -1 })).toThrow(/maxRetries/);
    expect(() => resolvePolicy({ maxRetries: 1.5 })).toThrow(/maxRetries/);
    expect(() => resolvePolicy({ maxElapsedMs: 0 })).toThrow(/maxElapsedMs/);
    expect(() => resolvePolicy({ retryableCodes: [] })).toThrow(/retryableCodes/);
    expect(() => resolvePolicy({ retryableCodes: ["A", "A"] })).toThrow(/duplicate/);
    expect(() => resolvePolicy({ retryableCodes: [""] })).toThrow(/retryableCodes/);
  });

  it("disables retry when maxRetries is 0 or enabled is false", () => {
    const zero = resolvePolicy({ maxRetries: 0 });
    expect(isRetryable(zero, "PI_AI_ERROR")).toBe(false);
    const off = resolvePolicy({ enabled: false });
    expect(isRetryable(off, "PI_AI_ERROR")).toBe(false);
    expect(off.maxRetries).toBe(DEFAULT_POLICY.maxRetries);
  });

  it("Config schema parses defaults into live references and validates field bounds", () => {
    const parsed = Config({});
    // Volatile fields arrive as references the running plugin reads with get().
    expect(parsed.enabled.get()).toBe(true);
    expect(parsed.maxRetries.get()).toBe(5);
    expect(parsed.maxElapsedMs.get()).toBe(120_000);
    expect(parsed.initialDelayMs.get()).toBe(500);
    expect(parsed.retryableCodes.get()).toContain("PI_AI_ERROR");
    expect(() => Config({ jitterRatio: 2 })).toThrow(/jitterRatio/);
    expect(() => Config({ multiplier: 0 })).toThrow(/multiplier/);
  });
});

describe("backoff math", () => {
  it("grows exponentially and caps at maxDelayMs", () => {
    const policy = resolvePolicy({
      initialDelayMs: 500,
      multiplier: 2,
      maxDelayMs: 3000,
      jitterRatio: 0,
    });
    expect(baseDelayMs(policy, 1)).toBe(500);
    expect(baseDelayMs(policy, 2)).toBe(1000);
    expect(baseDelayMs(policy, 3)).toBe(2000);
    expect(baseDelayMs(policy, 4)).toBe(3000);
    expect(retryDelayMs(policy, 1, () => 0.5)).toBe(500);
  });

  it("keeps jitter within the configured band and never exceeds the cap", () => {
    const policy = resolvePolicy({ initialDelayMs: 1000, maxDelayMs: 5000, jitterRatio: 0.2 });
    expect(retryDelayMs(policy, 1, () => 1)).toBeCloseTo(1200, 6);
    expect(retryDelayMs(policy, 1, () => 0)).toBeCloseTo(800, 6);
    // The capped base is 5000; jitter scales it, and the result never exceeds the cap.
    expect(retryDelayMs(policy, 10, () => 1)).toBe(5000);
    expect(retryDelayMs(policy, 10, () => 0)).toBe(4000);
    expect(retryDelayMs(policy, 10, () => 0)).toBeLessThanOrEqual(5000);
  });

  it("checks the elapsed budget including the planned delay", () => {
    const policy = resolvePolicy({ maxElapsedMs: 10_000 });
    expect(fitsElapsedBudget(policy, undefined, 1000, 8000)).toBe(true);
    expect(fitsElapsedBudget(policy, undefined, 1000, 20_000)).toBe(false);
    expect(fitsElapsedBudget(policy, 0, 2000, 8000)).toBe(true);
    expect(fitsElapsedBudget(policy, 0, 2000, 8001)).toBe(false);
  });

  it("changes the policy key when any behaviour field changes", () => {
    const base = resolvePolicy({});
    expect(policyKeyOf(base)).toBe(policyKeyOf(resolvePolicy({})));
    expect(policyKeyOf(base)).not.toBe(policyKeyOf(resolvePolicy({ maxRetries: 6 })));
    expect(policyKeyOf(base)).not.toBe(policyKeyOf(resolvePolicy({ maxElapsedMs: 60_000 })));
    expect(policyKeyOf(base)).not.toBe(policyKeyOf(resolvePolicy({ retryableCodes: ["SERVER"] })));
    // Code order is a set: the same codes in another order keep the chain.
    expect(policyKeyOf(resolvePolicy({ retryableCodes: ["A", "B"] }))).toBe(
      policyKeyOf(resolvePolicy({ retryableCodes: ["B", "A"] })),
    );
  });
});
