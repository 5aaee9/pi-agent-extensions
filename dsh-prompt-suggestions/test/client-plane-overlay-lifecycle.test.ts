import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  copy,
  createClientPlaneHarness,
  EDITOR,
  reply,
  ROW,
  SUGGESTION,
} from "./client-plane-support.ts";

const harness = createClientPlaneHarness();

describe("conversation.input.overlay lifecycle in a live session", () => {
  it("hides while typing and shows the fetched suggestion again once the draft is cleared", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    await harness.turnWithSuggestion(page);
    const suggestions = harness.script.suggestions.length;
    await page.locator(EDITOR).first().focus();
    await page.keyboard.type("x");
    await expect
      .poll(async () => (await harness.readComposer(page)).ghostVisible, { timeout: 5_000 })
      .toBe(false);
    await page.keyboard.press("Backspace");
    await expect
      .poll(async () => (await harness.readComposer(page)).ghostText, { timeout: 5_000 })
      .toBe(SUGGESTION);
    // The ghost came back from the already-fetched answer, not a new model call.
    expect(harness.script.suggestions.length).toBe(suggestions);
    await harness.closePages();
  }, 180_000);

  it("does not paint while the draft carries an attachment", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    await harness.turnWithSuggestion(page);
    const attachment = join(harness.live().plane.addWorkspace("attachments"), "notes.txt");
    writeFileSync(attachment, "release notes\n");
    // Attach through the composer's own file input, as the host's picker does.
    await page.locator('input[type="file"]').first().setInputFiles(attachment);
    await expect
      .poll(async () => await page.locator("[data-composer-card]").first().textContent(), {
        timeout: 10_000,
      })
      .toContain("notes.txt");
    await expect
      .poll(async () => (await harness.readComposer(page)).ghostVisible, { timeout: 10_000 })
      .toBe(false);
    expect((await harness.readComposer(page)).draft).toBe("");
    await page.locator(EDITOR).first().focus();
    await page.keyboard.press("Tab");
    expect((await harness.readComposer(page)).draft).not.toContain(SUGGESTION);
    await harness.closePages();
  }, 180_000);

  it("does not paint while a turn is running and clears the old suggestion", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    await harness.turnWithSuggestion(page);
    harness.script.holdMain = true;
    try {
      const mains = harness.script.mains.length;
      await harness.sendPrompt(page, "Now add a test");
      await expect
        .poll(() => harness.script.mains.length, { timeout: 15_000 })
        .toBeGreaterThan(mains);
      await harness.ghostStaysHidden(page);
    } finally {
      harness.script.holdMain = false;
      for (const exchange of harness.script.held.splice(0)) reply(exchange, "Done.");
    }
    // Once the turn completes the next suggestion paints again.
    await expect
      .poll(async () => (await harness.readComposer(page)).ghostText, { timeout: 30_000 })
      .toBe(SUGGESTION);
    await harness.closePages();
  }, 180_000);

  it("aborts the pending query when the overlay unmounts, cancelling the model call", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    harness.script.holdSuggestion = true;
    try {
      const suggestions = harness.script.suggestions.length;
      // The overlay's query for the finished turn, which the host parks while the
      // held generation is pending.
      const query = page.waitForRequest(
        (request) =>
          request.postData()?.includes("prompt-suggestions/suggest") === true &&
          harness.script.suggestions.length > suggestions,
        { timeout: 30_000 },
      );
      await harness.sendPrompt(page, "Fix the login redirect");
      await expect
        .poll(() => harness.script.suggestions.length, { timeout: 30_000 })
        .toBeGreaterThan(suggestions);
      const pending = harness.script.suggestions.at(-1)!;
      await query;
      // Leaving the session unmounts the overlay; its in-flight query aborts, the
      // host cancels the generation, and the real client hangs up on the model.
      await page.getByRole("button", { name: "New session" }).first().click({ timeout: 10_000 });
      await Promise.race([
        pending.closed,
        new Promise((_resolve, reject) =>
          setTimeout(() => reject(new Error("the model call was never cancelled")), 20_000),
        ),
      ]);
    } finally {
      harness.script.holdSuggestion = false;
      for (const exchange of harness.script.held.splice(0)) exchange.end();
    }
  }, 180_000);

  it("hides immediately when the settings switch turns off", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    await harness.turnWithSuggestion(page);
    await page.getByRole("button", { name: "Account menu" }).click({ timeout: 10_000 });
    await page.getByRole("menuitem", { name: "Settings" }).first().click({ timeout: 8_000 });
    await page.locator(ROW).waitFor({ state: "visible", timeout: 15_000 });
    await harness.rowSettled(page);
    expect(await harness.toggleAndSettle(page)).toBe(copy.saved);
    await page.keyboard.press("Escape");
    await page.locator(ROW).waitFor({ state: "detached", timeout: 10_000 });
    expect((await harness.readComposer(page)).ghostVisible).toBe(false);
    expect((await harness.readComposer(page)).placeholderVisibility).toBe("visible");
    await harness.closePages();
  }, 180_000);
});
