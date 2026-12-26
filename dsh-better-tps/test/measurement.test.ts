import { describe, expect, it } from "vitest";

import { measured, RESPONSES } from "./host-plane.ts";
import type { Exchange } from "./model-server.ts";
import { finish, reasoned, reply, sleep, stream, words } from "./replies.ts";

/** Streams paced at 100 tokens per second must measure close to it on a busy machine too. */
function expectPaced(tps: number | null): void {
  expect(tps).toBeGreaterThan(85);
  expect(tps).toBeLessThan(115);
}

describe.concurrent("time to first token", () => {
  it("ends when a visible reasoning block starts", async () => {
    const summary = { after: 700, text: words(20) };
    const request = await measured(
      reasoned({ startsAt: 300, summary, lasts: 1500, chunks: 5, outputTokens: 100 }),
      RESPONSES,
    );
    expect(request.thinking).toBe("streamed");
    // 1.5 s from the block's start to the text, but only 0.8 s from its first fragment.
    expect((request.ttftTextMs ?? 0) - (request.ttftMs ?? 0)).toBeGreaterThan(1300);
  });

  it("skips a reasoning block that streamed nothing", async () => {
    const request = await measured(
      reasoned({ startsAt: 100, lasts: 1500, chunks: 5, outputTokens: 100 }),
      RESPONSES,
    );
    expect(request.thinking).toBe("hidden");
    expect(request.ttftMs).toBeGreaterThanOrEqual(1550);
    expect(request.thinkingMs).toBeGreaterThan(1400);
  });
});

describe.concurrent("settled speed", () => {
  it("excludes the opening batch while stalls stay in sustained speed", async () => {
    const request = await measured(async (exchange) => {
      exchange.chunk({ content: words(200) });
      await sleep(100);
      await stream(exchange, "content", 25, 10, 100);
      await sleep(1500);
      await stream(exchange, "content", 25, 10, 100);
      finish(exchange, 700);
    });
    // 500 timed tokens over about 6.4 s including the 1.5 s stall.
    expect(request.tps).toBeGreaterThan(65);
    expect(request.tps).toBeLessThan(90);
    // The adaptive recovery filter leaves out the opening and the stall.
    expect(request.activeTps).toBeGreaterThan(80);
    expect(request.activeTps).toBeLessThan(120);
    expect(request.stalls).toBe(1);
    expect(request.stallMs).toBeGreaterThan(1400);
    expect(request.stallRatio).toBeGreaterThan(0.15);
  });

  it("uses visible delivery when hidden reasoning has no reported count", async () => {
    const request = await measured(
      reasoned({ startsAt: 100, lasts: 2000, chunks: 20, outputTokens: 1200 }),
      RESPONSES,
    );
    // The hidden block has no exposed count, so only the 200 visible tokens can be timed.
    expect(request.tps).toBeGreaterThan(80);
    expect(request.tps).toBeLessThan(120);
    expect(request.thinking).toBe("hidden");
    expect(request.visibleTokens).toBe(1200);
  });

  it("uses inclusive time when leading streamed thinking meets evidence", async () => {
    const request = await measured(
      reasoned({
        startsAt: 0,
        summary: { after: 1200, text: words(100) },
        lasts: 1250,
        chunks: 10,
        outputTokens: 610,
      }),
      RESPONSES,
    );
    expect(request.thinking).toBe("streamed");
    // 610 reported tokens over roughly two seconds of thinking and output.
    expect(request.tps).toBeGreaterThan(200);
    expect(request.tps).toBeLessThan(450);
    expect(request.generationMs).toBeGreaterThan(1500);
  });

  it("falls back to the estimate without usage", async () => {
    const request = await measured(async (exchange) => {
      await stream(exchange, "content", 25, 10, 100);
      finish(exchange);
    });
    expect(request).toMatchObject({ estimated: true, outputTokens: 250 });
    expectPaced(request.tps);
  });

  it("rates a short reply once it has enough timing evidence", async () => {
    const request = await measured(reply(0, 8, 5, 50));
    expect(request).toMatchObject({ burst: false, burstReason: null });
    expect(request.tps).toBeGreaterThan(80);
    expect(request.tps).toBeLessThan(120);
    expect(request.generationMs).toBeGreaterThan(200);
    expect(request.generationMs).toBeLessThan(700);
  });

  it("rates a fast stream well under one second", async () => {
    const request = await measured(reply(0, 10, 10, 10));
    expect(request).toMatchObject({ burst: false, burstReason: null });
    expect(request.tps).toBeGreaterThan(300);
    expect(request.generationMs).toBeLessThan(900);
  });

  it("records throughput fallback for an unrated non-burst reply", async () => {
    const request = await measured(async (exchange) => {
      await sleep(1000);
      exchange.chunk({ content: words(100) });
      await sleep(200);
      exchange.chunk({ content: words(100) });
      await sleep(200);
      exchange.chunk({ content: words(100) });
      finish(exchange, 300);
    });
    expect(request).toMatchObject({
      burst: false,
      burstReason: null,
      tps: null,
      activeTps: null,
      rateBasis: "sustained",
    });
    expect(request.throughputTps).toBeGreaterThan(150);
    expect(request.throughputTps).toBeLessThan(260);
    expect(request.endToEndTps).toBeCloseTo(request.throughputTps ?? 0, 0);
  });
});

describe.concurrent("burst delivery", () => {
  it("reports throughput for a reply in one piece", async () => {
    const request = await measured(reply(1000, 3, 300, 0));
    expect(request).toMatchObject({
      burst: true,
      burstReason: "few-batches",
      tps: null,
      outputTps: null,
    });
    // 900 tokens in a little over a second.
    expect(request.throughputTps).toBeGreaterThan(450);
    expect(request.throughputTps).toBeLessThanOrEqual(900);
  });

  it("does not mark a mid-stream flush as a burst", async () => {
    const request = await measured(async (exchange) => {
      await stream(exchange, "content", 20, 2, 100);
      exchange.chunk({ content: words(400) });
      await sleep(100);
      await stream(exchange, "content", 10, 2, 100);
      finish(exchange, 460);
    });
    expect(request).toMatchObject({ burst: false, burstReason: null });
    // 458 timed tokens over about 3 s including the flush.
    expect(request.tps).toBeGreaterThan(110);
    expect(request.tps).toBeLessThan(190);
  });

  it("marks an implausibly fast burst as a rate", async () => {
    const request = await measured(async (exchange) => {
      for (let index = 0; index < 6; index += 1) {
        exchange.chunk({ content: words(300) });
        if (index < 5) await sleep(5);
      }
      finish(exchange, 1800);
    });
    expect(request).toMatchObject({ burst: true, burstReason: "rate", tps: null });
    expect(request.throughputTps).not.toBeNull();
  });

  it("accepts a fast genuine stream", async () => {
    const request = await measured(reply(0, 200, 5, 10));
    expect(request.burst).toBe(false);
    expect(request.tps).toBeGreaterThan(400);
  });

  it("does not take a short reply for a burst", async () => {
    expect(await measured(reply(0, 3, 4, 30))).toMatchObject({
      burst: false,
      burstReason: null,
      tps: null,
      throughputTps: null,
    });
  });
});

describe.concurrent("token estimates", () => {
  it("do not depend on how the text is split", async () => {
    const content =
      "The quick brown fox, 42 jumps (really); done.\n\n  indented\n中文文本估算不应受分片影响，标点也一样。混合 mixed text结束".repeat(
        8,
      );
    const split = (size: number) => async (exchange: Exchange) => {
      for (let index = 0; index < content.length; index += size) {
        exchange.chunk({ content: content.slice(index, index + size) });
      }
      finish(exchange);
      await exchange.closed;
    };
    const [single, large] = await Promise.all([measured(split(1)), measured(split(200))]);
    expect(single.outputTokens).toBeGreaterThan(200);
    expect(large.outputTokens).toBe(single.outputTokens);
  });

  it("split output from streamed reasoning when the provider does not", async () => {
    const request = await measured(async (exchange) => {
      await stream(exchange, "reasoning_content", 50, 10, 20);
      await stream(exchange, "content", 20, 10, 50);
      finish(exchange, 900);
    });
    expect(request).toMatchObject({ thinkingTokens: 500, visibleTokens: 400 });
  });
});
