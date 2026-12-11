import { describe, expect, it } from "vitest";

import {
  copy,
  openSection,
  readPage,
  ROUTE,
  save,
  SECTION,
  settledNotice,
  switchState,
  useClientPlaneBrowser,
  withPlane,
} from "./client-plane-support.ts";

const getBrowser = useClientPlaneBrowser();

describe("settings section writes in the live Settings sheet", () => {
  it("writes against the revision it read, so a stale page's save is refused and reloads", async () => {
    await withPlane(getBrowser, undefined, async (plane) => {
      const stale = await plane.page();
      await openSection(stale, plane);

      const current = await plane.page();
      await openSection(current, plane);
      await current
        .locator(`${SECTION} input[aria-label="${copy["defaultLimit"] ?? ""}"]`)
        .fill("300k");
      await save(current);
      await settledNotice(current, copy["saved"] ?? "");

      // The stale page still holds the revision it read before that save.
      await stale
        .locator(`${SECTION} input[aria-label="${copy["defaultLimit"] ?? ""}"]`)
        .fill("400k");
      await save(stale);
      await settledNotice(stale, copy["conflict"] ?? "");
      // It reloaded the host's current value instead of overwriting it.
      await expect
        .poll(async () => (await readPage(stale)).defaultLimit, { timeout: 20_000 })
        .toBe("300000");

      const reader = await plane.page();
      await openSection(reader, plane);
      expect((await readPage(reader)).defaultLimit).toBe("300000");
    });
  }, 240_000);

  it("adds and removes a per-model threshold through the host's model catalog", async () => {
    await withPlane(getBrowser, {}, async (plane) => {
      const page = await plane.page();
      await openSection(page, plane);
      // The picker lists the route the host's own catalog serves.
      const provider = page.locator(`${SECTION} select[aria-label="${copy["provider"] ?? ""}"]`);
      await provider.selectOption({ label: "Local Test" });
      await page
        .locator(`${SECTION} select[aria-label="${copy["model"] ?? ""}"]`)
        .selectOption({ label: "Local Model" });
      await page.locator(`${SECTION} input[aria-label="${copy["threshold"] ?? ""}"]`).fill("400k");
      await page
        .locator(`${SECTION} button`, { hasText: new RegExp(`^${copy["addAction"] ?? ""}$`) })
        .click({ timeout: 10_000 });
      expect((await readPage(page)).rows).toEqual([
        { route: ROUTE, reading: "400K", value: "400k" },
      ]);
      await save(page);
      await settledNotice(page, copy["saved"] ?? "");

      const reader = await plane.page();
      await openSection(reader, plane);
      expect((await readPage(reader)).rows).toEqual([
        { route: ROUTE, reading: "400K", value: "400000" },
      ]);
      // Removing it unsets the path through the same service.
      await reader
        .locator(`${SECTION} .dsha-item`, { hasText: ROUTE })
        .getByRole("button", { name: copy["remove"] ?? "" })
        .click({ timeout: 10_000 });
      await save(reader);
      await settledNotice(reader, copy["saved"] ?? "");

      const after = await plane.page();
      await openSection(after, plane);
      expect((await readPage(after)).rows).toEqual([]);
    });
  }, 240_000);

  it("reads and writes a row the profile mounts under another entry id", async () => {
    await withPlane(
      getBrowser,
      { modelLimits: { [ROUTE]: 999_999, "other/route": 1234 } },
      async (plane) => {
        const page = await plane.page();
        await openSection(page, plane);
        // Counts read back in the units the grammar takes: rounding picks the
        // unit (`1M`, never `1000K`) and one decimal reads an uneven count.
        expect((await readPage(page)).rows).toEqual([
          { route: ROUTE, reading: "1M", value: "999999" },
          { route: "other/route", reading: "1.2K", value: "1234" },
        ]);
        // The write addresses the namespace the host reported for the row.
        await page.locator(`${SECTION} [role=switch]`).first().click({ timeout: 10_000 });
        await expect.poll(async () => await switchState(page), { timeout: 20_000 }).toBe("false");

        const reader = await plane.page();
        await openSection(reader, plane);
        expect(await switchState(reader)).toBe("false");
      },
      "shared-autocompact",
    );
  }, 180_000);
});
