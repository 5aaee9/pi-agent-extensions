import { describe, expect, it } from "vitest";

import {
  completeTurn,
  copy,
  readPage,
  ROUTE,
  save,
  SECTION,
  settledNotice,
  STATUS,
  switchState,
  useClientPlaneBrowser,
  withPlane,
} from "./client-plane-support.ts";
import { composerEditor, submitComposer } from "./web-plane.ts";

const getBrowser = useClientPlaneBrowser();

describe("composer status entry in the live composer", () => {
  it("reports the session's pressure against the deployment default and opens the section", async () => {
    await withPlane(getBrowser, { defaultLimit: 300_000 }, async (plane) => {
      const page = await plane.page();
      await completeTurn(page, plane);
      const status = page.locator(STATUS);
      // The host writes this pair as `used / capacity`; the pressure comes from the
      // real `contextPressure` projection of the reply's usage.
      await expect
        .poll(async () => await status.locator("span").textContent(), { timeout: 30_000 })
        .toBe("120K / 300K");
      expect(await status.getAttribute("data-state")).toBe("on");
      expect(await status.getAttribute("title")).toBe(
        `${ROUTE}: 120K of 300K\n${copy["dockAction"] ?? ""}`,
      );
      expect(await status.getAttribute("aria-label")).toBe(await status.getAttribute("title"));
      expect(await status.locator("svg").count()).toBe(1);
      // Acting on the reading opens Settings on this package's section.
      await status.click({ timeout: 10_000 });
      await page.locator(`${SECTION} [role=switch]`).waitFor({ state: "visible", timeout: 20_000 });
      const opened = await readPage(page);
      expect(opened.pages).toBe(1);
      expect(opened.title).toBe(copy["title"]);
      expect(opened.defaultLimit).toBe("300000");
    });
  }, 240_000);

  it("prefers the model's own threshold and follows the master switch saved in Settings", async () => {
    await withPlane(
      getBrowser,
      { modelLimits: { [ROUTE]: 400_000 }, defaultLimit: 300_000 },
      async (plane) => {
        const page = await plane.page();
        await completeTurn(page, plane);
        const status = page.locator(STATUS);
        await expect
          .poll(async () => await status.locator("span").textContent(), { timeout: 30_000 })
          .toBe("120K / 400K");
        // Turning every threshold off in Settings is reported in the live composer.
        await status.click({ timeout: 10_000 });
        await page
          .locator(`${SECTION} [role=switch]`)
          .waitFor({ state: "visible", timeout: 20_000 });
        await page.locator(`${SECTION} [role=switch]`).first().click({ timeout: 10_000 });
        await expect.poll(async () => await switchState(page), { timeout: 20_000 }).toBe("false");
        await page.keyboard.press("Escape");
        await expect
          .poll(async () => await status.getAttribute("data-state"), { timeout: 20_000 })
          .toBe("off");
        expect(await status.locator("span").textContent()).toBe(copy["dockOff"]);
        expect(await status.getAttribute("title")).toBe(
          `Thresholds are off\n${copy["dockAction"] ?? ""}`,
        );
      },
    );
  }, 240_000);

  it("reads a percentage saved in Settings as tokens of the session model's window", async () => {
    await withPlane(getBrowser, { defaultLimit: "60%" }, async (plane) => {
      const page = await plane.page();
      await completeTurn(page, plane);
      const status = page.locator(STATUS);
      await expect
        .poll(async () => await status.locator("span").textContent(), { timeout: 30_000 })
        .toBe("120K / 600K");
      await status.click({ timeout: 10_000 });
      await page.locator(`${SECTION} [role=switch]`).waitFor({ state: "visible", timeout: 20_000 });
      expect((await readPage(page)).defaultLimit).toBe("60%");

      const input = page.locator(`${SECTION} input[aria-label="${copy["defaultLimit"] ?? ""}"]`);
      await input.fill("100%");
      expect(await input.getAttribute("aria-invalid")).toBe("true");
      await input.fill("80%");
      await save(page);
      await settledNotice(page, copy["saved"] ?? "");
      expect((await readPage(page)).defaultLimit).toBe("80%");
      await page.keyboard.press("Escape");
      await expect
        .poll(async () => await status.locator("span").textContent(), { timeout: 20_000 })
        .toBe("120K / 800K");
    });
  }, 240_000);

  it("takes no seat in the ambient row for a model without a threshold", async () => {
    await withPlane(getBrowser, {}, async (plane) => {
      const page = await plane.page();
      await completeTurn(page, plane);
      // The dock is mounted (the host's own context meter is in it), and still
      // carries no entry of this package.
      await expect
        .poll(async () => await page.locator("[data-composer-dock]").first().innerText(), {
          timeout: 30_000,
        })
        .toContain("%");
      expect(await page.locator(STATUS).count()).toBe(0);
    });
  }, 240_000);
});

describe("host command in the live web session", () => {
  it("reaches the preset-mounted compaction backend the web profile composes", async () => {
    // The shipped web profile disables the root `compaction-basic` row and mounts
    // compaction inside each agent preset, so a successful `/autocompact` here
    // resolved the backend through the real `agentPresets.serviceFor`, and its
    // retained-budget error reads that backend's own native policy.
    await withPlane(getBrowser, {}, async (plane) => {
      const page = await plane.page();
      await completeTurn(page, plane);
      const transcript = page.locator("body");
      await submitComposer(page, "/autocompact 300k");
      await expect
        .poll(async () => await transcript.innerText(), { timeout: 30_000 })
        .toContain(
          `${ROUTE}: autocompact above 300,000 tokens (session). Native automatic compaction: enabled. No configuration written.`,
        );
      await submitComposer(page, "/autocompact 100k");
      await expect
        .poll(async () => await transcript.innerText(), { timeout: 30_000 })
        .toContain("Threshold must be an integer greater than the retained token budget (160000)");
      expect(await composerEditor(page).textContent()).toBe("");
    });
  }, 240_000);
});
