import { describe, expect, it } from "vitest";

import { mountHost, TemporaryRoot, truncatedStream } from "./host-plane.ts";
import { replyText, sleep } from "./replies.ts";

/** A short bounded policy so tests run in real time but quickly. */
const FAST = {
  maxRetries: 3,
  initialDelayMs: 15,
  maxDelayMs: 120,
  jitterRatio: 0,
  maxElapsedMs: 5000,
};

describe("host recovery through the real agent loop", () => {
  it("retries a truncated stream (classified TRANSPORT) until the reply succeeds", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, { pluginConfig: FAST });
    const chat = await host.open("transport-error");
    await chat.ask(truncatedStream(), replyText("Hello from the retry"));
    expect(host.requests).toBe(2);
    const retries = chat.agent.session
      .snapshotEvents()
      .filter((event) => event.type === "llm/retry");
    expect(retries).toHaveLength(1);
    const data = retries[0]?.data as Record<string, unknown>;
    expect(data).toMatchObject({ retry: 1, maxRetries: 3, mode: "normal", provider: "chat" });
    expect((data.failure as { code: string }).code).toBe("TRANSPORT");
    expect(chat.view().entries).toHaveLength(1);
    expect(chat.view().entries[0]?.state).toBe("succeeded");
    expect(chat.view().active).toBeNull();
  });

  it("retries a PI_AI_ERROR-coded failure when PI_AI_ERROR is in the eligible set", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, {
      pluginConfig: { ...FAST, retryableCodes: ["PI_AI_ERROR"] },
    });
    const chat = await host.open("pi-ai-code");
    await chat.ask(async (exchange) => {
      // 402 maps to none of the known classifications, so pi-ai's adapter
      // reports its catch-all PI_AI_ERROR code.
      exchange.fail(402, "unclassified provider refusal");
    }, replyText("Second time lucky"));
    const retries = chat.agent.session
      .snapshotEvents()
      .filter((event) => event.type === "llm/retry");
    expect(retries).toHaveLength(1);
    const first = retries[0]?.data as { failure: { code: string } };
    expect(first.failure.code).toBe("PI_AI_ERROR");
    expect(host.requests).toBe(2);
    expect(chat.view().entries[0]?.state).toBe("succeeded");
  });

  it("leaves a code outside the eligible set to the host (400 INVALID_REQUEST ends the turn)", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, { pluginConfig: FAST });
    const chat = await host.open("ineligible");
    await chat.ask(async (exchange) => {
      exchange.fail(400, "invalid request payload");
    });
    expect(host.requests).toBe(1);
    expect(chat.view().entries).toHaveLength(0);
    const end = chat.agent.session.snapshotEvents().find((event) => event.type === "turn/end");
    expect((end?.data as { reason: { kind: string } } | undefined)?.reason.kind).toBe("error");
  });

  it("does not retry when the provider policy already handled the failure", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, {
      pluginConfig: FAST,
      builtinRetry: {
        mode: "normal",
        maxRetries: 1,
        backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 },
      },
    });
    const chat = await host.open("builtin-wins");
    await chat.ask(async (exchange) => {
      exchange.fail(500, "try again");
    }, replyText("after builtin retry"));
    expect(host.requests).toBe(2);
    const retries = chat.agent.session
      .snapshotEvents()
      .filter((event) => event.type === "llm/retry");
    // The single retry was the built-in policy's: its policyKey does not name this plugin.
    expect(retries).toHaveLength(1);
    const first = retries[0]?.data as { policyKey?: unknown };
    expect(String(first.policyKey)).not.toContain("dsh-retry");
  });

  it("stops after maxRetries failures and records each retry with the failure message", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, { pluginConfig: { ...FAST, maxRetries: 2 } });
    const chat = await host.open("exhausted");
    await chat.ask(
      async (exchange) => exchange.fail(503, "service unavailable"),
      async (exchange) => exchange.fail(503, "service unavailable"),
      async (exchange) => exchange.fail(503, "service unavailable"),
    );
    expect(host.requests).toBe(3);
    const retries = chat.agent.session
      .snapshotEvents()
      .filter((event) => event.type === "llm/retry");
    expect(retries.map((event) => (event.data as { retry: number }).retry)).toEqual([1, 2]);
    const first = retries[0]?.data as { failure: { code: string; message: string } };
    expect(first.failure.code).toBe("SERVER");
    expect(first.failure.message).toContain("service unavailable");
    const view = chat.view();
    expect(view.entries.map((entry) => entry.state)).toEqual(["failed", "failed"]);
    expect(view.active).toBeNull();
    expect(view.lastFailure?.code).toBe("SERVER");
  });

  it("uses growing delays between retries (30 then 60 ms)", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, {
      pluginConfig: {
        maxRetries: 3,
        initialDelayMs: 30,
        maxDelayMs: 200,
        jitterRatio: 0,
        maxElapsedMs: 5000,
      },
    });
    const chat = await host.open("growing");
    await chat.ask(
      async (exchange) => exchange.fail(503, "unavailable"),
      async (exchange) => exchange.fail(503, "unavailable"),
      replyText("ok"),
    );
    const retries = chat.agent.session
      .snapshotEvents()
      .filter((event) => event.type === "llm/retry");
    expect(retries.map((event) => (event.data as { delayMs: number }).delayMs)).toEqual([30, 60]);
  });

  it("stops scheduling once the elapsed budget would be exceeded", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, {
      pluginConfig: {
        maxRetries: 5,
        initialDelayMs: 200,
        maxDelayMs: 200,
        jitterRatio: 0,
        maxElapsedMs: 50,
      },
    });
    const chat = await host.open("elapsed");
    await chat.ask(async (exchange) => {
      exchange.fail(503, "unavailable");
    });
    // The first planned 200 ms delay does not fit a 50 ms budget, so no retry is scheduled.
    expect(host.requests).toBe(1);
    expect(chat.view().entries).toHaveLength(0);
  });

  it("cancels a pending retry when the user stops the turn", async () => {
    using root = new TemporaryRoot();
    await using host = await mountHost(root, {
      pluginConfig: {
        maxRetries: 3,
        initialDelayMs: 500,
        maxDelayMs: 500,
        jitterRatio: 0,
        maxElapsedMs: 5000,
      },
    });
    const chat = await host.open("cancelled");
    const done = chat.ask(async (exchange) => {
      exchange.fail(503, "unavailable");
    });
    const deadline = Date.now() + 5000;
    while (chat.agent.session.snapshotEvents().every((event) => event.type !== "llm/retry")) {
      if (Date.now() > deadline) throw new Error("retry was never scheduled");
      await sleep(10);
    }
    chat.agent.cancel({ kind: "user" });
    await done;
    await sleep(50);
    expect(host.requests).toBe(1);
    const events = chat.agent.session.snapshotEvents();
    expect(events.some((event) => event.type === "llm/retry")).toBe(true);
    expect(events.some((event) => event.type === "llm/retry-started")).toBe(false);
    expect(chat.view().active).toBeNull();
    expect(chat.view().entries[0]?.state).toBe("cancelled");
  });

  it("honours a live write to a volatile policy field on the next retry", async () => {
    using root = new TemporaryRoot();
    // The row's volatile reference: a plain test of the read path apply uses.
    const state = { maxRetries: 5 };
    const liveRef = {
      get: () => state.maxRetries,
    };
    await using host = await mountHost(root, {
      rawConfig: {
        maxRetries: liveRef,
        initialDelayMs: 15,
        maxDelayMs: 60,
        jitterRatio: 0,
        maxElapsedMs: 5000,
      },
    });
    const chat = await host.open("live-edit");
    await chat.ask(
      async (exchange) => exchange.fail(503, "unavailable"),
      async (exchange) => exchange.fail(503, "unavailable"),
      async (exchange) => exchange.fail(503, "unavailable"),
      replyText("ok"),
    );
    expect(host.requests).toBe(4);
    expect(chat.view().entries.map((entry) => entry.retry)).toEqual([1, 2, 3]);
    // Lowering the bound via the live reference applies to the next decision,
    // with no restart: a fresh step gets only the new maximum.
    state.maxRetries = 1;
    const chat2 = await host.open("live-edit-2");
    await chat2.ask(
      async (exchange) => exchange.fail(503, "unavailable"),
      async (exchange) => exchange.fail(503, "unavailable"),
    );
    expect(chat2.view().entries.map((entry) => entry.retry)).toEqual([1]);
  });

  it("disposing the plugin aborts a pending wait and sends no further request", async () => {
    using root = new TemporaryRoot();
    const host = await mountHost(root, {
      pluginConfig: {
        maxRetries: 3,
        initialDelayMs: 500,
        maxDelayMs: 500,
        jitterRatio: 0,
        maxElapsedMs: 5000,
      },
    });
    try {
      const chat = await host.open("disposed");
      const done = chat.ask(async (exchange) => {
        exchange.fail(503, "unavailable");
      });
      const deadline = Date.now() + 5000;
      while (chat.agent.session.snapshotEvents().every((event) => event.type !== "llm/retry")) {
        if (Date.now() > deadline) throw new Error("retry was never scheduled");
        await sleep(10);
      }
      // Unloading the retry row (its fiber) aborts its pending wait.
      await host.disposeRetry();
      await done;
      await sleep(100);
      expect(host.requests).toBe(1);
      const events = chat.agent.session.snapshotEvents();
      expect(events.some((event) => event.type === "llm/retry")).toBe(true);
      expect(events.some((event) => event.type === "llm/retry-started")).toBe(false);
    } finally {
      await host[Symbol.asyncDispose]();
    }
  });
});
