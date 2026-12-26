import { describe, expect, it } from "vitest";

import { mountHost, RESPONSES, TemporaryRoot } from "./host-plane.ts";
import { finish, reasoned, reply, sleep, stream, words, type Script } from "./replies.ts";

describe.concurrent("model averages", () => {
  it("keep each model's requests apart", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("models");
    await chat.ask(reply(100, 20, 10));
    chat.agent.model.select({ provider: "chat", model: "model-b" });
    await chat.ask(reply(100, 20, 4));
    expect(chat.view().model).toMatchObject({ model: "model-b", tps: { count: 1 } });
    chat.agent.model.select({ provider: "chat", model: "model-a" });
    await chat.ask(reply(100, 20, 10));

    const { model, totals } = chat.view();
    expect(model).toMatchObject({ model: "model-a", tps: { count: 2 }, ttftMs: { count: 2 } });
    expect(model?.tps?.value).toBeGreaterThan(85);
    expect(model?.tps?.value).toBeLessThan(115);
    expect(totals).toMatchObject({
      turns: 3,
      requests: 3,
      visibleTokens: 480,
      inputTokens: 3000,
      cacheReadTokens: 2400,
    });
  });

  it("ignore interrupted requests", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("interrupted");
    await chat.ask(reply(0, 5, 10));
    const before = chat.view().model;
    await chat.ask(async (exchange) => {
      await sleep(500);
      await stream(exchange, "content", 5, 10, 50);
      chat.agent.cancel({ kind: "user" });
      await exchange.closed;
    });
    const { model, completed, totals } = chat.view();
    expect(model).toEqual(before);
    expect(completed).toBe(false);
    expect(totals).toMatchObject({ turns: 2, requests: 2 });
  });

  it("records a fallback throughput average until a sustained rate exists", async () => {
    using root = new TemporaryRoot();
    {
      await using host = await mountHost(root);
      const chat = await host.open("fallback");
      await chat.ask(async (exchange) => {
        await sleep(1000);
        exchange.chunk({ content: words(100) });
        await sleep(200);
        exchange.chunk({ content: words(100) });
        await sleep(200);
        exchange.chunk({ content: words(100) });
        finish(exchange, 300);
      });
      expect(chat.view().model).toMatchObject({
        tps: null,
        throughput: { count: 1 },
        ttftMs: { count: 1 },
      });
      await chat.ask(reply(100, 20, 10));
      expect(chat.view().model).toMatchObject({
        tps: { count: 1 },
        throughput: { count: 1 },
      });
    }
    const request = root.storedTurns("fallback")[0]?.requests[0];
    expect(request).toMatchObject({
      burst: false,
      burstReason: null,
      rateBasis: "sustained",
      tps: null,
      activeTps: null,
    });
    expect(request?.throughputTps).toBeGreaterThan(150);
  });

  it("limit an outlier after ten samples", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("outlier");
    for (let turn = 0; turn < 10; turn += 1) await chat.ask(reply(50, 1, 5, 0));
    const before = chat.view().model?.ttftMs;
    await chat.ask(reply(3000, 1, 5, 0));
    const after = chat.view().model?.ttftMs;
    expect(before?.count).toBe(10);
    // Limited to three times the average, then moved in by a tenth.
    expect(after?.value).toBeCloseTo((before?.value ?? 0) * 1.2, 5);
  });

  it("measure a retried request from its last attempt", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("retry");
    await chat.ask(
      async (exchange) => {
        await sleep(1000);
        exchange.fail(500, "try again");
      },
      reply(100, 3, 5, 50),
    );
    const { model, totals } = chat.view();
    expect(totals?.requests).toBe(1);
    expect(model?.ttftMs?.count).toBe(1);
    expect(model?.ttftMs?.value).toBeLessThan(900);
  });
});

describe.concurrent("calibration", () => {
  it("scales later estimates by what the provider reported", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("ratio");
    await chat.ask(async (exchange) => {
      await stream(exchange, "content", 30, 10, 50);
      finish(exchange, 450);
    });
    expect(chat.view().model?.ratios).toEqual({ output: 1.5, thinking: null });
  });

  it("learns nothing from tokens that were never streamed", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("unseen", RESPONSES);
    const thought = { startsAt: 0, lasts: 1000, chunks: 20 };
    await chat.ask(reasoned({ ...thought, outputTokens: 300 }));
    await chat.ask(reasoned({ ...thought, outputTokens: 1500 }));
    const { model } = chat.view();
    expect(model?.tps?.count).toBe(2);
    expect(model?.ratios).toEqual({ output: null, thinking: null });
  });

  it("trains the output ratio from streamed thinking without a reasoning count", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("streamed-ratio");
    await chat.ask(async (exchange) => {
      await stream(exchange, "reasoning_content", 10, 10, 50);
      await stream(exchange, "content", 10, 10, 50);
      finish(exchange, 240);
    });
    expect(chat.view().model?.ratios).toEqual({ output: 1.2, thinking: null });
  });
});

describe.concurrent("published view", () => {
  it("is sent only when a figure changes", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root);
    const chat = await host.open("published");
    const sent: string[] = [];
    host.ctx.sessionProjections.onChanged((_, key, value) => {
      if (key === "betterTps") sent.push(JSON.stringify(value));
    });
    await chat.ask(reply(0, 10, 10, 20));
    sent.length = 0;
    await chat.ask(reply(0, 10, 10, 20));
    // The turn's start, its request and its end.
    expect(sent).toHaveLength(3);
    expect(new Set(sent).size).toBe(3);
  });
});

/** Calls a tool that does not exist, so the agent loop reports that and asks again. */
const callTool: Script = async (exchange) => {
  await stream(exchange, "content", 5, 10, 20);
  exchange.chunk({
    tool_calls: [
      { index: 0, id: "call_1", type: "function", function: { name: "missing", arguments: "{}" } },
    ],
  });
  finish(exchange, 60, "tool_calls");
};

describe.concurrent("stored records", () => {
  it("and averages continue after a restart", async () => {
    using root = new TemporaryRoot();
    const before = await (async () => {
      await using host = await mountHost(root);
      const chat = await host.open("kept");
      await chat.ask(callTool, reply(0, 20, 10));
      return chat.view();
    })();
    {
      await using host = await mountHost(root);
      const chat = await host.resume("kept");
      expect(chat.view()).toEqual(before);
      await chat.ask(async (exchange) => {
        await stream(exchange, "content", 5, 10, 50);
        chat.agent.cancel({ kind: "user" });
        await exchange.closed;
      });
    }
    const turns = root.storedTurns("kept");
    expect(
      turns.map(({ completed, requests }) => [completed, requests.map(({ outcome }) => outcome)]),
    ).toEqual([
      [true, ["completed", "completed"]],
      [false, ["aborted"]],
    ]);
    expect(turns[0]?.requests[0]).toMatchObject({
      thinking: "none",
      thinkingTps: null,
      burst: false,
      burstReason: null,
      rateBasis: "sustained",
    });
    expect(turns[0]?.requests[0]?.generationMs).toBeGreaterThan(0);
  });

  it("skip turns without a measured request", async () => {
    using root = new TemporaryRoot();
    {
      await using host = await mountHost(root);
      const chat = await host.open("failed");
      await chat.ask(async (exchange) => exchange.fail(400, "rejected"));
      expect(chat.view().totals).toBeNull();
      await chat.ask(reply(0, 3, 5, 20));
    }
    expect(root.storedTurns("failed").map(({ completed }) => completed)).toEqual([true]);
  });

  it("of a fork hold only its own turns", async () => {
    using root = new TemporaryRoot();
    {
      await using host = await mountHost(root);
      const parent = await host.open("parent");
      await parent.ask(reply(0, 3, 5, 20));
      const child = await parent.fork("child");
      child.agent.model.select({ provider: "chat", model: "model-a" });
      await child.ask(reply(0, 3, 5, 20));
      expect(child.view().totals?.turns).toBe(2);
    }
    expect(root.storedTurns("child")).toHaveLength(1);
  });
});
