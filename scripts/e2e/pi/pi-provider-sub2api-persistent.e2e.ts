import assert from "node:assert/strict";

import { isRecord } from "../../release/json.ts";
import { extensionCommands } from "./pi.ts";
import { CODEX, PACKAGE, inputOf, seedDiscovery } from "./pi-provider-sub2api-support.ts";
import { scenario } from "./scenario.ts";
import { bodyOf } from "./servers.ts";
import { toolCallReply } from "./servers-sub2api-replies.ts";
import { inventoryOf, manifestOf, startRelay } from "./servers-sub2api.ts";

const id = "gpt-6.3-astra";
const cycle = "\u001B[Z";
const levels = ["low", "medium", "high", "xhigh", "max"];
const args = ["--provider", "relay", "--model", id, "--thinking", "max", "--approve"];

function assertBudget(context: string, start: number): void {
  assert.equal(context.match(/<persistent_mode>/gu)?.length, 1);
  const deadline = Date.parse(context.match(/The task deadline is (\S+Z)/u)?.[1] ?? "");
  const day = 86_400_000;
  assert.ok(deadline >= start + day && deadline <= Date.now() + day);
}

scenario(
  "Shift+Tab cycles max through Persistent to low, including after cached discovery",
  PACKAGE,
  async ({ server, terminal, world, rpc }) => {
    const relay = await startRelay(server, {
      manifest: manifestOf([
        {
          slug: id,
          supported_reasoning_levels: [...levels, { effort: "persistent" }],
          service_tiers: [{ id: "ultrafast" }],
        },
      ]),
    });
    world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "tok", api: CODEX },
    });
    const client = rpc(args);
    const commands = extensionCommands(await client.send({ type: "get_commands" }));
    assert.ok(!commands.includes("toggle-ultra"));
    assert.ok(commands.includes("toggle-ultrafast"));
    await client.close();
    const term = terminal([...args, "--ultrafast"]);
    await term.waitForText("relay · usage unavailable");
    await term.waitForText(`${id} • max`);
    assert.equal(relay.at("/backend-api/codex/models").length, 1);
    term.send(cycle);
    await term.waitForText(`${id} • [PERSISTENT]`);
    relay.queueTurns(toolCallReply({ name: "read", args: JSON.stringify({ path: "task.txt" }) }));
    const start = Date.now();
    term.send("first task\r");
    await term.waitForText("pong");
    const turn = relay.turns()[0] ?? assert.fail();
    const body = bodyOf(turn);
    assert.ok(isRecord(body["reasoning"]));
    assert.equal(body["reasoning"]["effort"], "disabled");
    assert.equal(body["service_tier"], "ultrafast");
    const context = JSON.stringify(inputOf(turn).filter((item) => item["role"] === "developer"));
    assertBudget(context, start);
    const continuation = relay.turns()[1] ?? assert.fail();
    const continued = inputOf(continuation);
    assert.ok(continued.some((item) => item["type"] === "function_call_output"));
    assert.equal(JSON.stringify(continued.filter((item) => item["role"] === "developer")), context);
    assert.deepEqual(bodyOf(continuation)["reasoning"], body["reasoning"]);
    term.send(cycle);
    await term.waitForText(`${id} • low`);
    term.send("ordinary task\r");
    await relay.waitFor("/v1/responses", 3);
    const ordinary = bodyOf(relay.turns()[2] ?? assert.fail());
    assert.ok(isRecord(ordinary["reasoning"]));
    assert.equal(ordinary["reasoning"]["effort"], "low");
    assert.doesNotMatch(JSON.stringify(ordinary["input"]), /persistent_mode|The task deadline is/u);
  },
);

for (const highest of ["high", "off"]) {
  scenario(
    `a Codex model without max can enter Persistent from ${highest}`,
    PACKAGE,
    async ({ server, terminal, world }) => {
      const slug = "relay-research";
      const efforts = highest === "off" ? ["persistent"] : ["low", "high", "persistent"];
      const relay = await startRelay(server, {
        manifest: manifestOf([{ slug, supported_reasoning_levels: efforts }]),
      });
      world.writeAgentFile("sub2api.json", {
        relay: { baseURL: relay.v1, token: "tok", api: CODEX },
      });
      const term = terminal(["--provider", "relay", "--model", slug, "--thinking", highest]);
      await term.waitForText("relay · usage unavailable");
      term.send(cycle);
      await term.waitForText(`${slug} • [PERSISTENT]`);
      term.send("research task\r");
      await term.waitForText("pong");
      const body = bodyOf(relay.turns()[0] ?? assert.fail());
      assert.ok(isRecord(body["reasoning"]));
      assert.equal(body["reasoning"]["effort"], "disabled");
      assert.match(JSON.stringify(body["input"]), /<persistent_mode>/u);
      term.send(cycle);
      term.send("ordinary task\r");
      await relay.waitFor("/v1/responses", 2);
      const ordinary = bodyOf(relay.turns()[1] ?? assert.fail());
      assert.doesNotMatch(JSON.stringify(ordinary["input"]), /persistent_mode/u);
    },
  );
}

scenario(
  "old caches containing ultra still select Astra and cycle normally without a Persistent grant",
  PACKAGE,
  async ({ server, terminal, world }) => {
    const relay = await startRelay(server, {});
    world.writeAgentFile("sub2api.json", {
      relay: { baseURL: relay.v1, token: "tok", api: CODEX },
    });
    seedDiscovery(world, {
      relay: {
        baseUrl: relay.v1,
        api: CODEX,
        models: [{ id, name: id, reasoning: true, supportedThinkingLevels: [...levels, "ultra"] }],
      },
    });
    const term = terminal(args);
    await term.waitForText("relay · usage unavailable");
    await term.waitForText(`${id} • max`);
    term.send(cycle);
    await term.waitForText(`${id} • minimal`);
    assert.equal(relay.at("/backend-api/codex/models").length, 0);
  },
);

scenario(
  "refresh revokes active Persistent on an auto-routed model even if the inventory still lists it",
  PACKAGE,
  async ({ server, terminal, world }) => {
    const advertised = [...levels, "persistent"];
    const relay = await startRelay(server, {
      inventory: inventoryOf([{ id, supported_reasoning_levels: advertised }]),
      manifest: manifestOf([{ slug: id, supported_reasoning_levels: advertised }]),
    });
    world.writeAgentFile("sub2api.json", { relay: { baseURL: relay.v1, token: "tok" } });
    const term = terminal(args);
    await term.waitForText("relay · usage unavailable");
    term.send(cycle);
    await term.waitForText(`${id} • [PERSISTENT]`);
    relay.route({ manifest: manifestOf([{ slug: id, supported_reasoning_levels: levels }]) });
    const mark = term.mark();
    term.send("/sub2api-refresh\r");
    await term.waitForText("Refreshed discovered models", { mark });
    await term.waitForText(`${id} • max`, { mark });
    term.send("after revoke\r");
    await relay.waitFor("/v1/responses", 1);
    const body = bodyOf(relay.turns()[0] ?? assert.fail());
    assert.ok(isRecord(body["reasoning"]));
    assert.equal(body["reasoning"]["effort"], "max");
    assert.doesNotMatch(JSON.stringify(body["input"]), /persistent_mode/u);
  },
);
