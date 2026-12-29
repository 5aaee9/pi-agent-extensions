// The tool in Pi's RPC mode, with this test as the client that answers its dialogs.
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { type DialogResponder, record, runAskTool } from "./host-plane.ts";

const options = [
  { value: "fast", label: "Fast", recommended: true, description: "Least work" },
  { value: "safe", label: "Safe" },
];
const single = { id: "goal", label: "Goal", prompt: "Which goal?", options };
const multi = { id: "checks", label: "Checks", prompt: "Which checks?", type: "multi", options };

/** Replies with the entry starting with each text in turn; `undefined` closes the dialog. */
function picks(...starts: Array<string | undefined>): DialogResponder {
  return (request, index) => {
    const start = starts[index];
    if (start === undefined) return { cancelled: true };
    if (!Array.isArray(request.options)) return { value: start };
    const entry = request.options.map(String).find((option) => option.startsWith(start));
    return { value: entry ?? start };
  };
}

async function ask(questions: unknown[], respond: DialogResponder, config?: object) {
  const run = await runAskTool([{ title: "Plan", questions }], {
    respond,
    config: config && { behaviour: config },
  });
  const end = run.events.find((event) => event.type === "tool_execution_end");
  expect(end?.isError).toBe(false);
  const result = record(end?.result);
  const [content] = result.content as Array<{ text: string }>;
  return { details: record(result.details), dialogs: run.dialogs, text: content?.text };
}

describe("asking through RPC dialogs", () => {
  it("asks one question after another and returns the picked, typed and skipped answers", async () => {
    const run = await ask(
      [single, { ...single, id: "name", label: "Name" }, { ...single, id: "last", label: "Last" }],
      picks("2. Safe", "Type your own", "my own words", "Skip"),
    );
    expect(run.text).toBe("Goal: Safe\nName: my own words\nLast: (skipped by the user)");
    expect(run.details).toMatchObject({
      cancelled: false,
      answers: { goal: { values: ["safe"], indices: [2] }, name: { customText: "my own words" } },
    });
    expect(run.dialogs[0]).toMatchObject({
      method: "select",
      title: "Plan · Goal (1/3)\nWhich goal?",
      options: [
        "1. Fast (recommended) — Least work",
        "2. Safe",
        "Type your own answer",
        "Skip this question",
        "Cancel and tell the agent why",
      ],
    });
    expect(run.dialogs[0]).not.toHaveProperty("timeout");
  });

  it("collects several choices and a typed one until the user is done", async () => {
    const run = await ask(
      [multi],
      picks("2. [ ]", "1. [ ]", "1. [x]", "Type your own", "lint", "Done (2 selected)"),
    );
    expect(run.text).toBe("Checks: Safe, lint");
  });

  it("treats a closed dialog as a cancel and passes a reason on", async () => {
    const closed = await ask([single, multi], picks(undefined));
    expect(closed.dialogs).toHaveLength(1);
    expect(closed.text).toBe("User cancelled the ask flow");

    const explained = await ask([single], picks("Cancel", "Wrong branch"));
    expect(explained.text).toBe("User cancelled the ask flow: Wrong branch");
    expect(explained.details).toMatchObject({ cancelled: true, cancelReason: "Wrong branch" });
  });

  it("returns to the choices when the text dialog is closed", async () => {
    const run = await ask([single], picks("Type your own", undefined, "1. Fast"));
    expect(run.text).toBe("Goal: Fast");
  });

  it("goes on without an answer when the client never responds", async () => {
    const run = await ask([single], () => undefined, { questionTimeoutSeconds: 1 });
    expect(run.dialogs[0]).not.toHaveProperty("timeout");
    expect(run.details).toMatchObject({ cancelled: true, timedOut: true, answers: {} });
    expect(run.text).toContain("did not answer in time");
  });

  it("reports a plain user cancel when the client closes before the timeout", async () => {
    const run = await ask([single], picks(undefined), { questionTimeoutSeconds: 1 });
    expect(run.details).toMatchObject({ cancelled: true, answers: {} });
    expect(run.details.timedOut).toBeUndefined();
    expect(run.text).toBe("User cancelled the ask flow");
  });

  it("waits for a required question, and after the first response", async () => {
    const config = { questionTimeoutSeconds: 1 };
    const required = await ask(
      [{ ...single, required: true }],
      async (request, index) => {
        await delay(1200);
        return picks("1. Fast")(request, index);
      },
      config,
    );
    expect(required.dialogs[0]).not.toHaveProperty("timeout");
    expect(required.details).toMatchObject({
      cancelled: false,
      answers: { goal: { values: ["fast"] } },
    });

    const present = await ask(
      [single, multi],
      async (request, index) => {
        if (index === 1) await delay(1200);
        return picks("1. Fast", "2. [ ]", "Done (1 selected)")(request, index);
      },
      config,
    );
    expect(present.dialogs[1]).not.toHaveProperty("timeout");
    expect(present.details).toMatchObject({
      cancelled: false,
      answers: { goal: { values: ["fast"] }, checks: { values: ["safe"] } },
    });
  });
});
