import { afterAll, beforeAll, expect } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright";

import { DICT } from "../src/client/dictionary.ts";
import { LOCAL_MODEL, startModelServer, type ModelServer } from "./model-server.ts";
import {
  assertFreshBuild,
  launchBrowser,
  openLiveSession,
  openSettingsSection,
  openWebPlane,
  submitComposer,
  withTeardown,
  type WebPlane,
} from "./web-plane.ts";

const packageDir = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
export const SECTION = "section.dsha-page";
export const STATUS = ".dsha-status";
export const copy = DICT["en"] as Record<string, string>;
export const ROUTE = `local/${LOCAL_MODEL}`;
const PROMPT_TOKENS = 120_000;

export function useClientPlaneBrowser(): () => Browser {
  let browser: Browser;

  beforeAll(async () => {
    // `dsh plugin add` links this directory as it sits on disk.
    assertFreshBuild();
    browser = await launchBrowser();
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
  }, 30_000);

  return () => browser;
}

interface RowConfig {
  readonly modelLimits?: Readonly<Record<string, number | string>>;
  readonly defaultLimit?: number | string;
  readonly enabled?: boolean;
}

function profilePatch(baseURL: string, row: RowConfig, rowId = "autocompact"): string {
  const lines = [
    "- id: llm-pi-ai",
    "  config:",
    "    providers:",
    "      local:",
    "        displayName: Local Test",
    "        api: openai-completions",
    `        baseURL: ${baseURL}`,
    "        apiKeyEnv: DSHA_LOCAL_KEY",
    "        models:",
    `          - id: ${LOCAL_MODEL}`,
    "            name: Local Model",
    "            contextWindow: 1000000",
    "- id: agent-default-model",
    "  config:",
    "    provider: local",
    `    model: ${LOCAL_MODEL}`,
  ];
  const config = [`    modelLimits: ${JSON.stringify(row.modelLimits ?? {})}`];
  if (row.defaultLimit !== undefined)
    config.push(`    defaultLimit: ${JSON.stringify(row.defaultLimit)}`);
  if (row.enabled !== undefined) config.push(`    enabled: ${String(row.enabled)}`);
  if (rowId === "autocompact") {
    lines.push("- id: autocompact", "  config:", ...config);
  } else {
    // Mount the row under another entry id, as a composed profile may.
    lines.push(
      "- id: autocompact",
      "  disabled: true",
      "- insert:",
      `    - id: ${rowId}`,
      "      name: '@indexyz/dsh-autocompact'",
      "      config:",
      ...config.map((line) => `    ${line}`),
    );
  }
  return `${lines.join("\n")}\n`;
}

interface Plane {
  readonly web: WebPlane;
  readonly model: ModelServer;
  /** A fresh browser context per page, so no page shares another's state. */
  page(): Promise<Page>;
}

/** Boot one isolated plane (local model, profile patch, web server) for one test. */
export async function withPlane(
  getBrowser: () => Browser,
  row: RowConfig | undefined,
  body: (plane: Plane) => Promise<void>,
  rowId?: string,
): Promise<void> {
  const model = await startModelServer({ promptTokens: PROMPT_TOKENS });
  let web: WebPlane | undefined;
  const contexts: BrowserContext[] = [];
  await withTeardown(async () => {
    web = await openWebPlane({
      sources: [packageDir],
      ...(row === undefined ? {} : { patch: profilePatch(model.baseURL, row, rowId) }),
      env: { DSHA_LOCAL_KEY: "local-test-key" },
    });
    const opened = web;
    await body({
      web: opened,
      model,
      page: async () => {
        const context = await getBrowser().newContext();
        contexts.push(context);
        return await context.newPage();
      },
    });
  }, [
    async () => {
      for (const context of contexts) await context.close();
    },
    async () => await web?.close(),
    async () => await model.close(),
  ]);
}

/** Open this package's section and wait until it has read the host's row. */
export async function openSection(page: Page, plane: Plane): Promise<void> {
  await openSettingsSection(page, plane.web.pageUrl, copy["nav"] ?? "", SECTION);
  await page.locator(`${SECTION} [role=switch]`).waitFor({ state: "visible", timeout: 20_000 });
}

interface PageSnapshot {
  readonly pages: number;
  readonly title: string;
  readonly intro: string;
  readonly switchChecked: string;
  readonly switchDisabled: boolean;
  readonly switchClass: string;
  readonly defaultLimit: string;
  readonly saveDisabled: boolean;
  readonly discardDisabled: boolean;
  readonly styleLength: number;
  readonly rows: ReadonlyArray<{ route: string; reading: string; value: string }>;
}

/** Read the rendered section straight out of the live page. */
export async function readPage(page: Page): Promise<PageSnapshot> {
  const raw: unknown = await page.evaluate(`(() => {
    const root = document.querySelector("section.dsha-page");
    const toggle = root?.querySelector("[role=switch]");
    const inputs = [...(root?.querySelectorAll("input") ?? [])];
    const byLabel = (label) =>
      inputs.find((element) => element.getAttribute("aria-label") === label)?.value ?? null;
    const button = (text) =>
      [...(root?.querySelectorAll("button") ?? [])].find(
        (element) => (element.textContent ?? "").trim() === text,
      );
    return JSON.stringify({
      pages: document.querySelectorAll("section.dsha-page").length,
      title: root?.querySelector(".dsha-title")?.textContent?.trim() ?? "",
      intro: root?.querySelector(".dsha-intro")?.textContent?.trim() ?? "",
      switchChecked: toggle?.getAttribute("aria-checked") ?? "",
      switchDisabled: toggle?.disabled ?? null,
      switchClass: String(toggle?.className ?? ""),
      defaultLimit: byLabel(${JSON.stringify(copy["defaultLimit"])}),
      saveDisabled: button(${JSON.stringify(copy["save"])})?.disabled ?? null,
      discardDisabled: button(${JSON.stringify(copy["discard"])})?.disabled ?? null,
      styleLength: (root?.querySelector("style")?.textContent ?? "").length,
      rows: [...(root?.querySelectorAll(".dsha-item") ?? [])]
        .filter((item) => item.querySelector(".dsha-route") !== null)
        .map((item) => ({
          route: item.querySelector(".dsha-route")?.textContent?.trim() ?? "",
          reading: item.querySelector(".dsha-hint")?.textContent?.trim() ?? "",
          value: item.querySelector("input")?.value ?? "",
        })),
    });
  })()`);
  return JSON.parse(String(raw)) as PageSnapshot;
}

/** Poll for the section's settled feedback instead of its transient "Saving…" copy. */
export async function settledNotice(page: Page, expected: string): Promise<void> {
  await expect
    .poll(async () => await page.locator(`${SECTION} [role=status]`).first().textContent(), {
      timeout: 20_000,
    })
    .toBe(expected);
}

export async function switchState(page: Page): Promise<string | null> {
  return await page.locator(`${SECTION} [role=switch]`).first().getAttribute("aria-checked");
}

export async function save(page: Page): Promise<void> {
  await page
    .locator(`${SECTION} button`, { hasText: copy["save"] ?? "" })
    .first()
    .click({ timeout: 10_000 });
}

/** Open a session in the plane's workspace and complete one real turn. */
export async function completeTurn(page: Page, plane: Plane): Promise<void> {
  await openLiveSession(page, plane.web.pageUrl, plane.web.workspace);
  // A blank session renders the composer as the host's "hero"; the dock slot is
  // not part of it yet.
  expect(await page.locator(STATUS).count()).toBe(0);
  const before = plane.model.completions();
  await submitComposer(page, "hello");
  await expect.poll(() => plane.model.completions(), { timeout: 30_000 }).toBeGreaterThan(before);
  await page.locator("[data-composer-dock]").first().waitFor({ state: "visible", timeout: 30_000 });
}
