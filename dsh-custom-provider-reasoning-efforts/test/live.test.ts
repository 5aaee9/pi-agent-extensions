import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { credentialRef } from "@deepseek-ai/dsh-credentials";
import { beforeEach, expect, it, vi } from "vitest";
import { createRuntime } from "../runtime.ts";

import {
  conflictingSeam,
  createHost,
  isolateCredentialEnvironment,
  modelField,
  routeModels,
  settingsSeam,
  startServer,
} from "./fixture.ts";

beforeEach(isolateCredentialEnvironment);

type Host = Awaited<ReturnType<typeof createHost>>;

async function ready(options: Parameters<typeof createHost>[0] = {}) {
  const host = await createHost({ providers: {}, config: {}, appReady: true, ...options });
  host.triggerReady();
  await vi.waitFor(() =>
    expect(host.logs.some((line) => line.includes("reasoning-efforts:"))).toBe(true),
  );
  return host;
}

async function save(host: Host, providers: Record<string, unknown>) {
  const { ns, revision } = host.descriptor()!;
  await host.ctx.settings.update(ns, { providers }, revision);
}

function route(url: string, ...ids: string[]) {
  return { baseURL: `${url}/v1`, models: ids.map((id) => ({ id })) };
}

function responseGate() {
  let resolve!: () => void;
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}

function listing(...ids: string[]) {
  return { data: ids.map((id) => ({ id, supported_reasoning_levels: ["low", "high"] })) };
}

function efforts(host: Host, id: string) {
  return modelField(host.providers(), "custom", id, "reasoningEfforts");
}

it("fills only models added to a running provider and leaves other routes alone", async () => {
  const body = listing("new");
  const server = await startServer({ "/v1/models": { body } });
  const other = await startServer({ "/v1/models": { body: listing("other") } });
  const host = await ready({
    providers: { custom: route(server.url, "old"), other: route(other.url, "other") },
  });
  body.data.push(...listing("old").data);
  const old = { id: "old", reasoningEfforts: { high: "custom-high" } };
  await save(host, {
    ...host.providers(),
    custom: { baseURL: `${server.url}/v1`, models: [old, { id: "new" }] },
  });
  await vi.waitFor(() => expect(efforts(host, "new")).toEqual({ low: "low", high: "high" }));
  expect(routeModels(host.providers(), "custom")[0]).toEqual(old);
  expect(server.requests).toHaveLength(2);
  expect(other.requests).toHaveLength(1);
  expect(await host.readPatch()).toContain("low: low");
});

it("writes outside the saving caller's async context so dsh HMR can open a new transaction", async () => {
  const host = await ready({
    config: { discover: false, providers: { custom: { new: { low: "low" } } } },
  });
  const saving = new AsyncLocalStorage<boolean>();
  const writes: boolean[] = [];
  host.ctx.on("settings/document-updated", (ns) => {
    if (ns === "llm-pi-ai") writes.push(saving.getStore() === true);
  });
  await saving.run(true, () => save(host, { custom: { models: [{ id: "new" }] } }));
  await vi.waitFor(() => expect(efforts(host, "new")).toEqual({ low: "low" }));
  expect(writes).toEqual([true, false]);
});

it("discovers a new provider in the configured namespace, including Codex, vision and metadata", async () => {
  const server = await startServer({
    "/v1/models": {
      body: {
        data: [
          { id: "first", input_modalities: ["text", "image"], context_window: 64000 },
          { id: "bare", reasoning: true },
        ],
      },
    },
    "/backend-api/codex/models": {
      body: { models: [{ slug: "first", supported_reasoning_levels: [{ effort: "high" }] }] },
    },
  });
  const host = await ready({ namespace: "alternate", config: { namespace: "alternate" } });
  await save(host, { custom: { ...route(server.url, "first", "bare"), api: "openai-responses" } });
  await vi.waitFor(() => expect(efforts(host, "first")).toEqual({ high: "high" }));
  expect(routeModels(host.providers(), "custom")[0]).toMatchObject({
    input: ["text", "image"],
    contextWindow: 64000,
  });
  expect(efforts(host, "bare")).toBeUndefined();
  await host.ctx.settings.update("llm-pi-ai", {
    providers: { custom: route(server.url, "other") },
  });
  await delay(250);
  expect(server.requests.map((r) => r.url)).toEqual(["/v1/models", "/backend-api/codex/models"]);
});

it.each([{ discover: false }, { discoverRoutes: ["other"] }])(
  "applies declarations without probing excluded routes with %j",
  async (options) => {
    const server = await startServer({ "/v1/models": { body: listing("new") } });
    const host = await ready({
      config: {
        ...options,
        providers: { custom: { new: { high: "explicit" } } },
        vision: { custom: { new: ["text", "image"] } },
      },
    });
    await save(host, { custom: route(server.url, "new") });
    await vi.waitFor(() => expect(efforts(host, "new")).toEqual({ high: "explicit" }));
    expect(modelField(host.providers(), "custom", "new", "input")).toEqual(["text", "image"]);
    expect(server.requests).toHaveLength(0);
  },
);

it("leaves new models to the command when automatic application is disabled", async () => {
  const server = await startServer({ "/v1/models": { body: listing("new") } });
  const host = await createHost({ providers: {}, config: { applyOnLoad: false } });
  await save(host, { custom: route(server.url, "new") });
  await delay(250);
  expect(server.requests).toHaveLength(0);
  expect(efforts(host, "new")).toBeUndefined();
  await host.run("discover");
  expect(efforts(host, "new")).toHaveProperty("high");
});

it("skips automatic network access on a read-only settings seam", async () => {
  const server = await startServer({ "/v1/models": { body: listing("new") } });
  const host = await createHost({ providers: { custom: route(server.url, "new") } });
  // The pinned host always reports writable. Use the same boundary as apply.test.ts.
  const runtime = createRuntime(
    { namespace: "llm-pi-ai", declarations: {}, inputs: {}, discover: true, discoverRoutes: [] },
    { settings: () => ({ ...settingsSeam(host.ctx), writable: false }), logger: host.ctx.logger },
  );
  const result = await runtime.run("discover", undefined, {
    targets: new Map([["custom", new Set(["new"])]]),
  });
  expect(result.result.kind).toBe("readonly");
  expect(server.requests).toHaveLength(0);
  expect(efforts(host, "new")).toBeUndefined();
});

it("combines quick saves, respects explicit overrides and ignores writes, reordering and clear", async () => {
  const server = await startServer({ "/v1/models": { body: listing("one", "two") } });
  const host = await ready({ config: { providers: { custom: { one: { high: "special" } } } } });
  await save(host, { custom: route(server.url, "one") });
  await save(host, { custom: route(server.url, "one", "two") });
  await vi.waitFor(() => expect(efforts(host, "two")).toHaveProperty("high"));
  expect(efforts(host, "one")).toEqual({ high: "special" });
  const models = routeModels(host.providers(), "custom").reverse();
  await save(host, { custom: { baseURL: `${server.url}/v1`, models } });
  await host.run("clear");
  await delay(250);
  expect(server.requests).toHaveLength(1);
  expect(efforts(host, "one")).toBeUndefined();
});

it("retries the new models once when the Models page saves a key after an unauthorized probe", async () => {
  const server = await startServer({
    "/v1/models": async ({ headers }) =>
      headers.authorization === "Bearer saved"
        ? { body: listing("new") }
        : { status: 401, body: {} },
  });
  const host = await ready({ credentials: true });
  const ref = credentialRef("MAGPIE_API_KEY");
  await save(host, { custom: { ...route(server.url, "new"), apiKeyEnv: ref } });
  await vi.waitFor(() => expect(host.logs.some((line) => line.includes("401"))).toBe(true));
  await host.ctx.credentials.set(credentialRef("UNRELATED_KEY"), "ignored");
  await delay(200);
  expect(server.requests).toHaveLength(1);
  await host.ctx.credentials.set(ref, "saved");
  await vi.waitFor(() => expect(efforts(host, "new")).toHaveProperty("high"));
  await host.ctx.credentials.set(ref, "different");
  await delay(250);
  expect(server.requests).toHaveLength(2);
});

it("queues additions during startup and another live pass without overlapping requests", async () => {
  const first = responseGate();
  const second = responseGate();
  const gates = [first.promise, second.promise];
  const server = await startServer({
    "/v1/models": async () => {
      await gates.shift();
      return { body: listing("initial", "one", "two") };
    },
  });
  const host = await createHost({
    appReady: true,
    config: {},
    providers: { custom: route(server.url, "initial") },
  });
  host.triggerReady();
  try {
    await vi.waitFor(() => expect(server.requests).toHaveLength(1));
    await save(host, { custom: route(server.url, "initial", "one") });
    await delay(200);
    expect(server.requests).toHaveLength(1);
    first.resolve();
    await vi.waitFor(() => expect(server.requests).toHaveLength(2));
    await save(host, {
      custom: {
        baseURL: `${server.url}/v1`,
        models: [...routeModels(host.providers(), "custom"), { id: "two" }],
      },
    });
    await delay(200);
    expect(server.requests).toHaveLength(2);
    second.resolve();
    await vi.waitFor(() => expect(efforts(host, "two")).toHaveProperty("high"));
    expect(efforts(host, "initial")).toHaveProperty("high");
    expect(efforts(host, "one")).toHaveProperty("high");
    expect(server.requests).toHaveLength(3);
  } finally {
    first.resolve();
    second.resolve();
  }
});

it("discards late results after changing endpoints or removing models, then recovers after a failed probe", async () => {
  const gate = responseGate();
  const server = await startServer({
    "/v1/models": async () => {
      await gate.promise;
      return { body: listing("changed", "removed") };
    },
  });
  const next = await startServer({ "/v1/models": { body: listing("later") } });
  const host = await ready();
  try {
    await save(host, { custom: route(server.url, "changed", "removed") });
    await vi.waitFor(() => expect(server.requests).toHaveLength(1));
    await save(host, { custom: route(`${next.url}/missing`, "changed") });
  } finally {
    gate.resolve();
  }
  await vi.waitFor(() =>
    expect(host.logs.filter((line) => line.includes("reasoning-efforts:")).length).toBeGreaterThan(
      1,
    ),
  );
  expect(routeModels(host.providers(), "custom")).toEqual([{ id: "changed" }]);
  await save(host, { custom: route(`${next.url}/missing`, "changed", "failed") });
  await vi.waitFor(() => expect(host.logs.some((line) => line.includes("404"))).toBe(true));
  await save(host, { custom: route(next.url, "changed", "failed", "later") });
  await vi.waitFor(() => expect(efforts(host, "later")).toHaveProperty("high"));
  expect(next.requests).toHaveLength(2);
});

it("rechecks the endpoint on a real revision conflict", async () => {
  const server = await startServer({ "/v1/models": { body: listing("new") } });
  const host = await createHost({ providers: { custom: route(server.url, "new") } });
  const seam = conflictingSeam(host.ctx, { custom: route(`${server.url}/changed`, "new") });
  const runtime = createRuntime(
    { namespace: "llm-pi-ai", declarations: {}, inputs: {}, discover: true, discoverRoutes: [] },
    { settings: () => seam, logger: host.ctx.logger },
  );
  await runtime.run("discover", undefined, { targets: new Map([["custom", new Set(["new"])]]) });
  expect(host.providers()).toEqual({ custom: route(`${server.url}/changed`, "new") });
});

it("stops in-flight discovery when the settings context is disposed", async () => {
  const gate = responseGate();
  const server = await startServer({
    "/v1/models": async () => {
      await gate.promise;
      return { body: listing("new") };
    },
  });
  const host = await ready();
  try {
    await save(host, { custom: route(server.url, "new") });
    await vi.waitFor(() => expect(server.requests).toHaveLength(1));
    await host.ctx.fiber.dispose();
    await server.close();
  } finally {
    gate.resolve();
  }
  expect(await host.readPatch()).not.toContain("reasoningEfforts");
});
