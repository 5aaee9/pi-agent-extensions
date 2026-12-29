import { describe, expect, it } from "vitest";
import { ReasoningEffortId } from "@deepseek-ai/dsh-llm";

import {
  addAssistant,
  addRequestHeader,
  addUser,
  createHostPlane,
  endTurn,
  flush,
  liveConfig,
  MODEL,
  PLAIN_MODEL,
  promptOf,
  PROVIDER,
  setLive,
  startTurn,
  until,
} from "./host-plane.ts";
import { replyText, type Exchange, type Responder } from "./model-server.ts";

/** A responder that holds each request open until the test releases it. */
function held(): { responder: Responder; exchanges: Exchange[] } {
  const exchanges: Exchange[] = [];
  return {
    exchanges,
    responder: (exchange) => {
      exchanges.push(exchange);
      exchange.chunk({ role: "assistant" });
    },
  };
}

/** Answer each request with the next text, then repeat the last one. */
function sequence(...texts: string[]): Responder {
  let next = 0;
  return (exchange) => {
    replyText(texts[Math.min(next, texts.length - 1)] ?? "")(exchange);
    next += 1;
  };
}

/** Complete one watched turn, so its first suggestion is on the way. */
async function watchedTurn(plane: Awaited<ReturnType<typeof createHostPlane>>): Promise<void> {
  addRequestHeader(plane.session);
  await plane.query(plane.session.id);
  startTurn(plane.session, 1);
  addUser(plane.session, "Fix login");
  addAssistant(plane.session, "Fixed");
  endTurn(plane.session, 1);
}

describe("another suggestion for the same reply", () => {
  it("generates a different one on request and stops at four model requests", async () => {
    const plane = await createHostPlane(liveConfig(), {
      responder: sequence("Add a test", "Run the tests", "Run the tests", "Commit it"),
    });
    await watchedTurn(plane);
    const { query, calls, session } = plane;
    await expect(query(session.id)).resolves.toMatchObject({ texts: ["Add a test"], more: true });
    // Reading the answer again costs nothing.
    await query(session.id);
    expect(calls).toHaveLength(1);

    await expect(query(session.id, undefined, true)).resolves.toMatchObject({
      texts: ["Add a test", "Run the tests"],
      more: true,
    });
    expect(promptOf(calls[1]!)).toContain('Already suggested (JSON array):\n["Add a test"]');

    // A repeated answer is not listed twice.
    await expect(query(session.id, undefined, true)).resolves.toMatchObject({
      texts: ["Add a test", "Run the tests"],
      more: true,
    });
    const last = { texts: ["Add a test", "Run the tests", "Commit it"], more: false };
    await expect(query(session.id, undefined, true)).resolves.toMatchObject(last);
    await expect(query(session.id, undefined, true)).resolves.toMatchObject(last);
    expect(calls).toHaveLength(4);

    // The next reply starts over.
    startTurn(session, 2);
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
  });

  it("does not generate on request before the first suggestion exists", async () => {
    const { session, query, calls } = await createHostPlane();
    addRequestHeader(session);
    startTurn(session, 1);
    addUser(session, "Fix login");
    addAssistant(session, "Fixed");
    endTurn(session, 1);
    await expect(query(session.id, undefined, true)).resolves.toEqual({ state: "none" });
    expect(calls).toHaveLength(0);
  });

  it("keeps the earlier suggestion when the request for another is aborted", async () => {
    const exchanges: Exchange[] = [];
    const plane = await createHostPlane(liveConfig(), {
      responder: (exchange) => {
        exchanges.push(exchange);
        if (exchanges.length === 1) replyText("Add a test")(exchange);
        else exchange.chunk({ role: "assistant" });
      },
    });
    await watchedTurn(plane);
    const { query, session } = plane;
    await query(session.id);
    const controller = new AbortController();
    const pending = query(session.id, controller.signal, true);
    await until(() => exchanges.length === 2, "the held model request");
    controller.abort();
    await pending;
    await exchanges[1]?.closed;
    await expect(query(session.id)).resolves.toEqual({
      state: "ready",
      texts: ["Add a test"],
      more: true,
    });
  });
});

describe("suggestion model", () => {
  it("uses the configured model, live, and the conversation's own when it is cleared", async () => {
    const config = liveConfig(true, `${PROVIDER}/${PLAIN_MODEL}`);
    const plane = await createHostPlane(config);
    await watchedTurn(plane);
    await plane.query(plane.session.id);
    expect(plane.calls[0]).toMatchObject({ provider: PROVIDER, model: PLAIN_MODEL });

    setLive(config, "model", "");
    startTurn(plane.session, 2);
    addUser(plane.session, "Continue");
    addAssistant(plane.session, "Continued", 2);
    endTurn(plane.session, 2);
    await plane.query(plane.session.id);
    expect(plane.calls[1]).toMatchObject({ provider: PROVIDER, model: MODEL });
  });

  it("refuses a model that names no provider", () => {
    expect(() => liveConfig(true, "local-model")).toThrow(/match|pattern|expected/iu);
    expect(() => liveConfig(true, "vendor/family/model")).not.toThrow();
  });
});

describe("suggestion engine with the real Harness service graph", () => {
  it("generates one low-effort suggestion for a watched completed turn without writing the session", async () => {
    const { session, query, calls, server } = await createHostPlane();
    addRequestHeader(session);
    startTurn(session, 1);
    // The first empty-composer query marks the session watched while the turn
    // is still running, so the completion can generate without another query.
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    addUser(session, "Fix the login redirect");
    addAssistant(session, "Updated the redirect and added a test.");
    endTurn(session, 1);
    const before = session.snapshotEvents().length;

    // The query waits on the in-flight generation and answers its real result.
    await expect(query(session.id)).resolves.toEqual({
      state: "ready",
      texts: ["Add a regression test"],
      more: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      provider: PROVIDER,
      model: MODEL,
      reasoningEffort: ReasoningEffortId("low"),
      sessionId: session.id,
      maxTokens: 512,
    });
    expect(calls[0]?.tools).toBeUndefined();
    expect(calls[0]?.purpose).toBeUndefined();
    const prompt = promptOf(calls[0]!);
    expect(prompt).toContain("Fix the login redirect");
    expect(prompt).toContain("Updated the redirect");
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]?.body["reasoning_effort"]).toBe("low");
    expect(session.snapshotEvents()).toHaveLength(before);
  });

  it("answers none when the real model call fails", async () => {
    const { session, query, server } = await createHostPlane(liveConfig(), {
      responder: (exchange) => exchange.fail(500, "local failure"),
    });
    addRequestHeader(session);
    await query(session.id);
    startTurn(session, 1);
    addUser(session, "Fix login");
    addAssistant(session, "Fixed");
    endTurn(session, 1);
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    expect(server.requests).toHaveLength(1);
  });

  it("does not generate for failed, interrupted, or text-free turns", async () => {
    const { session, query, calls } = await createHostPlane();
    addRequestHeader(session);
    await query(session.id);
    startTurn(session, 1);
    addUser(session, "One");
    addAssistant(session, "Done");
    endTurn(session, 1, "error");
    startTurn(session, 2);
    addUser(session, "Two");
    endTurn(session, 2);
    await flush();
    expect(calls).toHaveLength(0);
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
  });

  it("does not generate for a replayed completed turn before the session is watched", async () => {
    const { session, query, calls } = await createHostPlane();
    addRequestHeader(session);
    startTurn(session, 1);
    addUser(session, "Summarize the diff");
    addAssistant(session, "The diff changes three files.");
    endTurn(session, 1);
    expect(calls).toHaveLength(0);

    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    expect(calls).toHaveLength(0);
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    expect(calls).toHaveLength(0);
  });

  it("uses at most eight recent turns in the auxiliary prompt", async () => {
    const { session, query, calls } = await createHostPlane();
    addRequestHeader(session);
    for (let turn = 1; turn <= 9; turn += 1) {
      startTurn(session, turn);
      addUser(session, `question ${turn}`);
      addAssistant(session, `answer ${turn}`, turn);
      endTurn(session, turn);
    }
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    startTurn(session, 10);
    addUser(session, "question 10");
    addAssistant(session, "answer 10", 10);
    endTurn(session, 10);
    await expect(query(session.id)).resolves.toEqual({
      state: "ready",
      texts: ["Add a regression test"],
      more: true,
    });
    expect(calls).toHaveLength(1);
    const prompt = promptOf(calls[0]!);
    const framed = prompt.slice(prompt.indexOf("\n") + 1);
    const decoded = JSON.parse(framed) as { user: string }[];
    expect(decoded.map((item) => item.user)).toEqual([
      "question 3",
      "question 4",
      "question 5",
      "question 6",
      "question 7",
      "question 8",
      "question 9",
      "question 10",
    ]);
  });

  it("cancels an in-flight suggestion when its query is aborted", async () => {
    const hold = held();
    const { session, query, calls } = await createHostPlane(liveConfig(), {
      responder: hold.responder,
    });
    addRequestHeader(session);
    await query(session.id);
    startTurn(session, 1);
    addUser(session, "Fix login");
    addAssistant(session, "Fixed", 1);
    endTurn(session, 1);
    await until(() => hold.exchanges.length === 1, "the held model request");
    expect(calls).toHaveLength(1);
    const generationSignal = calls[0]?.signal;
    expect(generationSignal?.aborted).toBe(false);

    const controller = new AbortController();
    const pending = query(session.id, controller.signal);
    await flush();
    controller.abort();
    await expect(pending).resolves.toEqual({ state: "none" });
    expect(generationSignal?.aborted).toBe(true);
    // The cancellation reached the wire: the real client hung up.
    await hold.exchanges[0]?.closed;
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    expect(calls).toHaveLength(1);
  });

  it("keeps an in-flight suggestion another page waits for when one query is aborted", async () => {
    const hold = held();
    const plane = await createHostPlane(liveConfig(), { responder: hold.responder });
    await watchedTurn(plane);
    await until(() => hold.exchanges.length === 1, "the held model request");

    const closing = new AbortController();
    const closed = plane.query(plane.session.id, closing.signal);
    const waiting = plane.query(plane.session.id);
    await flush();
    closing.abort();
    await closed;
    replyText("Add a test")(hold.exchanges[0]!);
    await expect(waiting).resolves.toMatchObject({ state: "ready", texts: ["Add a test"] });
  });

  it("keeps an in-flight suggestion when one watcher leaves before another watcher's query arrives", async () => {
    const hold = held();
    const plane = await createHostPlane(liveConfig(), { responder: hold.responder });
    addRequestHeader(plane.session);
    await plane.query(plane.session.id, undefined, { watcherId: "page-1" });
    await plane.query(plane.session.id, undefined, { watcherId: "page-2" });
    startTurn(plane.session, 1);
    // Both live pages observe running=true and check in during the turn.
    await plane.query(plane.session.id, undefined, { watcherId: "page-1" });
    await plane.query(plane.session.id, undefined, { watcherId: "page-2" });
    addUser(plane.session, "Fix login");
    addAssistant(plane.session, "Fixed");
    endTurn(plane.session, 1);
    await until(() => hold.exchanges.length === 1, "the held model request");

    const page2Abort = new AbortController();
    const page2Query = plane.query(plane.session.id, page2Abort.signal, { watcherId: "page-2" });
    await flush();
    // Page 2 leaves while page 1's post-turn query is still in transit (or in RETRY_MS sleep).
    page2Abort.abort();
    await page2Query;
    await plane.query(plane.session.id, undefined, { watcherId: "page-2", leave: true });
    expect(plane.calls[0]?.signal?.aborted).toBe(false);

    const page1Query = plane.query(plane.session.id, undefined, { watcherId: "page-1" });
    await flush();
    replyText("Add a test")(hold.exchanges[0]!);
    await expect(page1Query).resolves.toMatchObject({ state: "ready", texts: ["Add a test"] });
  });

  it("cancels an in-flight call and skips new turns once the last watcher leaves", async () => {
    const hold = held();
    const plane = await createHostPlane(liveConfig(), { responder: hold.responder });
    addRequestHeader(plane.session);
    await plane.query(plane.session.id, undefined, { watcherId: "page-1" });
    startTurn(plane.session, 1);
    await plane.query(plane.session.id, undefined, { watcherId: "page-1" });
    addUser(plane.session, "Fix login");
    addAssistant(plane.session, "Fixed");
    endTurn(plane.session, 1);
    await until(() => hold.exchanges.length === 1, "the held model request");

    // Leaving via explicit unwatch cancels even when no HTTP query is currently parked.
    await plane.query(plane.session.id, undefined, { watcherId: "page-1", leave: true });
    await hold.exchanges[0]!.closed;
    expect(plane.calls[0]?.signal?.aborted).toBe(true);

    // A later turn with no open watcher spends no model request.
    startTurn(plane.session, 2);
    addUser(plane.session, "Follow up");
    addAssistant(plane.session, "Done");
    endTurn(plane.session, 2);
    await flush();
    expect(plane.calls).toHaveLength(1);
  });

  it("ignores stale watchers from tabs closed abruptly before a new turn starts", async () => {
    const hold = held();
    const plane = await createHostPlane(liveConfig(), { responder: hold.responder });
    addRequestHeader(plane.session);
    // Tab 0 opened the session and closed abruptly without sending leave.
    await plane.query(plane.session.id, undefined, { watcherId: "closed-tab" });
    startTurn(plane.session, 1);
    await plane.query(plane.session.id, undefined, { watcherId: "live-tab" });
    addUser(plane.session, "Fix login");
    addAssistant(plane.session, "Fixed");
    endTurn(plane.session, 1);
    await until(() => hold.exchanges.length === 1, "the held model request");

    const abort = new AbortController();
    const pending = plane.query(plane.session.id, abort.signal, { watcherId: "live-tab" });
    await flush();
    abort.abort();
    await pending;
    await hold.exchanges[0]!.closed;
    expect(plane.calls[0]?.signal?.aborted).toBe(true);
  });

  it("does not let a delayed Down Arrow request from an earlier turn park on or cancel the next turn", async () => {
    const exchanges: Exchange[] = [];
    const plane = await createHostPlane(liveConfig(), {
      responder: (exchange) => {
        exchanges.push(exchange);
        if (exchanges.length === 1) replyText("Turn 1 suggestion")(exchange);
        else exchange.chunk({ role: "assistant" });
      },
    });
    await watchedTurn(plane);
    await expect(plane.query(plane.session.id)).resolves.toMatchObject({
      state: "ready",
      texts: ["Turn 1 suggestion"],
    });

    startTurn(plane.session, 2);
    addUser(plane.session, "Add tests");
    addAssistant(plane.session, "Added");
    endTurn(plane.session, 2);
    await until(() => exchanges.length === 2, "turn 2 generation");

    const anotherAbort = new AbortController();
    const waitAbort = new AbortController();
    await expect(
      plane.query(plane.session.id, anotherAbort.signal, { another: true }),
    ).resolves.toEqual({ state: "none" });
    await expect(
      plane.query(plane.session.id, waitAbort.signal, { anotherWait: true }),
    ).resolves.toEqual({ state: "none" });
    anotherAbort.abort();
    waitAbort.abort();
    await flush();
    expect(plane.calls[1]?.signal?.aborted).toBe(false);

    const turn2Query = plane.query(plane.session.id);
    await flush();
    replyText("Turn 2 suggestion")(exchanges[1]!);
    await expect(turn2Query).resolves.toMatchObject({
      state: "ready",
      texts: ["Turn 2 suggestion"],
    });
  });

  it("aborts an in-flight suggestion when a new turn starts", async () => {
    const hold = held();
    const { session, query, calls } = await createHostPlane(liveConfig(), {
      responder: hold.responder,
    });
    addRequestHeader(session);
    await query(session.id);
    startTurn(session, 1);
    addUser(session, "Fix login");
    addAssistant(session, "Fixed", 1);
    endTurn(session, 1);
    await until(() => hold.exchanges.length === 1, "the held model request");
    const signal = calls[0]?.signal;
    expect(signal?.aborted).toBe(false);

    startTurn(session, 2);
    expect(signal?.aborted).toBe(true);
    await hold.exchanges[0]?.closed;
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    expect(calls).toHaveLength(1);
  });

  it("honors the live enabled switch the Host settings plane writes", async () => {
    const config = liveConfig(true);
    const { session, query, calls } = await createHostPlane(config);
    setLive(config, "enabled", false);
    addRequestHeader(session);
    startTurn(session, 1);
    addUser(session, "Fix login");
    addAssistant(session, "Fixed", 1);
    endTurn(session, 1);
    await flush();
    expect(calls).toHaveLength(0);
    await expect(query(session.id)).resolves.toEqual({ state: "disabled" });

    setLive(config, "enabled", true);
    startTurn(session, 2);
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    addUser(session, "Continue");
    addAssistant(session, "Continued", 2);
    endTurn(session, 2);
    await expect(query(session.id)).resolves.toEqual({
      state: "ready",
      texts: ["Add a regression test"],
      more: true,
    });
    expect(calls).toHaveLength(1);
  });

  it("registers its route on the real Connection service and removes it on unload", async () => {
    const { session, query, plugin, dispatch } = await createHostPlane();
    await expect(query(session.id)).resolves.toEqual({ state: "none" });
    await plugin.dispose();
    // With the plugin unloaded the real shared handler no longer routes the path.
    const response = await dispatch(
      new Request("http://localhost/api/prompt-suggestions/suggest", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(response.status).toBe(404);
  });
});
