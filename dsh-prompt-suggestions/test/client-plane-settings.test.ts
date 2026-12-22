import { chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { copy, createClientPlaneHarness, ROW } from "./client-plane-support.ts";
import { openSettingsSheet } from "./web-plane.ts";

const harness = createClientPlaneHarness();

describe("settings.general.item in the live General tab", () => {
  it("renders this package's row through the host's slot and Switch primitive", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.newPage();
    await openSettingsSheet(page, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(page);
    const row = await harness.readRow(page);
    expect(row.rows).toBe(1);
    expect(row.title).toBe(copy.label);
    expect(row.description).toBe(copy.description);
    expect(row.hint).toBe(copy.hint);
    expect(row.switchChecked).toBe("true");
    expect(row.switchDisabled).toBe(false);
    expect(row.switchLabel).toBe(copy.switch);
    // The host renders its own Switch and really styles it: the primitive's CSS
    // module class and this package's injected sheet both reach the live DOM.
    expect(row.switchClass).toMatch(/_switch(?:\s|$)/u);
    expect(row.styleLength).toBeGreaterThan(0);
    await harness.closePages();
  }, 120_000);

  it("writes through the settings service immediately and persists for a new page", async () => {
    await harness.ensureSwitch(true);
    const first = await harness.newPage();
    await openSettingsSheet(first, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(first);
    expect(await harness.toggleAndSettle(first)).toBe(copy.saved);
    expect((await harness.readRow(first)).tone).toBe("success");

    const second = await harness.newPage();
    await openSettingsSheet(second, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(second);
    const row = await harness.readRow(second);
    expect(row.switchChecked).toBe("false");
    expect(row.hint).toBe(copy.disabledHint);
    await harness.closePages();
  }, 180_000);

  it("saves another model for suggestions and asks that model after the next reply", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.newPage();
    await openSettingsSheet(page, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(page);
    const picker = page.locator(`${ROW} select`);
    expect(await picker.inputValue()).toBe("");
    await picker.selectOption({ label: "Small model" });
    await expect
      .poll(async () => (await harness.readRow(page)).status, { timeout: 10_000 })
      .toBe(copy.saved);

    const session = await harness.freshSession();
    await harness.turnWithSuggestion(session);
    expect(harness.script.mains.at(-1)!.request.body["model"]).toBe("local-model");
    expect(harness.script.suggestions.at(-1)!.request.body["model"]).toBe("small-model");

    const reader = await harness.newPage();
    await openSettingsSheet(reader, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(reader);
    await expect
      .poll(async () => await reader.locator(`${ROW} select`).inputValue(), { timeout: 10_000 })
      .toBe("local/small-model");
    await reader.locator(`${ROW} select`).selectOption({ label: copy.sameModel });
    await expect
      .poll(async () => (await harness.readRow(reader)).status, { timeout: 10_000 })
      .toBe(copy.saved);
    await harness.closePages();
  }, 180_000);

  it("reloads the accepted value after a revision conflict before writing again", async () => {
    await harness.ensureSwitch(true);
    const stale = await harness.newPage();
    await openSettingsSheet(stale, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(stale);
    const winner = await harness.newPage();
    await openSettingsSheet(winner, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(winner);
    expect(await harness.toggleAndSettle(winner)).toBe(copy.saved);

    // The stale page still holds the old revision; the real settings service
    // refuses its write and the row reloads what the winner stored.
    expect(await harness.toggleAndSettle(stale)).toBe(copy.conflict);
    const row = await harness.readRow(stale);
    expect(row.switchChecked).toBe("false");
    expect(row.tone).toBe("error");
    // The reload carried the winner's revision, so the next write is accepted
    // instead of conflicting again.
    expect(row.switchDisabled).toBe(false);
    expect(await harness.toggleAndSettle(stale)).toBe(copy.saved);
    expect((await harness.readRow(stale)).switchChecked).toBe("true");
    await harness.closePages();
  }, 180_000);

  it("restores the saved value when the real write fails", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.newPage();
    await openSettingsSheet(page, harness.live().plane.pageUrl, ROW);
    await harness.rowSettled(page);
    // Make the profile directory unwritable so the host's own atomic write of the
    // profile patch fails for real.
    const profile = join(harness.live().plane.home, "profiles", "web");
    chmodSync(profile, 0o555);
    let status: string;
    try {
      status = await harness.toggleAndSettle(page);
    } finally {
      chmodSync(profile, 0o755);
    }
    expect(status).not.toBe(copy.saved);
    expect(status.length).toBeGreaterThan(0);
    const row = await harness.readRow(page);
    expect(row.tone).toBe("error");
    expect(row.switchChecked).toBe("true");
    // The switch stays usable: the next write goes through.
    expect(row.switchDisabled).toBe(false);
    expect(await harness.toggleAndSettle(page)).toBe(copy.saved);
    expect((await harness.readRow(page)).switchChecked).toBe("false");
    await harness.closePages();
  }, 180_000);
});
