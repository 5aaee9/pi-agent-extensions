import { afterAll, beforeAll, expect } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright";

import { DICT } from "../src/client/dictionary.ts";
import { SUGGEST_PATH, SUGGESTION_INSTRUCTIONS } from "../src/host/constants.ts";
import { startModelServer, type Exchange, type ModelServer } from "./model-server.ts";
import {
  assertFreshBuild,
  launchBrowser,
  LOCAL_KEY_REF,
  localModelPatch,
  openLiveSession,
  openSettingsSheet,
  openWebPlane,
  type WebPlane,
} from "./web-plane.ts";

const packageDir = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
export const ROW = "section.dsh-prompt-suggestions";
const SWITCH = `${ROW} [role=switch]`;
const GHOST = "[data-prompt-suggestions]";
export const EDITOR = 'div[contenteditable="true"]';
export const SUGGESTION = "Add a regression test";
export const copy = DICT.en;

interface ModelScript {
  /** What the endpoint suggests next. */
  suggestion: string;
  holdMain: boolean;
  holdSuggestion: boolean;
  readonly held: Exchange[];
  readonly suggestions: Exchange[];
  readonly mains: Exchange[];
}

function kindOf(exchange: Exchange): "suggestion" | "main" | "other" {
  const messages = exchange.request.body["messages"];
  const first = Array.isArray(messages) ? (messages[0] as { content?: unknown }) : undefined;
  if (first?.content === SUGGESTION_INSTRUCTIONS) return "suggestion";
  return Array.isArray(exchange.request.body["tools"]) ? "main" : "other";
}

export function reply(exchange: Exchange, text: string): void {
  exchange.chunk({ role: "assistant", content: text });
  exchange.chunk({}, "stop");
  exchange.done();
}

/** Holds one direction of a page's traffic back, as a busy page or a slow connection would. */
interface Gate {
  close(): void;
  open(): void;
  /** Resolves at once while open, otherwise when the gate next opens. */
  pass(): Promise<void>;
}

function createGate(): Gate {
  let release = (): void => {};
  let opened = Promise.resolve();
  return {
    close: () => void (opened = new Promise((resolve) => (release = resolve))),
    open: () => release(),
    pass: () => opened,
  };
}

interface GatedSession {
  readonly page: Page;
  /** The page's questions to this package's Host half. */
  readonly queries: Gate;
  /** What the Host tells the page, such as that a reply ended. */
  readonly events: Gate;
}

interface ComposerContract {
  readonly anchors: number;
  readonly anchorLabel: string;
  readonly anchorHidden: boolean;
  readonly anchorAriaHidden: string;
  readonly cardFound: boolean;
  readonly editorEditable: string;
  readonly placeholderText: string;
  readonly placeholderVisibility: string;
  readonly ghostVisible: boolean;
  readonly ghostText: string;
  readonly ghostHint: string;
  readonly draft: string;
}

interface ClientPlaneHarness {
  readonly script: ModelScript;
  live(): { plane: WebPlane; browser: Browser };
  newPage(): Promise<Page>;
  closePages(): Promise<void>;
  readRow(page: Page): Promise<{
    rows: number;
    title: string;
    description: string;
    hint: string;
    status: string;
    tone: string;
    switchChecked: string;
    switchDisabled: boolean;
    switchClass: string;
    switchLabel: string;
    styleLength: number;
  }>;
  rowSettled(page: Page): Promise<void>;
  toggleAndSettle(page: Page): Promise<string>;
  ensureSwitch(enabled: boolean): Promise<void>;
  readComposer(page: Page): Promise<ComposerContract>;
  freshSession(): Promise<Page>;
  /** A new session behind open gates, once its composer has asked the Host. */
  gatedSession(): Promise<GatedSession>;
  sendPrompt(page: Page, text: string): Promise<void>;
  turnWithSuggestion(page: Page): Promise<void>;
  holdsFor(
    page: Page,
    check: (composer: ComposerContract) => boolean,
    what: string,
    forMs?: number,
  ): Promise<void>;
  ghostStaysHidden(page: Page): Promise<void>;
}

export function createClientPlaneHarness(): ClientPlaneHarness {
  const script: ModelScript = {
    suggestion: SUGGESTION,
    holdMain: false,
    holdSuggestion: false,
    held: [],
    suggestions: [],
    mains: [],
  };

  let plane: WebPlane | undefined;
  let browser: Browser | undefined;
  let server: ModelServer | undefined;
  let contexts: BrowserContext[] = [];
  let workspaces = 0;

  beforeAll(async () => {
    assertFreshBuild(packageDir);
    server = await startModelServer((exchange) => {
      const kind = kindOf(exchange);
      if (kind === "suggestion") {
        script.suggestions.push(exchange);
        if (script.holdSuggestion) script.held.push(exchange);
        else reply(exchange, script.suggestion);
        return;
      }
      if (kind === "main") {
        script.mains.push(exchange);
        if (script.holdMain) {
          script.held.push(exchange);
          exchange.chunk({ role: "assistant" });
        } else reply(exchange, "Done.");
        return;
      }
      reply(exchange, "Session title");
    });
    plane = await openWebPlane([packageDir], {
      patch: localModelPatch(server.baseURL),
      env: { [LOCAL_KEY_REF]: "local-endpoint-key" },
    });
    browser = await launchBrowser();
  }, 300_000);

  afterAll(async () => {
    const failures: unknown[] = [];
    for (const step of [
      async () => {
        for (const context of contexts) await context.close();
      },
      async () => browser?.close(),
      async () => plane?.close(),
      async () => server?.close(),
    ]) {
      try {
        await step();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, "web-plane teardown failed");
    }
  }, 60_000);

  const live = (): { plane: WebPlane; browser: Browser } => {
    if (plane === undefined || browser === undefined)
      throw new Error("the web plane did not start");
    return { plane, browser };
  };

  const newPage = async (): Promise<Page> => {
    const context = await live().browser.newContext();
    contexts.push(context);
    return await context.newPage();
  };

  const closePages = async (): Promise<void> => {
    const open = contexts;
    contexts = [];
    for (const context of open) await context.close();
  };

  const readRow = async (page: Page) => {
    const raw: unknown = await page.evaluate(`(() => {
      const row = document.querySelector("${ROW}");
      const toggle = row?.querySelector("[role=switch]");
      const text = (selector) => row?.querySelector(selector)?.textContent?.trim() ?? "";
      return JSON.stringify({
        rows: document.querySelectorAll("${ROW}").length,
        title: text("h3.dsh-prompt-suggestions-title"),
        description: text(".dsh-prompt-suggestions-description"),
        hint: text(".dsh-prompt-suggestions-hint"),
        status: text("[role=status]"),
        tone: row?.querySelector("[role=status]")?.getAttribute("data-tone") ?? "",
        switchChecked: toggle?.getAttribute("aria-checked") ?? "",
        switchDisabled: toggle === null || toggle === undefined ? true : toggle.disabled === true || toggle.getAttribute("aria-disabled") === "true",
        switchClass: String(toggle?.className ?? ""),
        switchLabel: toggle?.getAttribute("aria-label") ?? "",
        styleLength: row?.querySelector("style")?.textContent?.length ?? 0,
      });
    })()`);
    return JSON.parse(String(raw)) as {
      rows: number;
      title: string;
      description: string;
      hint: string;
      status: string;
      tone: string;
      switchChecked: string;
      switchDisabled: boolean;
      switchClass: string;
      switchLabel: string;
      styleLength: number;
    };
  };

  const rowSettled = async (page: Page): Promise<void> => {
    await page.locator(`${ROW}[aria-busy="false"]`).waitFor({ state: "visible", timeout: 20_000 });
  };

  const toggleAndSettle = async (page: Page): Promise<string> => {
    await page.locator(SWITCH).first().click({ timeout: 10_000 });
    await rowSettled(page);
    return (await readRow(page)).status;
  };

  const ensureSwitch = async (enabled: boolean): Promise<void> => {
    const page = await newPage();
    await openSettingsSheet(page, live().plane.pageUrl, ROW);
    await rowSettled(page);
    if ((await readRow(page)).switchChecked !== String(enabled)) {
      const status = await toggleAndSettle(page);
      if (status !== copy.saved) throw new Error(`could not set the switch: ${status}`);
    }
    expect((await readRow(page)).switchChecked).toBe(String(enabled));
    await page.context().close();
    contexts = contexts.filter((context) => context !== page.context());
  };

  const readComposer = async (page: Page): Promise<ComposerContract> => {
    const raw: unknown = await page.evaluate(`(() => {
      const anchor = document.querySelector("[data-prompt-suggestions-anchor]");
      const card = anchor?.closest("[data-composer-card]") ?? null;
      const editor = card?.querySelector('[contenteditable="true"]') ?? null;
      const placeholder = card?.querySelector("[data-composer-placeholder]") ?? null;
      const ghost = [...document.querySelectorAll("${GHOST}")].find(
        (element) => element.isConnected && element.style.display !== "none",
      );
      return JSON.stringify({
        anchors: document.querySelectorAll("[data-prompt-suggestions-anchor]").length,
        anchorLabel: anchor?.getAttribute("data-prompt-suggestions-anchor") ?? "",
        anchorHidden: anchor?.hasAttribute("hidden") ?? false,
        anchorAriaHidden: anchor?.getAttribute("aria-hidden") ?? "",
        cardFound: card !== null,
        editorEditable: editor?.getAttribute("contenteditable") ?? "",
        placeholderText: placeholder?.textContent?.trim() ?? "",
        placeholderVisibility:
          placeholder === null ? "" : getComputedStyle(placeholder).visibility,
        ghostVisible: ghost !== undefined,
        ghostText: ghost?.firstElementChild?.textContent ?? "",
        ghostHint: ghost?.lastElementChild?.textContent ?? "",
        draft: editor?.textContent ?? "",
      });
    })()`);
    return JSON.parse(String(raw)) as ComposerContract;
  };

  const openSession = async (page: Page): Promise<Page> => {
    workspaces += 1;
    const workspace = live().plane.addWorkspace(`dsh-ps-workspace-${String(workspaces)}`);
    await openLiveSession(page, live().plane.pageUrl, workspace);
    return page;
  };

  const freshSession = async (): Promise<Page> => await openSession(await newPage());

  const gatedSession = async (): Promise<GatedSession> => {
    const page = await newPage();
    const queries = createGate();
    const events = createGate();
    let answered = false;
    page.on("requestfinished", (request) => {
      if (request.url().endsWith(SUGGEST_PATH)) answered = true;
    });
    await page.route(`**${SUGGEST_PATH}`, async (route) => {
      await queries.pass();
      await route.continue();
    });
    await page.routeWebSocket("**/api/remote.mux", (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => void events.pass().then(() => socket.send(message)));
    });
    await openSession(page);
    await expect
      .poll(() => answered, { timeout: 10_000, message: "the open composer asked the Host" })
      .toBe(true);
    return { page, queries, events };
  };

  const sendPrompt = async (page: Page, text: string): Promise<void> => {
    await page.locator(EDITOR).first().click({ timeout: 10_000 });
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await readComposer(page)).draft, { timeout: 10_000 }).toBe("");
  };

  const turnWithSuggestion = async (page: Page): Promise<void> => {
    await sendPrompt(page, "Fix the login redirect");
    await expect
      .poll(async () => (await readComposer(page)).ghostText, { timeout: 30_000 })
      .toBe(SUGGESTION);
  };

  const holdsFor = async (
    page: Page,
    check: (composer: ComposerContract) => boolean,
    what: string,
    forMs = 2_000,
  ): Promise<void> => {
    const deadline = Date.now() + forMs;
    while (Date.now() < deadline) {
      if (!check(await readComposer(page))) throw new Error(`${what} did not hold`);
      await page.waitForTimeout(250);
    }
  };

  const ghostStaysHidden = async (page: Page): Promise<void> => {
    await holdsFor(page, (composer) => !composer.ghostVisible, "the ghost staying hidden");
  };

  return {
    script,
    live,
    newPage,
    closePages,
    readRow,
    rowSettled,
    toggleAndSettle,
    ensureSwitch,
    readComposer,
    freshSession,
    gatedSession,
    sendPrompt,
    turnWithSuggestion,
    holdsFor,
    ghostStaysHidden,
  };
}
