import assert from "node:assert/strict";
import { join } from "node:path";

import { isRecord } from "../../release/json.ts";
import type { JsonRecord } from "../../release/json.ts";
import { scenario, type Scenario } from "./scenario.ts";
import { bodyOf, type RecordedRequest } from "./servers.ts";
import { PACKAGE, inputOf, modelArgs } from "./pi-provider-sub2api-support.ts";
import {
  assertReplay,
  codexRelay,
  compact,
  openClient,
} from "./pi-provider-sub2api-compaction-support.ts";

async function effortRelay(context: Scenario): ReturnType<typeof codexRelay> {
  const relay = await codexRelay(context);
  context.world.writeAgentFile("models.json", {
    providers: {
      relay: { modelOverrides: { "gpt-conv": { compat: { supportsMidConvoEffort: true } } } },
    },
  });
  return relay;
}

function effortUpdate(effort: string): JsonRecord {
  return { type: "configuration_update", reasoning: { effort } };
}
function assertInitialEffort(request: RecordedRequest | undefined, effort: string): void {
  assert.ok(request);
  const reasoning = bodyOf(request)["reasoning"];
  assert.ok(isRecord(reasoning));
  assert.equal(reasoning["effort"], effort);
}

scenario(
  "a mid-conversation effort override replays the checkpoint and keeps the current effort",
  PACKAGE,
  async (context) => {
    const relay = await effortRelay(context);
    const client = openClient(context);
    await client.send({ type: "set_thinking_level", level: "low" });
    await client.prompt("first");
    await compact(client);
    await client.send({ type: "set_thinking_level", level: "high" });
    await client.prompt("next");
    const next = relay.turns().at(-1);
    assertReplay(next);
    assertInitialEffort(next, "low");
    assert.deepEqual(inputOf(next).at(-1), effortUpdate("high"));
  },
);

scenario(
  "resuming at the same effort replays the saved checkpoint without a duplicate update",
  PACKAGE,
  async (context) => {
    const relay = await effortRelay(context);
    const args = [
      ...modelArgs(context.world, "relay", "gpt-conv"),
      "--session",
      join(context.world.sessionDir, "effort.jsonl"),
    ];
    const first = context.rpc(args);
    await first.send({ type: "set_thinking_level", level: "high" });
    await first.prompt("first");
    await compact(first);
    await first.close();
    const resumed = context.rpc(args);
    await resumed.prompt("resume");
    const next = relay.turns().at(-1);
    assertReplay(next);
    assertInitialEffort(next, "high");
    const items = inputOf(next);
    const checkpoint = items.findIndex((item) => item["encrypted_content"] === "OPAQUE-1");
    assert.deepEqual(
      items.slice(checkpoint + 1).map((item) => item["role"]),
      ["user"],
    );
    assert.ok(!items.some((item) => item["type"] === "configuration_update"));
  },
);

scenario(
  "an effort change in compacted history still governs the live tail and later changes",
  PACKAGE,
  async (context) => {
    const relay = await effortRelay(context);
    context.world.mergeSettings({
      compaction: { enabled: false, keepRecentTokens: 128, reserveTokens: 16 },
    });
    const client = openClient(context);
    await client.send({ type: "set_thinking_level", level: "low" });
    await client.prompt("older turn");
    await client.prompt("retained low effort ".repeat(64));
    await client.send({ type: "set_thinking_level", level: "high" });
    await client.prompt("second");
    await compact(client);
    await client.prompt("after checkpoint");
    const next = relay.turns().at(-1);
    assertReplay(next);
    assertInitialEffort(next, "low");
    const items = inputOf(next);
    const checkpoint = items.findIndex((item) => item["encrypted_content"] === "OPAQUE-1");
    assert.deepEqual(items[checkpoint + 1], effortUpdate("high"));
    assert.equal(items[checkpoint + 2]?.["role"], "user");
    assert.equal(items.at(-1)?.["role"], "user");
    await client.send({ type: "set_thinking_level", level: "low" });
    await client.prompt("lower effort");
    const later = relay.turns().at(-1);
    assertReplay(later);
    assertInitialEffort(later, "low");
    assert.deepEqual(
      inputOf(later).filter((item) => item["type"] === "configuration_update"),
      [effortUpdate("high"), effortUpdate("low")],
    );
    assert.deepEqual(inputOf(later).at(-1), effortUpdate("low"));
  },
);
