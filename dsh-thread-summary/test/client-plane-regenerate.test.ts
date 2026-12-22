import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { closeAll, packageDir, TEST_TIMEOUT } from "./client-plane-support.ts";
import {
  localProviders,
  MODEL_API_KEY,
  MODEL_API_KEY_ENV,
  startModelServer,
  streamText,
} from "./model-server.ts";
import type { ModelServer } from "./model-server.ts";
import {
  assertFreshBuild,
  launchBrowser,
  openLiveSession,
  openWebPlane,
  type WebPlane,
} from "./web-plane.ts";

const PROMPT = "Hello there. Here is some background. Please repair the logout redirect";

beforeAll(() => {
  assertFreshBuild(packageDir);
});

describe("regenerating a title from the session menu", { timeout: TEST_TIMEOUT }, () => {
  let server: ModelServer | undefined;
  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  let page: Page;
  const userHome = mkdtempSync(join(tmpdir(), "dsh-thread-summary-home-"));
  const workspace = join(userHome, "summary-workspace");
  /** What the endpoint answers to title requests; undefined makes it fail. */
  let title: string | undefined;
  const titleRequests: string[] = [];

  beforeAll(async () => {
    mkdirSync(workspace);
    server = await startModelServer();
    // The conversation and the titles share one endpoint; tell them apart by their instructions.
    for (let reply = 0; reply < 20; reply += 1) {
      server.enqueue((exchange) => {
        const body = JSON.stringify(exchange.request.body);
        if (!body.includes("single-line task title")) return streamText(["Done"])(exchange);
        titleRequests.push(body);
        if (title === undefined) {
          exchange.status(400, { error: { message: "title model is offline" } });
          return;
        }
        return streamText([title])(exchange);
      });
    }
    plane = await openWebPlane([packageDir], {
      patch: [
        { id: "llm-pi-ai", config: { providers: localProviders(server.baseURL) } },
        { id: "agent-default-model", config: { provider: "local", model: "summary-model" } },
        // Automatic titles are off: only the menu entry asks the title model.
        { id: "thread-summary", config: { enabled: false, model: "local/summary-model" } },
      ],
      env: { [MODEL_API_KEY_ENV]: MODEL_API_KEY, HOME: userHome },
    });
    browser = await launchBrowser();
    page = await browser.newPage();
    await openLiveSession(page, plane.pageUrl, workspace);
    await page.locator('div[contenteditable="true"]').first().click();
    await page.keyboard.type(PROMPT);
    await page.keyboard.press("Enter");
    await row("Hello there. Here is some").waitFor({ timeout: 30_000 });
  }, 240_000);

  afterAll(async () => {
    await closeAll(browser, plane, server);
    rmSync(userHome, { recursive: true, force: true });
  }, 30_000);

  /** The sidebar row carrying `name`. */
  const row = (name: string) =>
    page.locator("aside, nav, [class*=sidebar i]").getByText(name).first();
  const entry = () =>
    page.getByRole("menuitem", { name: /Regenerat|Title not changed/u, includeHidden: false });
  const openMenu = async (name: string): Promise<void> => {
    await row(name).click({ button: "right", timeout: 10_000 });
    await entry().waitFor({ timeout: 10_000 });
  };

  it("names the session from the whole first prompt, even with automatic titles off", async () => {
    expect(titleRequests).toHaveLength(0);
    title = "Repair logout redirect";
    await openMenu("Hello there. Here is some");
    expect((await entry().textContent())?.trim()).toBe("Regenerate title");
    await entry().click();
    await row("Repair logout redirect").waitFor({ timeout: 15_000 });
    await expect.poll(async () => await entry().count(), { timeout: 5_000 }).toBe(0);
    expect(titleRequests).toHaveLength(1);
    expect(titleRequests[0]).toContain(PROMPT);
  });

  it("keeps the title and reports the reason when the model fails, then retries", async () => {
    title = undefined;
    await openMenu("Repair logout redirect");
    await entry().click();
    await expect
      .poll(async () => (await entry().textContent())?.trim(), { timeout: 15_000 })
      .toBe("Title not changed. Try again");
    expect(await entry().locator("[title]").getAttribute("title")).toContain(
      "title model is offline",
    );
    expect(await row("Repair logout redirect").count()).toBe(1);

    title = "Fix logout";
    await entry().click();
    await row("Fix logout").waitFor({ timeout: 15_000 });
  });

  it("resumes a session the restarted host has not loaded", async () => {
    await plane!.restart();
    await page.goto(plane!.pageUrl, { waitUntil: "load" });
    await row("Fix logout").waitFor({ timeout: 30_000 });
    title = "Restore logout redirect";
    await openMenu("Fix logout");
    await entry().click();
    await row("Restore logout redirect").waitFor({ timeout: 30_000 });
    expect(titleRequests.at(-1)).toContain(PROMPT);
  }, 90_000);
});
