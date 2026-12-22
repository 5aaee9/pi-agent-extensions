import { describe, expect, it } from "vitest";

import {
  endTurn,
  MODEL,
  mountHost,
  reasoning,
  reasoningEnd,
  reasoningStart,
  request,
  steady,
  storedTurns,
  temporaryRoot,
  text,
  turn,
  usage,
  words,
  type Reply,
} from "./host-plane.ts";

/** A reply streaming for 3 s after `ttft` at 10 estimated tokens per 100 ms. */
const reply = (ttft: number, extra: Partial<Reply> = {}): Reply => ({
  chunks: steady(ttft, ttft + 3000, 100, 10),
  usage: usage(310),
  ...extra,
});

describe("model averages", () => {
  it("keep each model's requests apart", async () => {
    const host = await mountHost();
    const session = await host.open("models");
    turn(session, 1, [
      reply(500),
      reply(700, { model: "model-b", usage: usage(155) }),
      reply(1500),
    ]);
    const { model, totals } = host.view(session);
    expect(model).toMatchObject({ model: MODEL, tps: { count: 2 }, ttftMs: { value: 1000 } });
    expect(model?.tps?.value).toBeCloseTo(100, 5);
    expect(totals).toMatchObject({ turns: 1, requests: 3, visibleTokens: 775, inputTokens: 300 });
  });

  it("ignore interrupted requests", async () => {
    const host = await mountHost();
    const session = await host.open("interrupted");
    turn(session, 1, [reply(500)]);
    turn(session, 2, [reply(9000, { interrupted: true })], "aborted");
    const { model, completed, totals } = host.view(session);
    expect(model?.ttftMs).toEqual({ count: 1, value: 500 });
    expect(completed).toBe(false);
    expect(totals?.turns).toBe(2);
  });

  it("limit an outlier after ten samples", async () => {
    const host = await mountHost();
    const session = await host.open("outlier");
    turn(
      session,
      1,
      Array.from({ length: 20 }, () => reply(1000)),
    );
    turn(session, 2, [reply(30_000)]);
    expect(host.view(session).model?.ttftMs?.value).toBeCloseTo(1200, 5);
  });

  it("measure a retried request from its last attempt", async () => {
    const host = await mountHost();
    const session = await host.open("retry");
    session.append("turn/start", { turn: 1 });
    request(session, 1, 1, reply(800), [[text(100, words(50))]]);
    endTurn(session, 1);
    expect(host.view(session).model?.ttftMs).toEqual({ count: 1, value: 800 });
  });

  it("survive a record that cannot be read", async () => {
    const host = await mountHost();
    const session = await host.open("malformed");
    turn(session, 1, [reply(500, { usage: "none" as never }), reply(500)]);
    expect(host.view(session).model?.tps?.count).toBe(2);
  });
});

describe("calibration", () => {
  it("scales later estimates by what the provider reported", async () => {
    const host = await mountHost();
    const session = await host.open("ratio");
    turn(session, 1, [reply(500, { usage: usage(465) })]);
    expect(host.view(session).model?.ratios).toEqual({ output: 1.5, thinking: null });
  });

  it("learns nothing from tokens that were never streamed", async () => {
    const host = await mountHost();
    const session = await host.open("unseen");
    const hidden = [reasoningStart(0), reasoningEnd(5000), ...steady(5000, 8000, 100, 10)];
    const summary = [
      reasoningStart(0),
      reasoning(100, words(60)),
      reasoningEnd(5000),
      ...steady(5000, 8000, 100, 10),
    ];
    turn(session, 1, [
      { chunks: hidden, usage: usage(400) },
      { chunks: summary, usage: usage(1500) },
    ]);
    expect(host.view(session).model?.ratios).toEqual({ output: null, thinking: null });
  });
});

describe("published view", () => {
  it("is sent only when a figure changes", async () => {
    const host = await mountHost();
    const session = await host.open("published");
    const sent: unknown[] = [];
    host.ctx.sessionProjections.onChanged((_, key, value) => {
      if (key === "betterTps") sent.push(value);
    });
    session.append("turn/start", { turn: 1 });
    sent.length = 0;
    request(session, 1, 1, reply(500));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ turn: { requests: 1, visibleTokens: 310 } });
  });
});

describe("stored records", () => {
  it("hold one entry per turn across a restart", async () => {
    const root = temporaryRoot();
    const first = await mountHost(root);
    turn(await first.open("kept"), 1, [reply(500), reply(600)]);
    await first.stop();
    const second = await mountHost(root);
    turn(await second.open("kept"), 2, [reply(700, { interrupted: true })], "aborted");
    await second.stop();

    const turns = storedTurns(root, "kept");
    expect(
      turns.map(({ turn: number, completed, requests }) => [number, completed, requests.length]),
    ).toEqual([
      [1, true, 2],
      [2, false, 1],
    ]);
    expect(turns[1]?.requests[0]).toMatchObject({ outcome: "aborted", ttftMs: 700, model: MODEL });
    expect(turns[0]?.requests[0]).toMatchObject({ thinking: "none", thinkingTps: null });
  });

  it("skip turns without a measured request", async () => {
    const root = temporaryRoot();
    const host = await mountHost(root);
    const session = await host.open("empty");
    turn(session, 1, []);
    turn(session, 2, [reply(500)]);
    turn(session, 3, []);
    await host.stop();
    expect(storedTurns(root, "empty").map((entry) => entry.turn)).toEqual([2]);
  });

  it("of a fork hold only its own turns", async () => {
    const root = temporaryRoot();
    const host = await mountHost(root);
    const parent = await host.open("parent");
    turn(parent, 1, [reply(500)]);
    const fork = await host.fork(parent, "child");
    turn(fork, 2, [reply(900)]);
    expect(host.view(fork).totals?.turns).toBe(2);
    await host.stop();
    expect(storedTurns(root, "child").map((entry) => entry.turn)).toEqual([2]);
  });
});
