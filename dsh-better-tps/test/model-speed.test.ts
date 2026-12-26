import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Locator, Page } from "playwright";
import { describe, expect, it } from "vitest";

import type { RequestRecord } from "../index.ts";
import { CONTROL, send, until, useClientPlane } from "./client-support.ts";
import { finish, stream } from "./replies.ts";

const DAY = 24 * 60 * 60 * 1000;

function request(provider: string, model: string, figures: Partial<RequestRecord>): RequestRecord {
  return {
    provider,
    model,
    startedAt: Date.now(),
    outcome: "completed",
    burst: false,
    burstReason: null,
    rateBasis: "sustained",
    ttftMs: 500,
    ttftTextMs: 500,
    elapsedMs: 3000,
    thinkingMs: 0,
    outputMs: 2500,
    generationMs: 2500,
    generatedTokens: 250,
    tps: null,
    activeTps: null,
    outputTps: figures.tps ?? null,
    thinkingTps: null,
    endToEndTps: null,
    stallRatio: null,
    throughputTps: null,
    thinking: "none",
    estimated: false,
    inputTokens: 1000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 250,
    visibleTokens: 250,
    thinkingTokens: 0,
    fragments: 50,
    stalls: 0,
    stallMs: 0,
    ...figures,
  };
}

/** An entry in the shape written before the sustained basis. */
function legacyRequest(
  provider: string,
  model: string,
  figures: { readonly burst: string | null; readonly tps: number | null; readonly ttftMs: number },
): Record<string, unknown> {
  return {
    provider,
    model,
    startedAt: Date.now(),
    outcome: "completed",
    burst: figures.burst,
    ttftMs: figures.ttftMs,
    ttftTextMs: figures.ttftMs,
    elapsedMs: 3000,
    thinkingMs: 0,
    outputMs: 2500,
    tps: figures.tps,
    outputTps: figures.tps,
    thinkingTps: null,
    throughputTps: null,
    thinking: "none",
    estimated: false,
    inputTokens: 1000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 250,
    visibleTokens: 250,
    thinkingTokens: 0,
    fragments: 50,
    stalls: 0,
    stallMs: 0,
  };
}

const times = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index));

/** Writes the documents earlier sessions would have left, in the plugin's stored format. */
function storeSessions(home: string, sessions: Readonly<Record<string, readonly unknown[]>>): void {
  const directory = join(home, "storages", "better_tps", "sessions");
  mkdirSync(directory, { recursive: true });
  for (const [id, requests] of Object.entries(sessions)) {
    const turn = { turn: 1, startedAt: 0, elapsedMs: 1, completed: true, requests };
    writeFileSync(
      join(directory, `${id}.json`),
      `${JSON.stringify({ version: 1, record: { turns: [turn] } })}\n`,
    );
  }
}

const plane = useClientPlane((home) => {
  const now = Date.now();
  storeSessions(home, {
    // The same model in two sessions: 80 to 99 tokens per second yesterday, 101 to 120 today.
    first: times(20, (index) =>
      request("local", "local-model", { tps: 80 + index, startedAt: now - DAY, stalls: index % 2 }),
    ),
    second: [
      ...times(20, (index) => request("local", "local-model", { tps: 101 + index })),
      ...times(30, () => request("local", "local-model", { tps: 1, outcome: "aborted" })),
    ],
    relay: times(12, () => request("relay", "local-model", { tps: 60, ttftMs: 200 })),
    bursty: times(12, () =>
      request("local", "bursty", { burst: true, burstReason: "few-batches", ttftMs: 900 }),
    ),
    rare: times(3, () => request("local", "rare", { tps: 300 })),
    old: times(15, () => request("local", "old", { tps: 200, startedAt: now - 60 * DAY })),
    legacy: times(5, () =>
      legacyRequest("local", "legacy", { burst: null, tps: 300, ttftMs: 500 }),
    ),
    legacyCluster: times(2, () =>
      legacyRequest("local", "legacyCluster", { burst: "cluster", tps: null, ttftMs: 500 }),
    ),
  });
});

const reply = async (exchange: Parameters<typeof finish>[0]): Promise<void> => {
  await stream(exchange, "content", 20, 5, 100);
  finish(exchange, 100);
};

async function openPage(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Model speed" }).click();
  return page.locator(".better-tps-page");
}

/** What each listed model shows, in order, on one line. */
const listed = (section: Locator, list: "ol" | "ul"): Promise<string[]> =>
  section
    .locator(`${list} > li`)
    .evaluateAll((items) =>
      items.map((item) => (item as HTMLElement).innerText.replaceAll(/\s+/g, " ")),
    );

describe("model speed page", () => {
  it("ranks models over all sessions and says why others are missing", async () => {
    const page = await plane().openSession();
    const section = await openPage(page);
    await section.locator("ol > li").first().waitFor();
    expect(await listed(section, "ol")).toEqual([
      "local-model local 100.0 tok/s First token 0.5s 40 requests Details",
      "local-model relay 60.0 tok/s First token 0.2s 12 requests Details",
    ]);
    expect(await listed(section, "ul")).toEqual([
      "bursty local Replies arrive in one piece, so speed cannot be measured",
      "legacy local 0 of the 10 requests needed",
      "rare local 3 of the 10 requests needed",
      "legacyCluster local Replies arrive in one piece, so speed cannot be measured",
    ]);

    await section.getByRole("button", { name: "First token" }).click();
    expect(await listed(section, "ol")).toEqual([
      "local-model relay 0.2s Output speed 60.0 tok/s 12 requests Details",
      "local-model local 0.5s Output speed 100.0 tok/s 40 requests Details",
      "bursty local 0.9s 12 requests Details",
    ]);
    expect(await listed(section, "ul")).toEqual([
      "legacy local 5 of the 10 requests needed",
      "rare local 3 of the 10 requests needed",
      "legacyCluster local 2 of the 10 requests needed",
    ]);

    await section.getByRole("button", { name: "Output speed" }).click();
    await section.getByLabel("Period").selectOption({ label: "All time" });
    await section.locator('[data-model="local/old"]').waitFor();
    expect((await listed(section, "ol"))[0]).toContain("old local 200.0 tok/s");
  }, 120_000);

  it("shows a model's days and fits a phone", async () => {
    const page = await plane().openSession();
    const section = await openPage(page);
    await page.setViewportSize({ width: 390, height: 800 });
    const row = section.locator('[data-model="local/local-model"]');
    await row.getByRole("button", { name: "Details" }).click();
    const details = await row.locator(".better-tps-details").innerText();
    expect(details).toMatch(/Pauses while streaming\s+2.5 per 10 requests/);
    expect(details).toMatch(/Last used\s+today/);

    const reading = row.locator("figcaption span");
    expect(await reading.innerText()).toMatch(/· 110\.5 tok\/s$/);
    // Yesterday is the 29th of the 30 days on the axis.
    const plot = row.locator(".better-tps-plot");
    const box = await plot.boundingBox();
    if (box === null) throw new Error("the chart is not visible");
    await plot.hover({ position: { x: (box.width * 28) / 29, y: 20 } });
    expect(await reading.innerText()).toMatch(/· 89\.5 tok\/s$/);

    const overflow = await section.evaluate((element) => {
      const { right } = element.getBoundingClientRect();
      return [...element.querySelectorAll("*")].filter(
        (child) => child.getBoundingClientRect().right > Math.min(right, innerWidth) + 1,
      ).length;
    });
    expect(overflow).toBe(0);
  }, 120_000);

  it("offers a retry when the records cannot be read", async () => {
    const page = await plane().openSession();
    await page.route("**/api/better-tps/compare", (route) => route.abort());
    const section = await openPage(page);
    await section.getByRole("alert").waitFor();
    await page.unroute("**/api/better-tps/compare");
    await section.getByRole("button", { name: "Try again" }).click();
    await section.locator("ol > li").first().waitFor();
    expect(await section.getByRole("alert").count()).toBe(0);
  }, 120_000);
});

describe("speed dialog", () => {
  it("compares the session with the model's last 30 days and leads to the page", async () => {
    const page = await plane().openSession(reply);
    await send(page, "Hello");
    await until(page, /^completed/);
    await page.locator(`${CONTROL} button`).click();
    const dialog = page.getByRole("dialog", { name: "Speed and latency" });
    const usual = await dialog.locator(".better-tps-usual").innerText();
    // About 50 tokens per second against a usual 100.
    expect(usual).toMatch(/Usual, last 30 days \d+\.\d tok\/s\s+[45]\d% slower in this session/);
    await dialog.getByRole("button", { name: "Compare all models" }).click();
    await dialog.waitFor({ state: "detached" });
    await page.locator(".better-tps-page ol > li").first().waitFor();
  }, 120_000);
});
