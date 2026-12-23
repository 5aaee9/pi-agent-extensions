// `native_compaction: false` (issue #49): which compactions Pi summarizes itself, and
// which stay native because a textual summary would lose the history or leak the command.
import assert from "node:assert/strict";
import { join } from "node:path";

import { scenario } from "./scenario.ts";
import { sse } from "./servers.ts";
import type { Relay } from "./servers-sub2api.ts";
import { sseEvent, textReply } from "./servers-sub2api-replies.ts";
import {
  CODEX,
  PACKAGE,
  compactionEntries,
  inputOf,
  requireModel,
  runCommand,
} from "./pi-provider-sub2api-support.ts";
import {
  COMPLETED,
  assertReplay,
  codexRelay,
  compact,
  detailsOf,
  modelOf,
  openClient,
  typesIn,
} from "./pi-provider-sub2api-compaction-support.ts";

const OPTED_OUT = { native_compaction: false };

const lastTurn = (relay: Relay): string => JSON.stringify(inputOf(relay.turns().at(-1)));

scenario(
  "an opted-out provider leaves /compact and its instructions to Pi without changing the chat API",
  PACKAGE,
  async (context) => {
    const relay = await codexRelay(context, OPTED_OUT);
    const client = openClient(context);
    await client.prompt("Remember BLUE-42.");
    const response = await client.send({ type: "compact", customInstructions: "FOCUS-GUIDANCE" });
    assert.equal(response["success"], true, JSON.stringify(response));

    assert.equal(relay.compactions().length, 0, "no native compaction request");
    const summary = relay.summaries().at(-1) ?? assert.fail("Pi sent no summary request");
    assert.equal(modelOf(summary), "gpt-conv");
    assert.ok(summary.body.includes("BLUE-42"));
    assert.ok(summary.body.includes("FOCUS-GUIDANCE"));
    assert.equal(detailsOf(compactionEntries(context.world).at(-1))["kind"], undefined);
    assert.deepEqual(client.notifications(), [], "Pi used the instructions, so no notice");

    await client.prompt("And now?");
    assert.ok(lastTurn(relay).includes("textual summary"));
    const model = await requireModel(client, "relay", "gpt-conv");
    assert.equal(model["api"], CODEX);
  },
);

scenario(
  "an opted-out provider leaves threshold compaction and overflow recovery to Pi",
  PACKAGE,
  async (context) => {
    const relay = await codexRelay(context, OPTED_OUT);
    context.world.mergeSettings({
      compaction: { enabled: true, keepRecentTokens: 1, reserveTokens: 100_000 },
    });
    const client = openClient(context);
    const reasons = (): readonly unknown[] =>
      client.events.flatMap((event) =>
        event["type"] === "compaction_end" ? [event["reason"]] : [],
      );
    await client.prompt("first");
    // Over the threshold, but inside the relay model's 200,000-token window.
    relay.queueTurns(textReply("pong", { input_tokens: 150_000, output_tokens: 10 }));
    await client.prompt("second");
    assert.deepEqual(reasons(), ["threshold"]);

    relay.queueTurns(
      sse([
        sseEvent({
          type: "error",
          code: "context_length_exceeded",
          message: "Your input exceeds the context window of this model.",
        }),
      ]),
    );
    await client.prompt("third");
    assert.deepEqual(reasons(), ["threshold", "overflow"]);
    assert.equal(relay.compactions().length, 0, "no native compaction request");
    assert.ok(lastTurn(relay).includes("textual summary"), "the retry has the summary");
  },
);

scenario("opting out one provider leaves another one native", PACKAGE, async (context) => {
  const relay = await codexRelay(context);
  const entry = { baseURL: relay.v1, token: "RELAY-TOKEN", api: CODEX };
  context.world.writeAgentFile("sub2api.json", { text: { ...entry, ...OPTED_OUT }, relay: entry });
  const client = openClient(context);
  await client.prompt("hello");
  await compact(client);
  assert.equal(relay.compactions().length, 1);
  assert.equal(relay.summaries().length, 0);
});

scenario(
  "a session that holds a native checkpoint keeps it after its provider opts out",
  PACKAGE,
  async (context) => {
    const relay = await codexRelay(context);
    const session = join(context.world.sessionDir, "opted-out.jsonl");
    const args = ["--session", session, "--provider", "relay", "--model", "gpt-conv", "--approve"];
    const first = context.rpc(args);
    await first.prompt("Remember BLUE-42.");
    await compact(first);
    await first.close();
    context.world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "RELAY-TOKEN", api: CODEX, ...OPTED_OUT },
    });

    const resumed = context.rpc(args);
    await resumed.prompt("New fact GREEN-7.");
    assertReplay(relay.turns().at(-1));
    await compact(resumed);
    assert.equal(relay.summaries().length, 0, "Pi could summarize only the checkpoint's marker");
    const carried = typesIn(relay.compactions().at(-1), "compaction");
    assert.equal(relay.compactions().length, 2);
    assert.equal(carried.at(0)?.["encrypted_content"], "OPAQUE-1");
  },
);

scenario(
  "/openai-compress stays native on an opted-out provider and never reaches Pi's summary",
  PACKAGE,
  async (context) => {
    const relay = await codexRelay(context, OPTED_OUT);
    const client = openClient(context);
    await client.prompt("hello");
    await runCommand(client, "/openai-compress", COMPLETED);
    assert.equal(relay.compactions().length, 1);
    assert.equal(relay.summaries().length, 0, "Pi would summarize with the internal marker");
  },
);
