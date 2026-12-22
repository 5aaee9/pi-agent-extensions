import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { summaryChoice } from "../settings.ts";
import { createRealPlane, type RealPlane, type RealSession } from "./real-plane.ts";

const SUMMARY_MODEL = "probe/vendor/summary-model";
/** The idle-input path stays out of the way, so the real turn boundary compacts. */
const ACROSS = { tokens: 250_000, replyTokens: 350_000 } as const;

let plane: RealPlane;

beforeEach(async () => {
  plane = await createRealPlane();
});

afterEach(async () => {
  await plane.close();
});

/** The model and reasoning effort of every summary request, in order. */
function summaries(): Array<{ model: unknown; effort: unknown }> {
  return plane.server.requests
    .filter((request) => request.summary)
    .map((request) => {
      const body = JSON.parse(request.body) as Record<string, unknown>;
      return { model: body.model, effort: body.reasoning_effort };
    });
}

const warnings = (real: RealSession): string[] =>
  real.notifications.filter((entry) => entry.type === "warning").map((entry) => entry.message);

const compactions = (real: RealSession): number =>
  real.session.sessionManager.getBranch().filter((entry) => entry.type === "compaction").length;

describe("the configured summary model", () => {
  it("writes the summary at a turn boundary while turns stay on the session model", async () => {
    await plane.writeGlobalSettings({
      piAutocompact: {
        globalLimit: 300_000,
        summaryModel: SUMMARY_MODEL,
        summaryThinkingLevel: "low",
      },
    });
    const real = await plane.startSession(ACROSS);

    expect(await real.turn()).toHaveLength(1);

    expect(summaries()).toEqual([{ model: "vendor/summary-model", effort: "low" }]);
    const turn = plane.server.requests.find((request) => !request.summary);
    expect(JSON.parse(turn?.body ?? "{}")).toMatchObject({ model: "compact-model" });
    expect(warnings(real)).toEqual([]);
  });

  it("writes the summary of a compaction Pi runs, keeping /compact instructions", async () => {
    await plane.writeGlobalSettings({ piAutocompact: { summaryModel: SUMMARY_MODEL } });
    const real = await plane.startSession({ tokens: 100_000 });

    await real.session.compact("Keep the FOCUS-MARKER");

    expect(summaries().map(({ model }) => model)).toEqual(["vendor/summary-model"]);
    expect(plane.server.requests.at(-1)?.body).toContain("FOCUS-MARKER");
    expect(compactions(real)).toBe(1);
  });

  it("falls back to the session model with a warning when a boundary summary fails", async () => {
    await plane.writeGlobalSettings({
      piAutocompact: { globalLimit: 300_000, summaryModel: SUMMARY_MODEL },
    });
    const real = await plane.startSession(ACROSS);
    plane.server.failNextSummary = true;

    expect(await real.turn()).toHaveLength(1);

    expect(summaries().map(({ model }) => model)).toEqual([
      "vendor/summary-model",
      "compact-model",
    ]);
    expect(warnings(real)).toEqual([expect.stringContaining(SUMMARY_MODEL)]);
  });

  it("falls back for a compaction Pi runs when the model does not exist", async () => {
    await plane.writeGlobalSettings({ piAutocompact: { summaryModel: "probe/gone" } });
    const real = await plane.startSession({ tokens: 100_000 });

    await real.session.compact();

    expect(summaries().map(({ model }) => model)).toEqual(["compact-model"]);
    expect(warnings(real)).toEqual([expect.stringContaining("model not found")]);
    expect(compactions(real)).toBe(1);
  });

  it("sends no second summary when the user cancels", async () => {
    await plane.writeGlobalSettings({ piAutocompact: { summaryModel: SUMMARY_MODEL } });
    const real = await plane.startSession({ tokens: 100_000 });
    const release = plane.server.hold();

    const compacting = real.session.compact().catch((error: unknown) => error);
    try {
      await plane.server.waitForRequests(1);
      real.session.abortCompaction();
      expect(await compacting).toMatchObject({ message: "Compaction cancelled" });
    } finally {
      release();
    }

    expect(summaries().map(({ model }) => model)).toEqual(["vendor/summary-model"]);
    expect(compactions(real)).toBe(0);
    expect(warnings(real)).toEqual([]);
  });

  it("is named in the /autocompact status", async () => {
    await plane.writeGlobalSettings({ piAutocompact: { summaryModel: SUMMARY_MODEL } });
    const real = await plane.startSession({ tokens: 1000 });
    await real.command("");
    expect(real.notifications.at(-1)?.message).toContain(`Summaries: ${SUMMARY_MODEL}.`);
  });

  it.each([
    [{ summaryModel: "no-provider" }, "summaryModel"],
    [{ summaryModel: "provider/" }, "summaryModel"],
    [{ summaryThinkingLevel: "extreme" }, "summaryThinkingLevel"],
  ])("rejects %j", (piAutocompact, field) => {
    expect(() => summaryChoice({ piAutocompact })).toThrow(field);
  });
});
