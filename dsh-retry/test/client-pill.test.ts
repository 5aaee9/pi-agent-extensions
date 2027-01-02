import { describe, expect, it } from "vitest";

import {
  DIALOG,
  FORM,
  PAGE,
  PILL,
  replyOk,
  serverError,
  truncated,
  until,
  useClientPlane,
} from "./client-support.ts";

const plane = useClientPlane();

describe("retry pill and dialog in the real composer", () => {
  it("shows the live count while retrying, then the total after a successful retry, and opens the history dialog", async () => {
    const page = await plane().openSession("Hello", serverError(), replyOk());
    const pill = page.locator(PILL);

    // While the retry is scheduled (800 ms backoff) the pill reads "Retrying 1/3".
    await pill.waitFor({ state: "visible", timeout: 30_000 });
    await until(
      async () => (await pill.getAttribute("data-state")) ?? "",
      (state) => state === "active",
    );
    expect(await pill.getAttribute("aria-haspopup")).toBe("dialog");
    expect(await pill.getAttribute("aria-expanded")).toBe("false");
    const activeText = await pill.innerText();
    expect(activeText).toContain("Retrying 1/3");
    expect(await pill.locator("svg").count()).toBe(1);

    // After the reply succeeds the pill shows the quiet total.
    await until(
      async () => (await pill.innerText()).trim(),
      (text) => text.includes("Retried 1"),
    );
    expect(await pill.getAttribute("data-state")).toBe("idle");

    // Clicking opens the history dialog with the failure code, message, delay and outcome.
    await pill.click();
    const dialog = page.locator(DIALOG);
    await dialog.waitFor({ state: "visible", timeout: 10_000 });
    expect(await pill.getAttribute("aria-expanded")).toBe("true");
    const text = await dialog.innerText();
    expect(text).toContain("Retry history");
    expect(text).toContain("1 times");
    expect(text).toContain("Attempt 1");
    expect(text).toContain("SERVER");
    expect(text).toContain("upstream unavailable");
    expect(text).toContain("Delay 800 ms");
    expect(text).toContain("Succeeded");
    expect(await dialog.locator(".retry-row").count()).toBe(1);

    // Escape closes it.
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached", timeout: 5_000 });
    expect(await pill.getAttribute("aria-expanded")).toBe("false");

    // Top-right corner click (outside) closes it too.
    await pill.click();
    await dialog.waitFor({ state: "visible", timeout: 5_000 });
    await page.mouse.click(3, 200);
    await dialog.waitFor({ state: "detached", timeout: 5_000 });
  }, 180_000);

  it("shows one row per retry, newest first, for a chain of failures", async () => {
    const page = await plane().openSession(
      "Hello",
      serverError("first failure"),
      serverError("second failure"),
      replyOk(),
    );
    const pill = page.locator(PILL);
    await until(
      async () => (await pill.innerText()).trim(),
      (text) => text.includes("Retried 2"),
    );
    await pill.click();
    const dialog = page.locator(DIALOG);
    await dialog.waitFor({ state: "visible", timeout: 10_000 });
    const rows = dialog.locator(".retry-row");
    expect(await rows.count()).toBe(2);
    const texts = await rows.allInnerTexts();
    expect(texts[0]).toContain("Attempt 2");
    expect(texts[0]).toContain("second failure");
    expect(texts[0]).toContain("Succeeded");
    expect(texts[1]).toContain("Attempt 1");
    expect(texts[1]).toContain("first failure");
    expect(texts[1]).toContain("Failed");
    await page.keyboard.press("Escape");
  }, 180_000);

  it("shows a countdown while a retry waits, then opens Settings from the dialog", async () => {
    const page = await plane().openSession("Hello", truncated(), replyOk());
    const pill = page.locator(PILL);
    await until(
      async () => (await pill.getAttribute("data-state")) ?? "",
      (state) => state === "active",
    );
    await pill.click();
    const dialog = page.locator(DIALOG);
    await dialog.waitFor({ state: "visible", timeout: 10_000 });
    const first = await dialog.innerText();
    expect(first).toMatch(/Attempt 1/);
    expect(first).toContain("TRANSPORT");
    expect(first).toMatch(/Waiting \d+s/);
    expect(first).toContain("Delay 800 ms");
    // The settings link is present when the settings shell store is reachable.
    const link = dialog.locator(".retry-open-settings");
    expect(await link.count()).toBe(1);
    await link.click();
    await page.locator(`${PAGE} ${FORM}`).waitFor({ state: "visible", timeout: 20_000 });
    // The page shows the session overview with this retry already counted.
    await until(
      async () => (await page.locator("[data-retry-total]").innerText()).trim(),
      (total) => total === "1",
    );
    // Policy fields reflect the row config the host booted with.
    expect(await page.locator("#retry-field-maxRetries").inputValue()).toBe("3");
    expect(await page.locator("#retry-field-initialDelayMs").inputValue()).toBe("800");
  }, 180_000);

  it("adds no pill to a session that never retried", async () => {
    const page = await plane().openSession("Hello", replyOk());
    // Wait for the turn to finish, then assert the plugin contributed no pill.
    await page
      .locator('[data-composer-stat="activity"]')
      .waitFor({ state: "visible", timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect(await page.locator(PILL).count()).toBe(0);
  }, 180_000);
});
