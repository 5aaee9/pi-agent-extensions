import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createAgentSession,
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type ExtensionUIContext,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";
import { expect, it, onTestFinished } from "vitest";

const extensionPath = fileURLToPath(new URL("../index.ts", import.meta.url));

/** Keeps the widget the extension registers, so a test can draw it as Pi does. */
function widgetScreen(): { ui: ExtensionUIContext; draw: () => string } {
  const theme = {
    fg: (_color: string, text: string) => text,
    strikethrough: (text: string) => text,
  } as unknown as Theme;
  const tui = { requestRender: () => undefined } as unknown as TUI;
  let widget: Component | undefined;
  const ui = {
    theme,
    setWidget: (_key: string, factory?: (host: TUI, theme: Theme) => Component) => {
      widget = factory?.(tui, theme);
    },
  } as unknown as ExtensionUIContext;
  return { ui, draw: () => widget?.render(80).join("\n") ?? "" };
}

it("keeps completed rows while a child session runs, and hides them on the next foreground run", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-todo-child-"));
  const sessions: AgentSession[] = [];
  onTestFinished(async () => {
    for (const session of sessions.reverse()) {
      await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
      session.dispose();
    }
    await rm(directory, { recursive: true, force: true });
  });
  const settingsManager = SettingsManager.inMemory();
  // A child session that reuses its parent's loader shares the extension instance.
  const resourceLoader = new DefaultResourceLoader({
    cwd: directory,
    agentDir: directory,
    settingsManager,
    additionalExtensionPaths: [extensionPath],
  });
  await resourceLoader.reload();
  expect(resourceLoader.getExtensions().errors).toEqual([]);
  const start = async (uiContext?: ExtensionUIContext): Promise<AgentSession> => {
    const sessionManager = SessionManager.inMemory(directory);
    if (uiContext !== undefined) {
      sessionManager.appendCustomEntry("rpiv-todo-state", {
        tasks: [
          { id: 1, subject: "First draft", status: "completed" },
          { id: 2, subject: "Publish", status: "pending" },
        ],
        nextId: 3,
      });
    }
    const { session } = await createAgentSession({
      cwd: directory,
      agentDir: directory,
      settingsManager,
      resourceLoader,
      sessionManager,
    });
    sessions.push(session);
    await session.bindExtensions(uiContext === undefined ? {} : { uiContext, mode: "tui" });
    return session;
  };

  const screen = widgetScreen();
  const foreground = await start(screen.ui);
  const child = await start();
  expect(screen.draw()).toContain("First draft");

  await child.extensionRunner.emit({ type: "agent_start" });
  expect(screen.draw()).toContain("First draft");

  await foreground.extensionRunner.emit({ type: "agent_start" });
  expect(screen.draw()).not.toContain("First draft");
  expect(screen.draw()).toContain("Publish");
});
