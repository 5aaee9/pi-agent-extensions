import { describe, expect, it } from "vitest";

import { copy, createClientPlaneHarness, EDITOR, SUGGESTION } from "./client-plane-support.ts";

const harness = createClientPlaneHarness();

describe("conversation.input.overlay in a live session", () => {
  it("mounts inside the host composer and paints nothing before a reply", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    const composer = await harness.readComposer(page);
    expect(composer.anchors).toBe(1);
    expect(composer.anchorLabel).toBe(copy.label);
    expect(composer.anchorHidden).toBe(true);
    expect(composer.anchorAriaHidden).toBe("true");
    expect(composer.cardFound).toBe(true);
    expect(composer.editorEditable).toBe("true");
    expect(composer.placeholderText.length).toBeGreaterThan(0);
    expect(composer.placeholderVisibility).toBe("visible");
    expect(composer.ghostVisible).toBe(false);
    // Tab and Escape act only on a visible suggestion.
    await page.locator(EDITOR).first().click({ timeout: 10_000 });
    await page.keyboard.press("Escape");
    expect((await harness.readComposer(page)).draft).toBe("");
    await harness.closePages();
  }, 180_000);

  it("paints the suggestion from a real completed turn over the native placeholder", async () => {
    await harness.ensureSwitch(true);
    const before = harness.script.suggestions.length;
    const page = await harness.freshSession();
    await harness.turnWithSuggestion(page);
    const composer = await harness.readComposer(page);
    expect(composer.placeholderVisibility).toBe("hidden");
    expect(composer.draft).toBe("");
    // Exactly one auxiliary request reached the model, tool-free, at low effort.
    expect(harness.script.suggestions.length).toBe(before + 1);
    const request = harness.script.suggestions.at(-1)!.request.body;
    expect(request["tools"]).toBeUndefined();
    expect(request["reasoning_effort"]).toBe("low");
    await harness.closePages();
  }, 180_000);

  it.each(["Tab", "ArrowRight"])(
    "inserts the suggestion into the draft on %s without sending",
    async (key) => {
      await harness.ensureSwitch(true);
      const page = await harness.freshSession();
      await harness.turnWithSuggestion(page);
      const mains = harness.script.mains.length;
      await page.locator(EDITOR).first().focus();
      await page.keyboard.press(key);
      await expect
        .poll(async () => (await harness.readComposer(page)).draft, { timeout: 5_000 })
        .toBe(SUGGESTION);
      const composer = await harness.readComposer(page);
      expect(composer.ghostVisible).toBe(false);
      // Acceptance fills the draft; it never submits it.
      await harness.holdsFor(
        page,
        (current) => current.draft === SUGGESTION && harness.script.mains.length === mains,
        "the accepted draft staying unsent",
        1_000,
      );
      await harness.closePages();
    },
    180_000,
  );

  it("dismisses on Escape without inserting", async () => {
    await harness.ensureSwitch(true);
    const page = await harness.freshSession();
    await harness.turnWithSuggestion(page);
    await page.locator(EDITOR).first().focus();
    await page.keyboard.press("Escape");
    await expect
      .poll(async () => (await harness.readComposer(page)).ghostVisible, { timeout: 5_000 })
      .toBe(false);
    const composer = await harness.readComposer(page);
    expect(composer.draft).toBe("");
    expect(composer.placeholderVisibility).toBe("visible");
    // A dismissed suggestion does not come back for the same reply.
    await page.keyboard.press("Tab");
    expect((await harness.readComposer(page)).draft).toBe("");
    await harness.closePages();
  }, 180_000);
});
