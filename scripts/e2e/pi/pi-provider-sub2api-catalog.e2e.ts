// Offline: check relay models against Pi's built-in catalog without a catalog refresh.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { isRecord } from "../../release/json.ts";
import type { JsonRecord } from "../../release/json.ts";
import { scenario } from "./scenario.ts";
import type { Scenario } from "./scenario.ts";
import { bodyOf } from "./servers.ts";
import { startRelay } from "./servers-sub2api.ts";
import {
  CODEX,
  OFFLINE_WORLD,
  inSequence,
  modelArgs,
  mustFindModel,
  requireModel,
  seedDiscovery,
} from "./pi-provider-sub2api-support.ts";
import type { SeededRelay } from "./pi-provider-sub2api-support.ts";
import {
  ANTHROPIC,
  DEFAULT_CONTEXT,
  DEFAULT_OUTPUT,
  RESPONSES,
  UNROUTABLE,
  builtinWithLargeOutput,
  costOf,
  listAll,
  limitsOf,
  opened,
  scaled,
  sameJson,
} from "./pi-provider-sub2api-catalog-support.ts";

const named = (id: string, extra: JsonRecord = {}): JsonRecord => ({ id, name: id, ...extra });

const entry = (api: string, models: readonly unknown[]): SeededRelay => ({
  baseUrl: UNROUTABLE,
  api,
  models,
});

interface BuiltinIds {
  readonly anthropic: string;
  readonly openai: string;
  readonly xai: string;
}

async function builtinIds(context: Scenario): Promise<BuiltinIds> {
  const client = opened(context);
  const models = await listAll(client);
  await client.close();
  return {
    anthropic: String(builtinWithLargeOutput(models, "anthropic")["id"]),
    openai: String(builtinWithLargeOutput(models, "openai")["id"]),
    xai: String(builtinWithLargeOutput(models, "xai")["id"]),
  };
}

function assertAnthropic(models: readonly JsonRecord[], id: string): void {
  const builtin = mustFindModel(models, "anthropic", id);
  const claude = mustFindModel(models, "claude", id);
  assert.deepEqual(limitsOf(claude), limitsOf(builtin));
  assert.notEqual(builtin["maxTokens"], DEFAULT_OUTPUT, "the catalog cap must differ to mean much");
  assert.deepEqual(costOf(claude), costOf(builtin));
  assert.equal(mustFindModel(models, "limited", id)["maxTokens"], 8192);
  const haiku = mustFindModel(models, "claude", "claude-haiku-4-5-e2e");
  assert.deepEqual(limitsOf(haiku), [DEFAULT_CONTEXT, 8192]);
  const unknown = mustFindModel(models, "claude", "claude-e2e-unknown");
  assert.deepEqual(limitsOf(unknown), [DEFAULT_CONTEXT, DEFAULT_OUTPUT]);
  assert.deepEqual(costOf(unknown), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
}

function assertOpenai(models: readonly JsonRecord[], id: string): void {
  const builtin = mustFindModel(models, "openai", id);
  const plain = mustFindModel(models, "plain", id);
  assert.deepEqual(limitsOf(plain), limitsOf(builtin));
  assert.deepEqual(costOf(plain), costOf(builtin));
  const billed = mustFindModel(models, "billed", id);
  assert.deepEqual(sameJson(costOf(billed)), sameJson(scaled(costOf(builtin), 0.5)));
  assert.deepEqual(limitsOf(mustFindModel(models, "small", id)), [1000, 1000]);
}

function assertXai(models: readonly JsonRecord[], id: string): void {
  const builtin = mustFindModel(models, "xai", id);
  const grok = mustFindModel(models, "grok", id);
  assert.deepEqual(limitsOf(grok), limitsOf(builtin));
  assert.deepEqual(costOf(grok), costOf(builtin));
  assert.deepEqual(grok["input"], builtin["input"]);
  assert.deepEqual(grok["compat"], { supportsLongCacheRetention: false });
}

scenario(
  "offline, models the relay gives no metadata for follow the built-in catalog",
  OFFLINE_WORLD,
  async (context) => {
    const { world } = context;
    const relay = { baseURL: UNROUTABLE, token: "tok" };
    world.writeAgentFile("sub2api.json", {
      claude: { ...relay, api: ANTHROPIC },
      limited: { ...relay, api: ANTHROPIC },
      plain: { ...relay, api: RESPONSES },
      billed: { ...relay, api: RESPONSES },
      small: { ...relay, api: RESPONSES },
      grok: { ...relay, api: "xai" },
    });
    const ids = await builtinIds(context);
    seedDiscovery(world, {
      claude: entry(ANTHROPIC, [
        named(ids.anthropic),
        named("claude-haiku-4-5-e2e"),
        named("claude-e2e-unknown"),
      ]),
      limited: entry(ANTHROPIC, [named(ids.anthropic, { maxTokens: 8192 })]),
      plain: entry(RESPONSES, [named(ids.openai)]),
      billed: { ...entry(RESPONSES, [named(ids.openai)]), priceMultiplier: 0.5 },
      small: entry(RESPONSES, [named(ids.openai, { contextWindow: 1000 })]),
      grok: { ...entry(RESPONSES, [named(ids.xai)]), xai: true },
    });
    const models = await listAll(opened(context));
    assertAnthropic(models, ids.anthropic);
    assertOpenai(models, ids.openai);
    assertXai(models, ids.xai);
  },
);

scenario(
  "Codex keeps thinking off unavailable for Astra and sends low for both off and minimal",
  OFFLINE_WORLD,
  async ({ server, world, rpc }) => {
    const id = "gpt-6.3-astra";
    const relay = await startRelay(server, {});
    world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "tok", api: CODEX },
    });
    seedDiscovery(world, {
      relay: {
        baseUrl: relay.v1,
        api: CODEX,
        models: [
          named(id, {
            reasoning: true,
            supportedThinkingLevels: ["low", "medium", "high", "xhigh", "max"],
            serviceTiers: ["priority"],
          }),
        ],
      },
    });
    const client = rpc([...modelArgs(world, "relay", id), "--fast"]);
    await inSequence(["off", "minimal"], async (level) => {
      await client.send({ type: "set_thinking_level", level });
      await client.prompt(`request ${level}`);
    });
    const efforts = relay.turns().map((turn) => {
      const body = bodyOf(turn);
      assert.equal(body["model"], id);
      assert.equal(body["service_tier"], "priority");
      const reasoning = body["reasoning"];
      assert.ok(isRecord(reasoning));
      return reasoning["effort"];
    });
    assert.deepEqual(efforts, ["low", "low"]);
    const levels = (await requireModel(client, "relay", id))["thinkingLevelMap"];
    assert.ok(isRecord(levels));
    assert.equal(levels["off"], null);
  },
);

scenario(
  "offline, a malformed catalog cache falls back to the built-in catalog and stays as it was",
  OFFLINE_WORLD,
  async (context) => {
    const { world } = context;
    world.writeAgentFile("sub2api.json", {
      plain: { baseURL: UNROUTABLE, token: "tok", api: RESPONSES },
      codex: { baseURL: UNROUTABLE, token: "tok", api: CODEX },
    });
    const { openai } = await builtinIds(context);
    world.writeAgentFile("models-store.json", "{");
    seedDiscovery(world, { plain: entry(RESPONSES, [named(openai)]) });
    const models = await listAll(opened(context));
    const builtin = mustFindModel(models, "openai", openai);
    assert.deepEqual(limitsOf(mustFindModel(models, "plain", openai)), limitsOf(builtin));
    assert.deepEqual(costOf(mustFindModel(models, "plain", openai)), costOf(builtin));
    assert.equal(readFileSync(join(world.agentDir, "models-store.json"), "utf8"), "{");
  },
);
