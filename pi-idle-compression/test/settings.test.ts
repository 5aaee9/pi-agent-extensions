import { describe, expect, it } from "vitest";

import { MAX_IDLE_MINUTES, resolveIdleSettings } from "../index.ts";

describe("resolveIdleSettings", () => {
  it("resolves each field from model, then provider, then the top level", () => {
    const settings = {
      piIdleCompression: {
        enabled: false,
        idleMinutes: 50,
        providers: { p: { enabled: true, idleMinutes: 30 } },
        models: { "p/m": { idleMinutes: 10 }, "q/x": { enabled: true } },
      },
    };
    const resolved = (provider: string, model: string) =>
      resolveIdleSettings(settings, provider, model);
    expect(resolved("p", "m")).toMatchObject({ enabled: true, idleMinutes: 10 });
    expect(resolved("p", "other")).toMatchObject({ enabled: true, idleMinutes: 30 });
    expect(resolved("q", "x")).toMatchObject({ enabled: true, idleMinutes: 50 });
    expect(resolved("q", "y")).toMatchObject({ enabled: false, idleMinutes: 50 });
  });

  it("lets a layer choose the cache lifetime and its own context minimum", () => {
    const settings = {
      piIdleCompression: {
        idleMinutes: "cache",
        minContextTokens: 60_000,
        models: { "p/m": { idleMinutes: 10, minContextTokens: 0 } },
      },
    };
    expect(resolveIdleSettings(settings, "p", "m")).toMatchObject({
      idleMinutes: 10,
      minContextTokens: 0,
    });
    expect(resolveIdleSettings(settings, "p", "other")).toMatchObject({
      idleMinutes: "cache",
      minContextTokens: 60_000,
    });
  });

  it.each([-1, 1.5, "20k"])("rejects minContextTokens %s", (minContextTokens) => {
    expect(() =>
      resolveIdleSettings({ piIdleCompression: { minContextTokens } }, "p", "m"),
    ).toThrow("piIdleCompression.minContextTokens must be a whole number of tokens, 0 or more");
  });

  it("accepts fractional minutes up to the largest timer delay", () => {
    const at = (idleMinutes: number) =>
      resolveIdleSettings({ piIdleCompression: { idleMinutes } }, "p", "m").idleMinutes;
    expect(at(0.5)).toBe(0.5);
    expect(at(MAX_IDLE_MINUTES)).toBe(MAX_IDLE_MINUTES);
    expect(MAX_IDLE_MINUTES * 60_000).toBeLessThanOrEqual(2 ** 31 - 1);
  });

  it.each([0, Number.NaN, MAX_IDLE_MINUTES + 1, "50"])("rejects idleMinutes %s", (idleMinutes) => {
    expect(() => resolveIdleSettings({ piIdleCompression: { idleMinutes } }, "p", "m")).toThrow(
      /piIdleCompression\.idleMinutes must be "cache" or a number of minutes/,
    );
  });

  it("validates layers a more specific one overrides", () => {
    const settings = {
      piIdleCompression: {
        providers: { p: { enabled: "no" } },
        models: { "p/m": { enabled: true } },
      },
    };
    expect(() => resolveIdleSettings(settings, "p", "m")).toThrow(
      'piIdleCompression.providers["p"].enabled must be true or false',
    );
  });

  it.each([
    [{ piIdleCompression: [] }, "piIdleCompression must be an object"],
    [{ piIdleCompression: { providers: 1 } }, "piIdleCompression.providers must be an object"],
    [
      { piIdleCompression: { models: { "p/m": 5 } } },
      'piIdleCompression.models["p/m"] must be an object',
    ],
  ])("rejects malformed structure %j", (settings, error) => {
    expect(() => resolveIdleSettings(settings, "p", "m")).toThrow(error);
  });
});
