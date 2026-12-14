import { describe, expect, it } from "vitest";

import { persistentDeadline, persistentRequest } from "../persistent.ts";

describe("Persistent generation", () => {
  it("renews a long-running task at twelve hours without sliding on every request", () => {
    const hour = 3_600_000;
    const start = Date.UTC(2026, 11, 14, 18);
    const first = persistentDeadline(undefined, start);
    expect(first).toBe(start + 24 * hour);
    expect(persistentDeadline(first, start + 12 * hour - 1)).toBe(first);
    const renewed = persistentDeadline(first, start + 12 * hour);
    expect(renewed).toBe(start + 36 * hour);
    expect(persistentDeadline(renewed, start + 13 * hour)).toBe(renewed);
  });

  it("keeps the developer prompt, conversation prefix and tool pair intact without editing history", () => {
    const model = "gpt-6.3-astra";
    const prefix = [{ role: "developer" }, { role: "user" }, { role: "assistant" }];
    const tail = [{ role: "user" }, { type: "function_call" }, { type: "function_call_output" }];
    const request = {
      model,
      input: [...prefix, ...tail],
      reasoning: { effort: "max", summary: "auto" },
    };
    const original = structuredClone(request);
    const result = persistentRequest(request, model, Date.now());
    expect(result?.input.slice(0, prefix.length)).toEqual(prefix);
    expect(result?.input.slice(-tail.length)).toEqual(tail);
    expect(result?.reasoning).toEqual({ effort: "disabled", summary: "auto" });
    expect(request).toEqual(original);
    expect(persistentRequest(request, "another-model", Date.now())).toBeUndefined();
  });
});
