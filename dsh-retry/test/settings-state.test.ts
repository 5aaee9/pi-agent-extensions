import { describe, expect, it } from "vitest";

import {
  changedFields,
  draftOf,
  inputOf,
  validateDraft,
  type PolicyState,
} from "../src/client/settings/state.ts";
import { formatClock, formatDay, formatDelay, secondsLeft } from "../src/client/format.ts";
import { DEFAULT_POLICY } from "../src/shared/policy.ts";

const DEFAULTS = {
  enabled: DEFAULT_POLICY.enabled,
  maxRetries: DEFAULT_POLICY.maxRetries,
  maxElapsedMs: DEFAULT_POLICY.maxElapsedMs,
  initialDelayMs: DEFAULT_POLICY.initialDelayMs,
  multiplier: DEFAULT_POLICY.multiplier,
  maxDelayMs: DEFAULT_POLICY.maxDelayMs,
  jitterRatio: DEFAULT_POLICY.jitterRatio,
  retryableCodes: [...DEFAULT_POLICY.retryableCodes],
};

function state(
  saved: Parameters<typeof draftOf>[0] = {},
  editable: Partial<PolicyState> = {},
): PolicyState {
  const merged = { ...DEFAULTS, ...saved };
  return {
    ns: "retry",
    writable: true,
    enabled: merged.enabled,
    draft: draftOf(merged, DEFAULTS),
    saved: merged,
    ...editable,
  };
}

describe("policy draft state", () => {
  it("maps loaded values into editable text and parses them back", () => {
    const draft = draftOf(
      { maxRetries: 3, initialDelayMs: 250, retryableCodes: ["A", "B"] },
      DEFAULTS,
    );
    expect(draft.maxRetries).toBe("3");
    expect(draft.initialDelayMs).toBe("250");
    expect(draft.retryableCodes).toEqual(["A", "B"]);
    // Omitted fields fall back to defaults.
    expect(draft.multiplier).toBe("2");
    expect(inputOf(draft, true)).toMatchObject({
      enabled: true,
      maxRetries: 3,
      initialDelayMs: 250,
    });
  });

  it("reports nothing changed for an untouched draft and only edited fields when changed", () => {
    expect(changedFields(state())).toEqual({});
    const edited = state();
    const next: PolicyState = { ...edited, draft: { ...edited.draft, maxRetries: "9" } };
    expect(changedFields(next)).toEqual({ maxRetries: 9 });
    const toggled: PolicyState = { ...edited, enabled: false };
    expect(changedFields(toggled)).toEqual({ enabled: false });
  });

  it("reports a non-numeric draft as changed so Save can surface validation", () => {
    const base = state();
    const next: PolicyState = { ...base, draft: { ...base.draft, maxDelayMs: "abc" } };
    expect(Object.keys(changedFields(next)).length).toBeGreaterThan(0);
    const result = validateDraft(next.draft, next.enabled);
    expect(result.fields.maxDelayMs).toBeDefined();
  });

  it("validates cross-field bounds before any write", () => {
    const base = state();
    const bad: PolicyState = { ...base, draft: { ...base.draft, initialDelayMs: "999999" } };
    const result = validateDraft(bad.draft, bad.enabled);
    expect(result.fields.initialDelayMs).toBeDefined();
    expect(result.fields.initialDelayMs).toContain("initialDelayMs");
    // A blank numeric field is reported, never silently treated as zero.
    const blank: PolicyState = { ...base, draft: { ...base.draft, maxRetries: "" } };
    expect(validateDraft(blank.draft, blank.enabled).fields.maxRetries).toBeDefined();
    // A valid edited draft passes.
    const good: PolicyState = { ...base, draft: { ...base.draft, maxRetries: "8" } };
    expect(validateDraft(good.draft, good.enabled).fields).toEqual({});
  });

  it("rejects an empty code list through the shared validator", () => {
    const base = state();
    const empty: PolicyState = { ...base, draft: { ...base.draft, retryableCodes: [] } };
    expect(validateDraft(empty.draft, empty.enabled).fields.retryableCodes).toBeDefined();
  });
});

describe("display formatting", () => {
  it("formats delays compactly across units", () => {
    expect(formatDelay(500)).toBe("500 ms");
    expect(formatDelay(1000)).toBe("1.0 s");
    expect(formatDelay(1500)).toBe("1.5 s");
    expect(formatDelay(125_000)).toBe("2 m 5 s");
    expect(formatDelay(Number.NaN)).toBe("–");
  });

  it("formats a clock time and a day key", () => {
    const time = new Date(2026, 0, 2, 10, 42, 7).getTime();
    const text = formatClock(time, "en-US");
    expect(text).toMatch(/10:42:07|\b10:42\b/);
    expect(formatDay("2026-01-02", "en-US")).toBe("Jan 2");
    expect(formatDay("garbage", "en-US")).toBe("garbage");
  });

  it("counts whole seconds remaining down to one", () => {
    expect(secondsLeft(10_000, 0)).toBe(10);
    expect(secondsLeft(10_000, 9_500)).toBe(1);
    expect(secondsLeft(10_000, 20_000)).toBe(1);
  });
});
