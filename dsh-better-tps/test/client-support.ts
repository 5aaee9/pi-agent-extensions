import { fileURLToPath } from "node:url";

import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, expect } from "vitest";

import { startModelServer, type ModelServer } from "./model-server.ts";
import { finish, type Script } from "./replies.ts";
import {
  assertFreshBuild,
  launchBrowser,
  LOCAL_KEY_REF,
  localModelPatch,
  openLiveSession,
  openWebPlane,
  type WebPlane,
} from "./web-plane.ts";

const packageDir = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");

export const CONTROL = '[data-composer-stat="activity"]';

export interface ClientPlane {
  readonly plane: WebPlane;
  /** Open a new session whose requests are answered by these scripts. */
  openSession(...scripts: Script[]): Promise<Page>;
  /** Load the page again and return to its session. */
  newPage(): Promise<Page>;
}

/** One real `dsh web` server, model endpoint and browser for a test file. */
export function useClientPlane(prepare?: (home: string) => void): () => ClientPlane {
  let server: ModelServer | undefined;
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  let contexts: BrowserContext[] = [];
  let scripts: Script[] = [];
  let sessions = 0;

  beforeAll(async () => {
    assertFreshBuild(packageDir);
    server = await startModelServer(async (exchange) => {
      // Session titles are generated without tools and are not part of a turn.
      const script = Array.isArray(exchange.request.body["tools"]) ? scripts.shift() : undefined;
      if (script !== undefined) return await script(exchange);
      exchange.chunk({ role: "assistant", content: "Title" });
      finish(exchange, 1);
    });
    plane = await openWebPlane([packageDir], {
      patch: localModelPatch(server.baseURL),
      env: { [LOCAL_KEY_REF]: "local-endpoint-key" },
      prepare,
    });
    browser = await launchBrowser();
  }, 300_000);

  afterEach(async () => {
    scripts = [];
    for (const context of contexts.splice(0)) await context.close();
  });

  afterAll(async () => {
    const results = await Promise.allSettled([browser?.close(), plane?.close(), server?.close()]);
    const failures = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason as unknown] : [],
    );
    if (failures.length > 0) throw new AggregateError(failures, "web plane teardown failed");
  }, 60_000);

  return () => {
    if (plane === undefined || browser === undefined) throw new Error("the web plane is not up");
    const live = { plane, browser };
    const newPage = async (): Promise<Page> => {
      const context = await live.browser.newContext();
      contexts.push(context);
      return await context.newPage();
    };
    return {
      plane,
      newPage,
      async openSession(...next) {
        scripts = next;
        sessions += 1;
        const page = await newPage();
        const workspace = live.plane.addWorkspace(`better-tps-${String(sessions)}`);
        await openLiveSession(page, live.plane.pageUrl, workspace);
        return page;
      },
    };
  };
}

export async function send(page: Page, prompt: string): Promise<void> {
  await page.locator('div[contenteditable="true"]').first().click({ timeout: 10_000 });
  await page.keyboard.type(prompt);
  await page.keyboard.press("Enter");
}

/**
 * The control as `state|field=text|…`, or an empty string while it is absent. Each
 * field's text parts are joined by spaces, and a burst icon reads `burst`.
 */
export async function status(page: Page): Promise<string> {
  const control = page.locator(CONTROL);
  if ((await control.count()) === 0) return "";
  return await control.first().evaluate((element) => {
    const read = (node: Node): string[] => {
      if (node instanceof SVGElement) return node.dataset["icon"] === "burst" ? ["burst"] : [];
      if (node instanceof Text) return [node.data];
      return [...node.childNodes].flatMap(read);
    };
    const fields = [...element.querySelectorAll<HTMLElement>("[data-field]")].map(
      (field) => `${field.dataset["field"] ?? ""}=${read(field).join(" ")}`,
    );
    return [element.getAttribute("data-state"), ...fields].join("|");
  });
}

/** Wait until the status line matches and return it. */
export async function until(page: Page, pattern: RegExp, timeout = 20_000): Promise<string> {
  let last = "";
  await expect
    .poll(async () => (last = await status(page)), { timeout, interval: 100 })
    .toMatch(pattern);
  return last;
}
