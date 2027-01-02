import { describe, expect, it } from "vitest";
import type { Page } from "playwright";

import { FORM, replyOk, serverError, until, useClientPlane } from "./client-support.ts";

const plane = useClientPlane();

/** Open Settings from the account menu and select the Retry section. */
async function openRetrySettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Account menu" }).click({ timeout: 10_000 });
  await page.getByRole("menuitem", { name: "Settings" }).first().click({ timeout: 10_000 });
  const dialog = page.locator("[role=dialog]").first();
  await dialog.waitFor({ state: "visible", timeout: 15_000 });
  const nav = dialog.locator("button,[role=tab]").filter({ hasText: /^\s*Retry\s*$/ });
  await nav.first().waitFor({ state: "visible", timeout: 15_000 });
  await nav.first().click({ timeout: 10_000 });
  await page.locator(`${FORM}`).waitFor({ state: "visible", timeout: 20_000 });
}

async function field(page: Page, key: string): Promise<string> {
  return await page.locator(`#retry-field-${key}`).inputValue();
}

describe("Retry settings page in the real Settings sheet", () => {
  it("shows the session overview with the last failure and edits the policy through the host settings service", async () => {
    const page = await plane().openSession("Hello", serverError("upstream smoke test"), replyOk());
    await until(
      async () => (await page.locator(".retry-pill").innerText()).trim(),
      (text) => text.includes("Retried 1"),
    );
    await openRetrySettings(page);

    // Overview reflects the session's retry.
    expect((await page.locator("[data-retry-total]").innerText()).trim()).toBe("1");
    const lastFailure = await page.locator("[data-retry-last-failure]").innerText();
    expect(lastFailure).toContain("SERVER");
    expect(lastFailure).toContain("upstream smoke test");
    expect(
      await page.locator("[data-retry-chart] .retry-chart-row").count(),
    ).toBeGreaterThanOrEqual(1);

    // The form shows the row config the host booted with.
    expect(await field(page, "maxRetries")).toBe("3");
    expect(await field(page, "initialDelayMs")).toBe("800");
    const tokens = await page.locator(".retry-code-token").allInnerTexts();
    for (const code of ["PI_AI_ERROR", "RATE_LIMIT", "SERVER"]) {
      expect(tokens.some((text) => text.trim().startsWith(code))).toBe(true);
    }

    // Edit maxRetries and save; the host accepts and reports saved.
    await page.locator("#retry-field-maxRetries").fill("8");
    await page.getByRole("button", { name: "Save changes" }).click();
    await until(
      async () => ((await page.locator("[data-retry-notice]").textContent()) ?? "").trim(),
      (text) => text === "Saved",
    );
    // A fresh page re-reads the persisted value from the host.
    const reader = await page.context().newPage();
    await reader.goto(plane().plane.pageUrl, { waitUntil: "load", timeout: 30_000 });
    await reader
      .getByRole("button", { name: "Account menu" })
      .waitFor({ state: "visible", timeout: 30_000 });
    await openRetrySettings(reader);
    await until(
      async () => await field(reader, "maxRetries"),
      (value) => value === "8",
    );
  }, 240_000);

  it("refuses invalid values before writing and reports the field", async () => {
    const page = await plane().openSession("Hello", replyOk());
    await page.waitForTimeout(1500);
    await openRetrySettings(page);
    // initialDelayMs greater than maxDelayMs violates the cross-field rule.
    await page.locator("#retry-field-initialDelayMs").fill("999999");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page
      .locator('[data-retry-notice][role="alert"]')
      .waitFor({ state: "visible", timeout: 5_000 });
    expect(await page.locator("#retry-field-initialDelayMs").getAttribute("aria-invalid")).toBe(
      "true",
    );
    // Nothing was saved: reopening shows the original value.
    await page.keyboard.press("Escape");
    await openRetrySettings(page);
    expect(await field(page, "initialDelayMs")).toBe("800");
  }, 240_000);

  it("reloads and reports a conflict when a stale page saves after another page changed the same row", async () => {
    const stale = await plane().openSession("Hello", replyOk());
    await stale.waitForTimeout(1500);
    await openRetrySettings(stale);

    const current = await plane().openSession("Hello", replyOk());
    await current.waitForTimeout(1500);
    await openRetrySettings(current);
    await current.locator("#retry-field-maxRetries").fill("7");
    await current.getByRole("button", { name: "Save changes" }).click();
    await until(
      async () => ((await current.locator("[data-retry-notice]").textContent()) ?? "").trim(),
      (text) => text === "Saved",
    );

    // The stale page still holds the revision it read before that save.
    await stale.locator("#retry-field-maxRetries").fill("6");
    await stale.getByRole("button", { name: "Save changes" }).click();
    await stale.locator("[data-retry-notice]").waitFor({ state: "visible", timeout: 15_000 });
    const notice = ((await stale.locator("[data-retry-notice]").textContent()) ?? "").trim();
    expect(notice).toContain("changed elsewhere");
    // It reloaded the host's current value instead of overwriting it.
    await until(
      async () => await field(stale, "maxRetries"),
      (value) => value === "7",
    );
  }, 240_000);

  it("shows the empty overview and still renders the policy editor for a session without retries", async () => {
    const page = await plane().openSession("Hello", replyOk());
    await page.waitForTimeout(1500);
    await openRetrySettings(page);
    expect((await page.locator("[data-retry-total]").innerText()).trim()).toBe("0");
    expect(await page.locator("[data-retry-empty]").count()).toBe(1);
    // The policy editor is still present and editable (the profile persists
    // values written by earlier tests, so only shape is asserted here).
    expect(await page.locator(FORM).isVisible()).toBe(true);
    expect((await field(page, "maxRetries")).trim()).not.toBe("");
    expect(await page.locator("#retry-field-maxRetries").isEditable()).toBe(true);
  }, 240_000);
});
