import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  checkedState,
  closeAll,
  freshPages,
  hasPrimitiveToken,
  HOOK_TIMEOUT,
  packageDir,
  readRow,
  ROW,
  saveOf,
  settledStatus,
  TEST_TIMEOUT,
  toggle,
  triggersOf,
} from "./client-plane-support.ts";
import {
  assertFreshBuild,
  launchBrowser,
  openWebPlane,
  reopenSettingsSheet,
  type WebPlane,
} from "./web-plane.ts";

beforeAll(() => {
  assertFreshBuild(packageDir);
});

describe("thread summary row in the running web app", { timeout: TEST_TIMEOUT }, () => {
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  const open = freshPages(() => ({ browser: browser!, plane: plane! }));

  beforeAll(async () => {
    plane = await openWebPlane([packageDir]);
    browser = await launchBrowser();
  }, 240_000);

  afterAll(() => closeAll(browser, plane), HOOK_TIMEOUT);

  it("renders with the host's own UI primitives", async () => {
    const page = await open();
    const row = await readRow(page);
    expect(hasPrimitiveToken(row.switchClass, "switch")).toBe(true);
    expect(row.triggers).toHaveLength(2);
    for (const trigger of row.triggers) {
      expect(hasPrimitiveToken(trigger, "button")).toBe(true);
    }
    expect(hasPrimitiveToken(row.saveClass, "button")).toBe(true);
    // The host's own CSS module must actually style the element: the class token
    // appears in an injected sheet, and the computed values come from it.
    const proof: unknown = await page.evaluate((className: string) => {
      const token = className
        .split(/\s+/)
        .find((name) => /^_primary_[0-9a-z]+_[0-9a-z]+$/.test(name));
      let rules = 0;
      for (const sheet of Array.from(document.styleSheets)) {
        let entries: CSSRuleList | undefined;
        try {
          entries = sheet.cssRules;
        } catch {
          continue;
        }
        for (const rule of Array.from(entries ?? [])) {
          const selector = "selectorText" in rule ? rule.selectorText : undefined;
          if (token !== undefined && typeof selector === "string" && selector.includes(token))
            rules += 1;
        }
      }
      const save = document.querySelector(".dsh-thread-summary button.dsh-summary-save");
      const style = save === null ? null : getComputedStyle(save);
      return JSON.stringify({
        rules,
        radius: style?.borderRadius ?? "",
        background: style?.backgroundColor ?? "",
      });
    }, row.saveClass);
    const applied = JSON.parse(String(proof)) as {
      rules: number;
      radius: string;
      background: string;
    };
    expect(applied.rules).toBeGreaterThan(0);
    expect(applied.radius).toMatch(/^\d+(\.\d+)?px$/);
    expect(applied.background).toMatch(/^rgb/);
  });

  it("shows the empty catalog in both pickers", async () => {
    const page = await open();
    const triggers = triggersOf(page);
    expect((await triggers.nth(0).textContent())?.trim()).toBe("No providers available");
    await expect(triggers.nth(0).isEnabled()).resolves.toBe(false);
    await expect(triggers.nth(1).isEnabled()).resolves.toBe(false);
  });

  it("writes the switch through the host settings service and keeps it across a reload", async () => {
    const page = await open();
    // Without a catalog only "off" can be saved, so bring the row there first if needed.
    if ((await checkedState(page)) === "true") await toggle(page);
    else {
      await toggle(page);
      await toggle(page);
    }
    expect(await checkedState(page)).toBe("false");
    await saveOf(page).click({ timeout: 8_000 });
    await expect(settledStatus(page)).resolves.toEqual({ text: "Saved", tone: "success" });
    expect(await page.locator(`${ROW} .dsh-summary-hint`).count()).toBe(0);

    await page.reload({ waitUntil: "load" });
    await reopenSettingsSheet(page, ROW);
    expect(await checkedState(page)).toBe("false");
    await expect(page.locator(`${ROW} .dsh-summary-hint`).textContent()).resolves.toBe(
      "Automatic titles are off. Sessions use a default title.",
    );
  }, 90_000);

  it("keeps Save disabled while an enabled row has no model route", async () => {
    const page = await open();
    if ((await checkedState(page)) === "false") await toggle(page);
    expect(await checkedState(page)).toBe("true");
    await expect(saveOf(page).isEnabled()).resolves.toBe(false);
  }, 45_000);
});
