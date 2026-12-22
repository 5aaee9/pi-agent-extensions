import { describe, expect, it } from "vitest";

import {
  measured,
  reasoning,
  reasoningEnd,
  reasoningStart,
  steady,
  text,
  usage,
  words,
} from "./host-plane.ts";

describe("time to first token", () => {
  it("ends when a visible reasoning block starts", async () => {
    const request = await measured({
      chunks: [reasoningStart(1100), reasoning(1300, words(20)), text(3000, words(5))],
    });
    expect(request).toMatchObject({ ttftMs: 1100, ttftTextMs: 3000, thinking: "streamed" });
  });

  it("skips a reasoning block that streamed nothing", async () => {
    const request = await measured({
      chunks: [reasoningStart(500), reasoningEnd(8000), text(8200, words(5))],
    });
    expect(request).toMatchObject({ ttftMs: 8200, thinkingMs: 7500, thinking: "hidden" });
  });
});

describe("settled speed", () => {
  it("leaves the buffered opening and stalls out", async () => {
    const request = await measured({
      chunks: [text(0, words(200)), ...steady(100, 3000, 100, 10), ...steady(5000, 8000, 100, 10)],
      usage: usage(810),
    });
    expect(request.tps).toBeCloseTo(100, 0);
    expect(request).toMatchObject({ stalls: 1, stallMs: 2000, outputMs: 6000 });
  });

  it("divides all output by thinking plus output time when the model thought", async () => {
    const request = await measured({
      chunks: [reasoningStart(0), reasoningEnd(20_000), ...steady(20_100, 23_100, 100, 10)],
      usage: usage(1200),
    });
    expect(request.tps).toBeCloseTo(1200 / 23, 5);
  });

  it("takes reasoning out of a reply that never showed any", async () => {
    const request = await measured({ chunks: steady(0, 3000, 100, 10), usage: usage(1210, 900) });
    expect(request.tps).toBeCloseTo(100, 5);
    expect(request).toMatchObject({ visibleTokens: 310, thinkingTokens: 900 });
  });

  it("falls back to the estimate without usage", async () => {
    const request = await measured({ chunks: steady(0, 5300, 100, 10) });
    expect(request).toMatchObject({ estimated: true, outputTokens: 540 });
    expect(request.tps).toBeCloseTo(100, 5);
  });

  it("does not rate a reply under a second", async () => {
    const request = await measured({ chunks: steady(0, 400, 50, 5), usage: usage(45) });
    expect(request).toMatchObject({ tps: null, throughputTps: null, burst: null });
  });
});

describe("burst delivery", () => {
  it("reports throughput for a reply in one piece", async () => {
    const request = await measured({
      chunks: [text(4000, words(300)), text(4000, words(300)), text(4001, words(300))],
      usage: usage(900),
    });
    expect(request).toMatchObject({ burst: "few-batches", tps: null, outputTps: null });
    expect(request.throughputTps).toBeCloseTo(225, 0);
  });

  it("finds a flush in the middle of a slow stream", async () => {
    const request = await measured({
      chunks: [...steady(0, 2000, 100, 2), text(2100, words(400)), ...steady(2200, 3000, 100, 2)],
      usage: usage(460),
    });
    expect(request.burst).toBe("cluster");
  });

  it("accepts a fast genuine stream", async () => {
    const request = await measured({ chunks: steady(0, 1500, 3, 1), usage: usage(501) });
    expect(request.burst).toBeNull();
    expect(request.tps).toBeCloseTo(333, 0);
  });

  it("does not take a short reply for a burst", async () => {
    const chunks = [text(100, words(4)), text(130, words(4)), text(160, words(4))];
    expect(await measured({ chunks, usage: usage(12) })).toMatchObject({ burst: null, tps: null });
  });
});

describe("token estimates", () => {
  it("do not depend on how the text is split", async () => {
    const content =
      "The quick brown fox, 42 jumps (really); done.\n\n  indented\n中文文本估算不应受分片影响，标点也一样。混合 mixed text结束".repeat(
        8,
      );
    const split = (size: number) =>
      Array.from({ length: Math.ceil(content.length / size) }, (_, index) =>
        text(index, content.slice(index * size, (index + 1) * size)),
      );
    const single = await measured({ chunks: split(1) });
    const large = await measured({ chunks: split(200) });
    expect(single.outputTokens).toBeGreaterThan(200);
    expect(large.outputTokens).toBe(single.outputTokens);
  });

  it("split output from streamed reasoning when the provider does not", async () => {
    const request = await measured({
      chunks: [
        reasoningStart(0),
        ...Array.from({ length: 50 }, (_, index) => reasoning(index * 40, words(10))),
        ...steady(2000, 4000, 100, 10),
      ],
      usage: usage(900),
    });
    expect(request).toMatchObject({ thinkingTokens: 500, visibleTokens: 400 });
  });
});
