import { chmodSync } from "node:fs";
import { dirname } from "node:path";
import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  catalog,
  checkedState,
  closeAll,
  freshPages,
  HOOK_TIMEOUT,
  packageDir,
  providerEntries,
  saveOf,
  settledStatus,
  TEST_TIMEOUT,
  toggle,
  triggersOf,
} from "./client-plane-support.ts";
import { MODEL_API_KEY, MODEL_API_KEY_ENV, startModelServer } from "./model-server.ts";
import type { ModelServer } from "./model-server.ts";
import { assertFreshBuild, launchBrowser, openWebPlane, type WebPlane } from "./web-plane.ts";

beforeAll(() => {
  assertFreshBuild(packageDir);
});

describe("thread summary row with the host model catalog", { timeout: TEST_TIMEOUT }, () => {
  let server: ModelServer | undefined;
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  const open = freshPages(() => ({ browser: browser!, plane: plane! }));

  beforeAll(async () => {
    server = await startModelServer();
    plane = await openWebPlane([packageDir], {
      patch: [{ id: "llm-pi-ai", config: { providers: catalog(server.baseURL) } }],
      env: { [MODEL_API_KEY_ENV]: MODEL_API_KEY },
    });
    browser = await launchBrowser();
  }, 240_000);

  afterAll(() => closeAll(browser, plane, server), HOOK_TIMEOUT);

  it("fills the pickers from the live model catalog", async () => {
    const page = await open();
    const triggers = triggersOf(page);
    expect(await triggers.count()).toBe(2);
    const provider = (await triggers.nth(0).textContent())?.trim() ?? "";
    expect(["Local Summary Endpoint", "Second Endpoint"]).toContain(provider);
    expect((await triggers.nth(1).textContent())?.trim()).not.toBe("");
    const entries = await providerEntries(page);
    expect(entries).toEqual(expect.arrayContaining(["Local Summary Endpoint", "Second Endpoint"]));
    await page.keyboard.press("Escape");
  }, 45_000);

  it("switches provider models and reads the saved route back in a fresh page", async () => {
    const page = await open();
    const current = (await triggersOf(page).nth(0).textContent())?.trim();
    const target = current === "Second Endpoint" ? "Local Summary Endpoint" : "Second Endpoint";
    const firstModel = target === "Second Endpoint" ? "Second Model A" : "Local Summary Model";
    await providerEntries(page);
    await page.locator(".dsh-summary-menu").first().getByText(target, { exact: true }).click();
    // Changing provider selects that provider's first model.
    await expect(triggersOf(page).nth(0).textContent()).resolves.toContain(target);
    await expect(triggersOf(page).nth(1).textContent()).resolves.toContain(firstModel);
    if ((await checkedState(page)) === "false") await toggle(page);
    await saveOf(page).click({ timeout: 8_000 });
    await expect(settledStatus(page)).resolves.toEqual({ text: "Saved", tone: "success" });

    const fresh = await open();
    expect((await triggersOf(fresh).nth(0).textContent())?.trim()).toBe(target);
    expect((await triggersOf(fresh).nth(1).textContent())?.trim()).toBe(firstModel);
    expect(await checkedState(fresh)).toBe("true");
  }, 120_000);

  it("saves title rules and the length limit, and refuses a length out of range", async () => {
    const page = await open();
    const rules = page.getByLabel("Title rules (optional)");
    const limit = page.getByLabel("Longest title (characters)");
    expect(await rules.inputValue()).toBe("");
    expect(await limit.inputValue()).toBe("36");
    await rules.fill("Start with the module name");
    await limit.fill("81");
    await saveOf(page).click({ timeout: 8_000 });
    await expect(settledStatus(page)).resolves.toEqual({
      text: "Enter a whole number from 8 to 80",
      tone: "error",
    });
    await limit.fill("24");
    await saveOf(page).click({ timeout: 8_000 });
    await expect(settledStatus(page)).resolves.toEqual({ text: "Saved", tone: "success" });

    const fresh = await open();
    expect(await fresh.getByLabel("Title rules (optional)").inputValue()).toBe(
      "Start with the module name",
    );
    expect(await fresh.getByLabel("Longest title (characters)").inputValue()).toBe("24");
  }, 60_000);

  it("writes once when Save is pressed twice while the first write is pending", async () => {
    const page = await open();
    await toggle(page);
    // A second write would carry the now-stale revision and be refused as a conflict.
    await saveOf(page).dblclick({ timeout: 8_000 });
    await expect(settledStatus(page)).resolves.toEqual({ text: "Saved", tone: "success" });
  }, 60_000);

  it("reports a real settings conflict, reloads the other page's value and saves again", async () => {
    const page = await open();
    const other = await open();
    const otherValue = await toggle(other);
    await saveOf(other).click({ timeout: 8_000 });
    await expect(settledStatus(other)).resolves.toEqual({ text: "Saved", tone: "success" });

    // `page` still holds the revision it loaded with.
    await toggle(page);
    await saveOf(page).click({ timeout: 8_000 });
    const conflict = await settledStatus(page);
    expect(conflict.text).toBe(
      "Settings changed elsewhere. Review the reloaded values and save again.",
    );
    expect(conflict.tone).toBe("error");
    // The row reloaded the value the other page wrote, and writes again on the new revision.
    expect(await checkedState(page)).toBe(otherValue);
    await toggle(page);
    await saveOf(page).click({ timeout: 8_000 });
    await expect(settledStatus(page)).resolves.toEqual({ text: "Saved", tone: "success" });
  }, 120_000);
});

describe(
  "thread summary row with a saved route the catalog no longer serves",
  { timeout: TEST_TIMEOUT },
  () => {
    let server: ModelServer | undefined;
    let plane: WebPlane | undefined;
    let browser: Browser | undefined;
    const open = freshPages(() => ({ browser: browser!, plane: plane! }));

    beforeAll(async () => {
      server = await startModelServer();
      plane = await openWebPlane([packageDir], {
        patch: [
          { id: "llm-pi-ai", config: { providers: catalog(server.baseURL) } },
          {
            id: "thread-summary",
            name: "@indexyz/dsh-thread-summary",
            config: { enabled: true, model: "retired/old-model" },
          },
        ],
        env: { [MODEL_API_KEY_ENV]: MODEL_API_KEY },
      });
      browser = await launchBrowser();
    }, 240_000);

    afterAll(() => closeAll(browser, plane, server), HOOK_TIMEOUT);

    it("keeps the saved route instead of replacing it with a catalog default", async () => {
      const page = await open();
      expect((await triggersOf(page).nth(0).textContent())?.trim()).toBe("retired");
      expect((await triggersOf(page).nth(1).textContent())?.trim()).toBe("old-model");
      const entries = await providerEntries(page);
      expect(entries).toEqual(
        expect.arrayContaining(["retired", "Local Summary Endpoint", "Second Endpoint"]),
      );
      await page.keyboard.press("Escape");
      await expect(saveOf(page).isEnabled()).resolves.toBe(true);
    }, 45_000);

    it("contains a write the host refuses and restores the Save button", async () => {
      const page = await open();
      const profileDir = dirname(plane!.patchPath);
      // The host writes the profile patch atomically inside this directory; a
      // directory it cannot write to makes the real settings service refuse.
      chmodSync(profileDir, 0o555);
      try {
        await toggle(page);
        await saveOf(page).click({ timeout: 8_000 });
        const status = await settledStatus(page);
        expect(status.tone).toBe("error");
        expect(status.text).not.toBe("Saved");
        expect(status.text.length).toBeGreaterThan(0);
        await expect(saveOf(page).isEnabled()).resolves.toBe(true);
        await expect(saveOf(page).textContent()).resolves.toBe("Save");
      } finally {
        chmodSync(profileDir, 0o755);
      }
    }, 60_000);
  },
);
