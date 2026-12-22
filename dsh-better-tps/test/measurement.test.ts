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
  it("leaves the buffered opening and stalls out", async () => {
    const request = await measured(async (exchange) => {
      exchange.chunk({ content: words(200) });
      await sleep(100);
      await stream(exchange, "content", 25, 10, 100);
      await sleep(1500);
      await stream(exchange, "content", 25, 10, 100);
      finish(exchange, 700);
    });
    expectPaced(request.tps);
    expect(request.stalls).toBe(1);
    expect(request.stallMs).toBeGreaterThan(1400);
  });

  it("divides all output by thinking plus output time when the model thought", async () => {
    const request = await measured(
      reasoned({ startsAt: 100, lasts: 2000, chunks: 20, outputTokens: 1200 }),
      RESPONSES,
    );
    // 1,200 tokens in about 3.9 s; the 200 visible ones alone would give 100.
    expect(request.tps).toBeGreaterThan(250);
    expect(request.tps).toBeLessThan(340);
  });

  it("falls back to the estimate without usage", async () => {
    const request = await measured(async (exchange) => {
      await stream(exchange, "content", 25, 10, 100);
      finish(exchange);
    });
    expect(request).toMatchObject({ estimated: true, outputTokens: 250 });
    expectPaced(request.tps);
  });

  it("does not rate a reply under a second", async () => {
    const request = await measured(reply(0, 8, 5, 50));
    expect(request).toMatchObject({ tps: null, throughputTps: null, burst: null });
  });
});

describe.concurrent("burst delivery", () => {
  it("reports throughput for a reply in one piece", async () => {
    const request = await measured(reply(1000, 3, 300, 0));
    expect(request).toMatchObject({ burst: "few-batches", tps: null, outputTps: null });
    // 900 tokens in a little over a second.
    expect(request.throughputTps).toBeGreaterThan(450);
    expect(request.throughputTps).toBeLessThanOrEqual(900);
  });

  it("finds a flush in the middle of a slow stream", async () => {
    const request = await measured(async (exchange) => {
      await stream(exchange, "content", 20, 2, 100);
      exchange.chunk({ content: words(400) });
      await sleep(100);
      await stream(exchange, "content", 10, 2, 100);
      finish(exchange, 460);
    });
    expect(request.burst).toBe("cluster");
  });

  it("accepts a fast genuine stream", async () => {
    const request = await measured(reply(0, 200, 5, 10));
    expect(request.burst).toBeNull();
    expect(request.tps).toBeGreaterThan(400);
  });

  it("does not take a short reply for a burst", async () => {
    expect(await measured(reply(0, 3, 4, 30))).toMatchObject({ burst: null, tps: null });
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
