import type { Browser, BrowserContext, Page } from "playwright";
import { afterEach } from "vitest";

import { MODEL_API_KEY_ENV } from "./model-server.ts";
import type { ModelServer } from "./model-server.ts";
import { openSettingsSheet, type WebPlane } from "./web-plane.ts";

export const packageDir = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
export const ROW = "section.dsh-thread-summary";
export const HOOK_TIMEOUT = 30_000;
/** Each test opens its own page; a loaded CI machine needs more than Vitest's 5 s default. */
export const TEST_TIMEOUT = 60_000;

interface RowSnapshot {
  readonly root: number;
  readonly title: string;
  readonly description: string;
  readonly switchClass: string;
  readonly switchChecked: string;
  readonly triggers: string[];
  readonly saveClass: string;
  readonly styleRules: number;
}

export async function readRow(page: Page): Promise<RowSnapshot> {
  const raw: unknown = await page.evaluate(`(() => {
    const root = document.querySelector("section.dsh-thread-summary");
    const switchElement = document.querySelector(".dsh-thread-summary [role=switch]");
    const save = document.querySelector(".dsh-thread-summary button.dsh-summary-save");
    return JSON.stringify({
      root: document.querySelectorAll("section.dsh-thread-summary").length,
      title: document.querySelector(".dsh-thread-summary h3.dsh-summary-title")?.textContent ?? "",
      description: document.querySelector(".dsh-thread-summary p.dsh-summary-description")?.textContent ?? "",
      switchClass: switchElement?.className ?? "",
      switchChecked: switchElement?.getAttribute("aria-checked") ?? "",
      triggers: [...document.querySelectorAll(".dsh-thread-summary button.dsh-summary-trigger")].map(
        (element) => element.className,
      ),
      saveClass: save?.className ?? "",
      styleRules: root?.querySelector("style") === null ? 0 : (root.querySelector("style")?.textContent ?? "").length,
    });
  })()`);
  return JSON.parse(String(raw)) as RowSnapshot;
}

/** The host's primitives ship CSS-module class names such as `_switch_1ik0f_5`. */
export function hasPrimitiveToken(className: string, component: string): boolean {
  const pattern = new RegExp(`^_${component}_[0-9a-z]+_[0-9a-z]+$`);
  return className
    .trim()
    .split(/\s+/)
    .some((token) => pattern.test(token));
}

const switchOf = (page: Page) => page.locator(`${ROW} [role=switch]`).first();
export const saveOf = (page: Page) => page.locator(`${ROW} button.dsh-summary-save`).first();
export const triggersOf = (page: Page) => page.locator(`${ROW} button.dsh-summary-trigger`);

export async function checkedState(page: Page): Promise<string | null> {
  return await switchOf(page).getAttribute("aria-checked");
}

/** Wait until the row settles on a status line, then read it. */
export async function settledStatus(page: Page): Promise<{ text: string; tone: string | null }> {
  await page.locator(`${ROW}[aria-busy=false]`).waitFor({ state: "visible", timeout: 15_000 });
  const status = page.locator(`${ROW} .dsh-summary-status[data-tone]`).first();
  await status.waitFor({ state: "visible", timeout: 15_000 });
  return {
    text: (await status.textContent())?.trim() ?? "",
    tone: await status.getAttribute("data-tone"),
  };
}

/** Flip the switch and wait for the rendered state to follow. */
export async function toggle(page: Page): Promise<string> {
  const before = await checkedState(page);
  const after = before === "true" ? "false" : "true";
  await switchOf(page).click({ timeout: 8_000 });
  await page
    .locator(`${ROW} [role=switch][aria-checked=${after}]`)
    .waitFor({ state: "visible", timeout: 5_000 });
  return after;
}

/** Open the provider picker and read its entries. */
export async function providerEntries(page: Page): Promise<string[]> {
  await triggersOf(page).nth(0).click({ timeout: 8_000 });
  const menu = page.locator(".dsh-summary-menu").first();
  await menu.waitFor({ state: "visible", timeout: 5_000 });
  const entries = (
    await menu.locator("[role=menuitem],[role=option],button").allTextContents()
  ).map((entry) => entry.trim());
  return entries;
}

/** A browser context per test keeps every test independent of the page before it. */
export function freshPages(get: () => { browser: Browser; plane: WebPlane }) {
  const contexts: BrowserContext[] = [];
  const open = async (): Promise<Page> => {
    const { browser, plane } = get();
    const context = await browser.newContext();
    contexts.push(context);
    const page = await context.newPage();
    await openSettingsSheet(page, plane.pageUrl, ROW);
    return page;
  };
  afterEach(async () => {
    for (const context of contexts.splice(0)) await context.close();
  }, HOOK_TIMEOUT);
  return open;
}

export async function closeAll(
  browser: Browser | undefined,
  plane: WebPlane | undefined,
  server?: ModelServer,
): Promise<void> {
  const failures: unknown[] = [];
  for (const step of [() => browser?.close(), () => plane?.close(), () => server?.close()]) {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, "the web plane did not tear down cleanly");
  }
}

/** A catalog of two local routes, the second one with two models. */
export function catalog(baseURL: string): Record<string, unknown> {
  const route = (displayName: string, models: [string, string][]) => ({
    displayName,
    api: "openai-completions",
    baseURL,
    apiKeyEnv: MODEL_API_KEY_ENV,
    models: models.map(([id, name]) => ({ id, name, reasoningEfforts: false })),
  });
  return {
    local: route("Local Summary Endpoint", [["summary-model", "Local Summary Model"]]),
    second: route("Second Endpoint", [
      ["second-a", "Second Model A"],
      ["second-b", "Second Model B"],
    ]),
  };
}
