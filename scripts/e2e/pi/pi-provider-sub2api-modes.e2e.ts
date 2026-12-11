// Request modes on the wire: toggles stay in memory, and each protocol only ever
// sends the modes it supports.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import { isRecord } from "../../release/json.ts";
import { scenario } from "./scenario.ts";
import { bodyOf, json } from "./servers.ts";
import type { Reply } from "./servers.ts";
import { headerOf, manifestOf, startRelay } from "./servers-sub2api.ts";
import type { Relay } from "./servers-sub2api.ts";
import {
  PACKAGE,
  inSequence,
  modelArgs,
  reload,
  runCommand,
} from "./pi-provider-sub2api-support.ts";
import {
  COMPLETIONS_MODEL,
  MODEL_A,
  MODEL_B,
  NON_OPENAI,
  modesWorld,
  wireModes,
} from "./pi-provider-sub2api-modes-support.ts";

scenario(
  "toggles apply to one model in memory, leave the file alone, and reset on /reload",
  PACKAGE,
  async (context) => {
    const modes = await modesWorld(context);
    context.world.writeAgentFile(
      "sub2api.json",
      modes.entry({ requestModes: { serviceTier: "fast" } }),
    );
    const before = readFileSync(modes.configPath, "utf8");
    const client = modes.open();
    await runCommand(client, "/toggle-ultrafast", "Ultrafast mode enabled");
    await runCommand(client, "/toggle-daybreak", "Daybreak Blue enabled");
    assert.deepEqual(await wireModes(client, modes.relay, MODEL_A), {
      tier: "ultrafast",
      daybreak: "daybreak_blue",
    });
    assert.deepEqual(await wireModes(client, modes.relay, MODEL_B), {
      tier: "priority",
      daybreak: undefined,
    });
    assert.equal(readFileSync(modes.configPath, "utf8"), before);
    await client.send({ type: "set_model", provider: "relay", modelId: MODEL_A });
    await reload(client);
    assert.deepEqual(await wireModes(client, modes.relay, MODEL_A), {
      tier: "priority",
      daybreak: undefined,
    });
  },
);

scenario(
  "startup tiers reach the first request and stay scoped to the initial model until reload",
  PACKAGE,
  async (context) => {
    const { print, world } = context;
    const modes = await modesWorld(context);
    world.writeAgentFile(
      "sub2api.json",
      modes.entry({ modelRequestModes: { [MODEL_A]: { serviceTier: "default" } } }),
    );
    const before = readFileSync(modes.configPath, "utf8");
    const options = { env: { E2E_COMPLETIONS_TOKEN: "completions-token" } };
    const help = await print(["--help"], options);
    assert.equal(help.code, 0, help.stderr);
    assert.ok(/^\s+--fast\s/mu.test(help.stdout), "--help should list --fast");
    assert.ok(/^\s+--ultrafast\s/mu.test(help.stdout), "--help should list --ultrafast");

    const client = modes.open(["--fast"]);
    await client.prompt("first RPC turn");
    assert.equal(bodyOf(modes.relay.turns().at(-1) ?? assert.fail())["service_tier"], "priority");
    assert.equal((await wireModes(client, modes.relay, MODEL_B)).tier, undefined);
    assert.equal((await wireModes(client, modes.relay, MODEL_A)).tier, "priority");
    await reload(client);
    assert.equal((await wireModes(client, modes.relay, MODEL_A)).tier, "default");
    assert.equal(await client.close(), 0, client.stderr());

    const result = await print(
      [...modelArgs(world, "relay", MODEL_A), "--print", "--ultrafast", "--", "first print turn"],
      options,
    );
    assert.equal(result.code, 0, result.stderr);
    assert.equal(bodyOf(modes.relay.turns().at(-1) ?? assert.fail())["service_tier"], "ultrafast");
    assert.equal(readFileSync(modes.configPath, "utf8"), before);
  },
);

scenario(
  "conflicting and unsupported startup tiers warn without overriding modes",
  PACKAGE,
  async (context) => {
    const { rpc, world } = context;
    const modes = await modesWorld(context);
    world.writeAgentFile("sub2api.json", modes.entry({ requestModes: { serviceTier: "default" } }));

    const conflict = modes.open(["--fast", "--ultrafast"]);
    await conflict.prompt("conflicting flags retain the saved tier");
    assert.ok(
      conflict.notifications().some(({ message }) => message.includes("mutually exclusive")),
    );
    assert.equal(bodyOf(modes.relay.turns().at(-1) ?? assert.fail())["service_tier"], "default");
    assert.equal(await conflict.close(), 0, conflict.stderr());

    const unsupported = rpc(
      [...modelArgs(world, "completions", COMPLETIONS_MODEL), "--ultrafast"],
      {
        env: { E2E_COMPLETIONS_TOKEN: "completions-token" },
      },
    );
    await unsupported.prompt("Ultrafast requires a Codex route");
    assert.ok(
      unsupported
        .notifications()
        .some(({ message }) => message.includes("Ultrafast mode is not supported")),
    );
    const request = modes.completions.at("/v1/chat/completions").at(-1) ?? assert.fail();
    assert.equal(bodyOf(request)["service_tier"], undefined);
  },
);

scenario(
  "Codex tier checks preserve valid settings and follow refresh",
  PACKAGE,
  async ({ server, world, rpc, print }) => {
    const relay = await startRelay(server, {
      manifest: manifestOf([
        { slug: MODEL_A, service_tiers: [{ id: "priority" }] },
        { slug: MODEL_B },
      ]),
    });
    world.writeAgentFile("sub2api.json", {
      relay: {
        baseURL: relay.v1,
        token: "tok",
        api: "openai-codex-responses",
        requestModes: { serviceTier: "fast" },
      },
    });
    const args = modelArgs(world, "relay", MODEL_A);
    const result = await print([...args, "--print", "--ultrafast", "--", "unsupported flag"]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(bodyOf(relay.turns().at(-1) ?? assert.fail())["service_tier"], "priority");
    assert.match(result.stderr, /relay\/gpt-e2e-a.*ultrafast/u);
    const client = rpc(args);
    await runCommand(client, "/toggle-ultrafast", "does not advertise");
    assert.equal((await wireModes(client, relay, MODEL_A)).tier, "priority");
    assert.equal((await wireModes(client, relay, MODEL_B)).tier, undefined);
    assert.ok(
      client
        .notifications()
        .some(({ message }) => message.includes(MODEL_B) && message.includes("priority")),
    );
    await runCommand(client, "/toggle-fast", "/sub2api-refresh");
    assert.equal(relay.at("/backend-api/codex/models").length, 1);
    relay.route({
      manifest: manifestOf([
        { slug: MODEL_A, service_tiers: [] },
        { slug: MODEL_B, service_tiers: [{ id: "ultrafast" }] },
      ]),
    });
    await runCommand(client, "/sub2api-refresh", "Refreshed");
    await runCommand(client, "/toggle-ultrafast", "Ultrafast mode enabled");
    assert.equal((await wireModes(client, relay, MODEL_B)).tier, "ultrafast");
    assert.equal((await wireModes(client, relay, MODEL_A)).tier, undefined);
  },
);

scenario("unsupported toggles warn and change nothing", PACKAGE, async (context) => {
  const modes = await modesWorld(context);
  context.world.writeAgentFile("sub2api.json", modes.entry());
  const client = modes.open();
  await client.send({ type: "set_model", provider: "completions", modelId: COMPLETIONS_MODEL });
  await runCommand(client, "/toggle-ultrafast", "Ultrafast mode is not supported");
  await runCommand(client, "/toggle-daybreak", "Daybreak is not supported");
  await client.prompt("nothing active");
  const silent = bodyOf(modes.completions.at("/v1/chat/completions").at(-1) ?? assert.fail());
  assert.equal(silent["service_tier"], undefined);
  assert.equal(silent["access_programs"], undefined);
  await runCommand(client, "/toggle-fast", "select a Sub2API Codex model");
  await client.prompt("Fast is also unavailable here");
  const fast = bodyOf(modes.completions.at("/v1/chat/completions").at(-1) ?? assert.fail());
  assert.equal(fast["service_tier"], undefined);

  await client.send({ type: "set_model", provider: "relay", modelId: NON_OPENAI });
  await runCommand(client, "/toggle-fast", "Fast mode is not supported");
  assert.deepEqual(await wireModes(client, modes.relay, NON_OPENAI), {
    tier: undefined,
    daybreak: undefined,
  });
});

const CODEX_LEVELS = ["low", "medium", "high", "xhigh", "max", "ultra"];
const reasoningOf = (relay: Relay): unknown => {
  const reasoning = bodyOf(relay.turns().at(-1) ?? assert.fail())["reasoning"];
  return isRecord(reasoning) ? reasoning["effort"] : undefined;
};

scenario(
  "/toggle-ultra remaps max to ultra on the Codex wire, with the relay's own endpoint and token",
  PACKAGE,
  async ({ rpc, server, world }) => {
    const relay = await startRelay(server, {
      manifest: manifestOf([
        {
          slug: "gpt-5.5",
          supported_reasoning_levels: CODEX_LEVELS,
          service_tiers: [{ id: "priority" }],
        },
      ]),
    });
    world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "RELAY-TOKEN", api: "openai-codex-responses" },
    });
    const client = rpc(modelArgs(world, "relay", "gpt-5.5"));
    await client.send({ type: "set_thinking_level", level: "max" });
    await client.prompt("max by default");
    assert.equal(reasoningOf(relay), "max", "max must not silently send ultra");

    await runCommand(client, "/toggle-ultra", "Ultra reasoning enabled");
    await runCommand(client, "/toggle-fast", "Fast mode enabled");
    await client.prompt("ultra");
    assert.equal(reasoningOf(relay), "ultra");
    const turn = relay.turns().at(-1);
    assert.equal(headerOf(turn, "authorization"), "Bearer RELAY-TOKEN");
    assert.equal(headerOf(turn, "chatgpt-account-id"), undefined);
    assert.ok(turn !== undefined);
    assert.equal(turn.url, "/v1/responses");
    assert.equal(bodyOf(turn)["service_tier"], "priority");

    await runCommand(client, "/toggle-ultra", "Ultra reasoning disabled");
    await client.prompt("max again");
    assert.equal(reasoningOf(relay), "max");
  },
);

scenario(
  "usage refreshes once per turn on the root route first, then falls through to /v1/usage",
  PACKAGE,
  async ({ rpc, server, world }) => {
    const relay = await startRelay(server, {
      manifest: manifestOf([{ slug: "gpt-5.5", supported_reasoning_levels: ["low"] }]),
    });
    relay.route({
      usage: (request) => (request.url === "/usage" ? json({}, 404) : json({ mode: "quota" })),
    });
    world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "tok", api: "openai-codex-responses" },
    });
    const client = rpc(modelArgs(world, "relay", "gpt-5.5"));
    await relay.waitFor("/v1/usage", 1);
    const counts = await inSequence(["one", "two"], async (message) => {
      const before = relay.at("/v1/usage").length;
      await client.prompt(message);
      await relay.waitFor("/v1/usage", before + 1);
      return relay.at("/v1/usage").length - before;
    });
    assert.deepEqual(counts, [1, 1]);
    assert.equal(headerOf(relay.at("/v1/usage").at(-1), "authorization"), "Bearer tok");
  },
);

const SLOW_USAGE_MS = 6_000;

scenario(
  "a slow usage endpoint gets more than the discovery timeout to answer",
  PACKAGE,
  async ({ rpc, server, world }) => {
    let aborted = false;
    const answered = Promise.withResolvers<void>();
    const relay = await startRelay(server, {
      manifest: manifestOf([{ slug: "gpt-5.5", supported_reasoning_levels: ["low"] }]),
      usage: (): Reply => ({
        ...json({ mode: "quota" }),
        gate: async (): Promise<void> => {
          await delay(SLOW_USAGE_MS);
          answered.resolve();
        },
        onClientClose: () => {
          aborted = true;
        },
      }),
    });
    world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "tok", api: "openai-codex-responses" },
    });
    rpc(modelArgs(world, "relay", "gpt-5.5"));
    await answered.promise;
    assert.equal(aborted, false, "the client must still be waiting after six seconds");
  },
);
