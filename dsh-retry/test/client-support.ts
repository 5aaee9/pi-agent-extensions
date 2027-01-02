import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Browser, BrowserContext, Page } from "playwright";
import { afterAll, afterEach, beforeAll, expect } from "vitest";

import { startModelServer, type ModelServer } from "./model-server.ts";
import { finish, type Script } from "./replies.ts";
import {
  assertFreshBuild,
  launchBrowser,
  openLiveSession,
  openWebPlane,
  type WebPlane,
} from "./web-plane.ts";

const packageDir = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");

export const PILL = ".retry-pill";
export const DIALOG = ".retry-dialog";
export const PAGE = ".retry-page";
export const FORM = "[data-retry-form]";
export const LOCAL_KEY_REF = "DSH_RETRY_LOCAL_KEY";

export interface ClientPlane {
  readonly plane: WebPlane;
  /** Open a new session whose requests are answered by these scripts. */
  openSession(prompt: string, ...scripts: Script[]): Promise<Page>;
  /** A fresh browser context page. */
  newPage(): Promise<Page>;
}

/** Row config real `dsh web` boots with: local model route plus this plugin's policy. */
export function localRetryPatch(baseURL: string, retryConfig?: Record<string, unknown>): string {
  const config = retryConfig ?? {
    maxRetries: 3,
    initialDelayMs: 800,
    maxDelayMs: 4000,
    jitterRatio: 0,
    maxElapsedMs: 60_000,
  };
  return `- id: llm-pi-ai
  config:
    providers:
      local:
        displayName: Local endpoint
        api: openai-completions
        baseURL: ${JSON.stringify(baseURL)}
        apiKeyEnv: ${LOCAL_KEY_REF}
        retryPolicy: { mode: normal, maxRetries: 0 }
        models:
          - id: local-model
- id: agent-default-model
  config:
    provider: local
    model: local-model
- id: retry
  config:
${JSON.stringify(config, null, 2)
  .split("\n")
  .map((line) => `    ${line}`)
  .join("\n")}
`;
}

/** One real `dsh web` server, model endpoint and browser for a test file. */
export function useClientPlane(retryConfig?: Record<string, unknown>): () => ClientPlane {
  let server: ModelServer | undefined;
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  let contexts: BrowserContext[] = [];
  let scripts: Script[] = [];
  let sessions = 0;

  beforeAll(async () => {
    assertFreshBuild();
    server = await startModelServer(async (exchange) => {
      // Session titles are generated without tools and are not part of a turn.
      const script = Array.isArray(exchange.request.body["tools"]) ? scripts.shift() : undefined;
      if (script !== undefined) return await script(exchange);
      exchange.chunk({ role: "assistant", content: "Title" });
      exchange.chunk({}, "stop");
      exchange.done();
    });
    plane = await openWebPlane({
      sources: [packageDir],
      patch: localRetryPatch(server.baseURL, retryConfig),
      env: { [LOCAL_KEY_REF]: "local-endpoint-key" },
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
      const context = await live.browser.newContext({ locale: "en-US" });
      contexts.push(context);
      return await context.newPage();
    };
    return {
      plane,
      newPage,
      async openSession(prompt, ...next) {
        scripts = next;
        sessions += 1;
        const page = await newPage();
        const workspace = join(live.plane.home, "user", `retry-${String(sessions)}`);
        mkdirSync(workspace, { recursive: true });
        await openLiveSession(page, live.plane.pageUrl, workspace);
        await page.locator('div[contenteditable="true"]').first().click({ timeout: 15_000 });
        await page.keyboard.type(prompt);
        await page.keyboard.press("Enter");
        return page;
      },
    };
  };
}

/** A script that fails HTTP 503 once (code SERVER: in the default eligible set). */
export function serverError(message = "upstream unavailable"): Script {
  return async (exchange) => {
    exchange.fail(503, message);
  };
}

/** A successful streamed reply. */
export function replyOk(text = "Recovered reply"): Script {
  return async (exchange) => {
    exchange.chunk({ role: "assistant", content: text });
    finish(exchange, 10);
  };
}

/** A script that cuts the stream before any terminal chunk: classified TRANSPORT. */
export function truncated(): Script {
  return async (exchange) => {
    exchange.chunk({ role: "assistant", content: "partial" });
    exchange.end();
  };
}

/** Wait for a predicate to hold, polling. */
export async function until<T>(
  read: () => Promise<T>,
  check: (value: T) => boolean,
  timeout = 30_000,
): Promise<T> {
  let last: T | undefined;
  await expect
    .poll(
      async () => {
        last = await read();
        return check(last);
      },
      { timeout, interval: 100 },
    )
    .toBe(true);
  return last as T;
}
