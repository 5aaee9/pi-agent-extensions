// The ways a `pi-ask` form ends without every answer: a skipped question, a cancel
// with a reason, and nobody at the terminal. Also the same form in an RPC client.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  DOWN,
  ENTER,
  ESCAPE,
  FINISHED,
  FORM,
  PACKAGES,
  QUESTION,
  REVIEW,
  askResultDetails,
  askingScript,
  bridgeExtension,
  sentText,
} from "./pi-ask-support.ts";
import type { RpcClient, RpcEvent } from "./pi.ts";
import type { Terminal } from "./pty.ts";
import { scenario } from "./scenario.ts";
import { PROBE_ARGS } from "./world.ts";

const PROMPT = "Ask the questions";
const REASON_SCREEN = "Cancel and tell the agent why";
const COUNTDOWN = "Continuing without an answer in";
const TIMEOUT_SECONDS = 2;
const SHORT_TIMEOUT = {
  schemaVersion: 5,
  behaviour: { questionTimeoutSeconds: TIMEOUT_SECONDS },
  notifications: { enabled: false },
};

async function press(terminal: Terminal, keys: string, expected: string): Promise<void> {
  const mark = terminal.mark();
  terminal.send(keys);
  await terminal.waitForText(expected, { mark });
}

async function nextDialog(client: RpcClient): Promise<RpcEvent> {
  const dialog = await client.next((event) => event["method"] === "select", "a select dialog");
  return dialog;
}

scenario(
  "a skipped question reaches the model as skipped",
  PACKAGES,
  async ({ world, probeServer, terminal }) => {
    const server = await probeServer(askingScript(FORM));
    const session = join(world.root, "skip.jsonl");
    const form = terminal(["--session", session, ...PROBE_ARGS, PROMPT]);
    await form.waitForText(QUESTION);
    await press(form, "s", "→ skipped");
    await press(form, ENTER, FINISHED);
    assert.equal(sentText(server.requests.at(-1), "tool"), "Scope: (skipped by the user)");
    assert.partialDeepStrictEqual(askResultDetails(session), {
      cancelled: false,
      answers: { scope: { skipped: true, values: [] } },
    });
  },
);

scenario(
  "a cancel reason can be put aside, taken up again and sent to the model",
  PACKAGES,
  async ({ probeServer, terminal }) => {
    const server = await probeServer(askingScript(FORM));
    const form = terminal(["--no-session", ...PROBE_ARGS, PROMPT]);
    await form.waitForText(QUESTION);
    await press(form, "c", REASON_SCREEN);
    await press(form, "wrong repo", "wrong repo");
    await press(form, ESCAPE, "All packages");
    await press(form, "c", "wrong repo");
    await press(form, ENTER, FINISHED);
    assert.equal(
      sentText(server.requests.at(-1), "tool"),
      "User cancelled the ask flow: wrong repo",
    );
  },
);

scenario(
  "a reason given on a replayed form reaches the model, a plain cancel does not",
  PACKAGES,
  async ({ probeServer, terminal }) => {
    const server = await probeServer(askingScript(FORM));
    const form = terminal(["--no-session", ...PROBE_ARGS, PROMPT]);
    await form.waitForText(QUESTION);
    await press(form, ESCAPE, FINISHED);
    const before = server.requests.length;
    await press(form, "/ask:replay\r", QUESTION);
    await press(form, ESCAPE, "Ask form cancelled.");
    assert.equal(server.requests.length, before);
    await press(form, "/ask:replay\r", QUESTION);
    await press(form, "c", REASON_SCREEN);
    form.send("not now");
    await press(form, ENTER, FINISHED);
    assert.equal(server.requests.length, before + 1);
    assert.ok(
      sentText(server.requests.at(-1), "user").endsWith("User cancelled the ask flow: not now"),
    );
  },
);

scenario(
  "an untouched form counts down and lets the agent go on, and can still be replayed",
  PACKAGES,
  async ({ world, probeServer, terminal }) => {
    world.writeAgentFile("pi-ask.json", SHORT_TIMEOUT);
    const server = await probeServer(askingScript(FORM));
    const session = join(world.root, "timeout.jsonl");
    const form = terminal(["--session", session, ...PROBE_ARGS, PROMPT]);
    await form.waitForText(COUNTDOWN);
    await form.waitForText(FINISHED);
    assert.match(sentText(server.requests.at(-1), "tool"), /did not answer in time/u);
    assert.partialDeepStrictEqual(askResultDetails(session), { cancelled: true, timedOut: true });
    // A form the user opens has no agent waiting for it, so it never runs out.
    await press(form, "/ask:replay\r", QUESTION);
    const reopened = form.mark();
    await delay(TIMEOUT_SECONDS * 1000 + 500);
    assert.ok(!form.raw().slice(reopened).includes(COUNTDOWN));
    await press(form, "1", REVIEW);
  },
);

scenario(
  "any key stops the countdown for good",
  PACKAGES,
  async ({ world, probeServer, terminal }) => {
    world.writeAgentFile("pi-ask.json", SHORT_TIMEOUT);
    const server = await probeServer(askingScript(FORM));
    const form = terminal(["--no-session", ...PROBE_ARGS, PROMPT]);
    await form.waitForText(COUNTDOWN);
    form.send(DOWN);
    await delay(TIMEOUT_SECONDS * 1000 + 500);
    assert.equal(server.requests.length, 1, "the form must still be open");
    await press(form, "2", REVIEW);
    await press(form, ENTER, FINISHED);
    assert.equal(sentText(server.requests.at(-1), "tool"), "Scope: Changed packages");
  },
);

scenario(
  "an RPC client answers the installed package's question in a dialog",
  PACKAGES,
  async ({ probeServer, rpc }) => {
    const server = await probeServer(askingScript(FORM));
    const client = rpc(["--no-session", ...PROBE_ARGS]);
    const opened = nextDialog(client);
    const settled = client.prompt(PROMPT);
    client.answerDialog(await opened, { value: "2. Changed packages" });
    await settled;
    assert.equal(sentText(server.requests.at(-1), "tool"), "Scope: Changed packages");
    assert.deepEqual(client.extensionErrors(), []);
  },
);

scenario(
  "aborting the turn closes a question an RPC client left open",
  PACKAGES,
  async ({ probeServer, rpc }) => {
    await probeServer(askingScript(FORM));
    const client = rpc(["--no-session", ...PROBE_ARGS]);
    const opened = nextDialog(client);
    const settled = client.prompt(PROMPT);
    await opened;
    const response = await client.send({ type: "abort" });
    assert.equal(response["success"], true, JSON.stringify(response));
    await settled;
    assert.deepEqual(client.extensionErrors(), []);
  },
);

scenario(
  "a bridge extension can answer before the RPC client does",
  PACKAGES,
  async ({ world, probeServer, rpc }) => {
    const server = await probeServer(askingScript(FORM));
    const bridge = bridgeExtension(world.root);
    const client = rpc(["-e", bridge.path, "--no-session", ...PROBE_ARGS], {
      env: { ...bridge.env, ASK_BRIDGE_ANSWER: "changed" },
    });
    await client.prompt(PROMPT);
    assert.equal(sentText(server.requests.at(-1), "tool"), "Scope: Changed packages");
  },
);
