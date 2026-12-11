import { describe, expect, it } from "vitest";

import {
  copy,
  openSection,
  readPage,
  save,
  SECTION,
  settledNotice,
  switchState,
  useClientPlaneBrowser,
  withPlane,
} from "./client-plane-support.ts";

const getBrowser = useClientPlaneBrowser();

describe("settings section in the live Settings sheet", () => {
  it("mounts through the host's settings navigation with the package's own controls", async () => {
    await withPlane(getBrowser, undefined, async (plane) => {
      const page = await plane.page();
      await openSection(page, plane);
      const view = await readPage(page);
      expect(view.pages).toBe(1);
      expect(view.title).toBe(copy["title"]);
      expect(view.intro).toBe(copy["intro"]);
      expect(view.switchClass).toBe("dsha-switch");
      expect(view.switchChecked).toBe("true");
      expect(view.switchDisabled).toBe(false);
      // A fresh profile has nothing staged: both actions stay inert until an
      // edit, and the input mirrors the host's stored value.
      expect(view.defaultLimit).toBe("");
      expect(view.rows).toEqual([]);
      expect(view.saveDisabled).toBe(true);
      expect(view.discardDisabled).toBe(true);
      // The section ships its own stylesheet and the host injects it.
      expect(view.styleLength).toBeGreaterThan(0);
    });
  }, 180_000);

  it("toggles the master switch through the host's settings service and persists it", async () => {
    await withPlane(getBrowser, undefined, async (plane) => {
      const first = await plane.page();
      await openSection(first, plane);
      await first.locator(`${SECTION} [role=switch]`).first().click({ timeout: 10_000 });
      await expect.poll(async () => await switchState(first), { timeout: 20_000 }).toBe("false");

      const second = await plane.page();
      await openSection(second, plane);
      expect(await switchState(second)).toBe("false");
      await second.locator(`${SECTION} [role=switch]`).first().click({ timeout: 10_000 });
      await expect.poll(async () => await switchState(second), { timeout: 20_000 }).toBe("true");

      const third = await plane.page();
      await openSection(third, plane);
      expect(await switchState(third)).toBe("true");
    });
  }, 240_000);

  it("saves a deployment threshold through the real settings service and reads it back", async () => {
    await withPlane(getBrowser, undefined, async (plane) => {
      const first = await plane.page();
      await openSection(first, plane);
      await first
        .locator(`${SECTION} input[aria-label="${copy["defaultLimit"] ?? ""}"]`)
        .fill("300k");
      // Staged edits unlock the actions.
      const staged = await readPage(first);
      expect(staged.saveDisabled).toBe(false);
      expect(staged.discardDisabled).toBe(false);
      await save(first);
      await settledNotice(first, copy["saved"] ?? "");
      // The stored form comes back from the host, not from the draft.
      expect((await readPage(first)).defaultLimit).toBe("300000");

      const second = await plane.page();
      await openSection(second, plane);
      expect((await readPage(second)).defaultLimit).toBe("300000");
      // Blank clears the deployment default again, through the same service.
      await second.locator(`${SECTION} input[aria-label="${copy["defaultLimit"] ?? ""}"]`).fill("");
      await save(second);
      await settledNotice(second, copy["saved"] ?? "");

      const third = await plane.page();
      await openSection(third, plane);
      expect((await readPage(third)).defaultLimit).toBe("");
    });
  }, 240_000);

  it("refuses an unparsable threshold instead of writing it", async () => {
    await withPlane(getBrowser, undefined, async (plane) => {
      const page = await plane.page();
      await openSection(page, plane);
      const input = page.locator(`${SECTION} input[aria-label="${copy["defaultLimit"] ?? ""}"]`);
      await input.fill("not-a-count");
      await expect
        .poll(async () => await input.getAttribute("aria-invalid"), { timeout: 10_000 })
        .toBe("true");
      await save(page);
      await settledNotice(page, copy["invalid"] ?? "");
      // Nothing was written: a new page still sees no deployment default.
      const fresh = await plane.page();
      await openSection(fresh, plane);
      expect((await readPage(fresh)).defaultLimit).toBe("");
    });
  }, 180_000);
});
