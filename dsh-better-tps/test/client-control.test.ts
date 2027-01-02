import { describe, expect, it } from "vitest";

import { CONTROL, send, until, useClientPlane } from "./client-support.ts";
import { finish, stream } from "./replies.ts";

const plane = useClientPlane();

describe("control", () => {
  it("replaces only the built-in speed control and lists its figures in a dialog", async () => {
    const page = await plane().openSession(async (exchange) => {
      await stream(exchange, "content", 20, 5, 100);
      finish(exchange, 100);
    });
    await send(page, "Hello");
    await until(page, /^completed/);
    expect(await page.locator(CONTROL).count()).toBe(1);
    expect(await page.locator('[data-composer-stat="usage"]').count()).toBe(1);

    const dialog = page.getByRole("dialog", { name: "Speed and latency" });
    await page.locator(`${CONTROL} button`).click();
    const text = await dialog.innerText();
    expect(text).toContain("local/local-model");
    expect(text).toMatch(/Speed\s+\d+\.\d\s*tok\/s\s+From 1 request/);
    expect(text).toMatch(/Time to first token\s+\d+(\.\d)?m?s\s+From 1 request/);
    expect(text).toMatch(/Turns \/ steps\s+1 \/ 1/);
    expect(text).toMatch(/Input tokens, cache included\s+1K/);
    expect(text).not.toContain("Tool time");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await page.locator(`${CONTROL} button`).click();
    await dialog.waitFor({ state: "visible" });
    await page.mouse.click(5, 5);
    await dialog.waitFor({ state: "detached" });
  }, 120_000);

  it("runs no timer between turns", async () => {
    const page = await plane().openSession(async (exchange) => {
      await stream(exchange, "content", 10, 5, 100);
      finish(exchange, 50);
    });
    await send(page, "Hello");
    await until(page, /^completed/);
    const changes = await page.locator(CONTROL).evaluate(async (element) => {
      let count = 0;
      const observer = new MutationObserver((records) => (count += records.length));
      observer.observe(element, { subtree: true, childList: true, characterData: true });
      await new Promise((resolve) => setTimeout(resolve, 2000));
      observer.disconnect();
      return count;
    });
    expect(changes).toBe(0);
  }, 120_000);

  it("refreshes live figures at most four times a second", async () => {
    const page = await plane().openSession(async (exchange) => {
      await stream(exchange, "content", 300, 2, 15);
      finish(exchange, 600);
    });
    await send(page, "Fast");
    await until(page, /\|output=\d+$/);
    const updates = await page
      .locator(`${CONTROL} [data-field=output]`)
      .evaluate(async (element) => {
        let count = 0;
        const observer = new MutationObserver(() => (count += 1));
        observer.observe(element, { subtree: true, childList: true, characterData: true });
        await new Promise((resolve) => setTimeout(resolve, 2000));
        observer.disconnect();
        return count;
      });
    expect(updates).toBeGreaterThan(4);
    expect(updates).toBeLessThanOrEqual(9);
  }, 120_000);

  it("follows DSH's detail and language settings without a reload", async () => {
    const page = await plane().openSession(async (exchange) => {
      await stream(exchange, "content", 20, 5, 100);
      finish(exchange, 100);
    });
    await send(page, "Hello");
    await until(page, /\|turns=1 turn ·/);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).first().click();
    // Each setting is a row: its title, then the button that opens its menu.
    const choose = async (setting: string, value: string): Promise<void> => {
      await page.locator(`xpath=//*[text()="${setting}"]/following::button[1]`).click();
      await page.getByRole("menuitem", { name: value, exact: true }).click();
    };
    await choose("Language", "中文");
    await until(page, /speed=平均 .*\|turns=1 轮 · \d\.\ds\|/);
    await choose("性能与用量", "简洁");
    await until(page, /^completed\|speed=平均 \d+\.\d tok\/s\|ttft=TTFT 平均 \d\.\ds$/);
    // Leave Settings before clicking the composer control behind it.
    await page.keyboard.press("Escape");
    await page
      .locator('[data-document-portal][data-plugin="@deepseek-ai/dsh-client-ui-settings-general"]')
      .waitFor({ state: "detached", timeout: 5_000 });
    expect(await page.locator(`${CONTROL} button`).count()).toBe(1);
    const dialog = page.getByRole("dialog", { name: "速度与延迟" });
    await page.locator(`${CONTROL} button`).click();
    const text = await dialog.innerText();
    expect(text).toContain("local/local-model");
    expect(text).toContain("轮次 / 步骤");
    expect(text).toContain("已测量请求");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  }, 120_000);
});
