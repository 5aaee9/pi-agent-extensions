import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type ExtensionFactory,
  type ExtensionUIContext,
  type SessionEntry,
} from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import {
  LOCAL_MODEL,
  LOCAL_PROVIDER,
  conversationOf,
  startModelServer,
  writeModelsJson,
  type ModelServer,
} from "./model-server.ts";

const extensionPath = fileURLToPath(new URL("../index.ts", import.meta.url));
const LOCAL = `${LOCAL_PROVIDER}/${LOCAL_MODEL}`;

type SessionMessage = Parameters<SessionManager["appendMessage"]>[0];

interface Notification {
  readonly message: string;
  readonly type: "info" | "warning" | "error" | undefined;
}

const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
  },
};

function userMessage(text = "Do the task"): SessionMessage {
  return {
    role: "user",
    content: text,
    timestamp: 1,
  };
}

function assistantMessage(
  stopReason: "stop" | "aborted" | "error",
  provider = "anthropic",
  model = "claude-sonnet",
): SessionMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text: "Partial work" }],
    api: "anthropic-messages",
    provider,
    model,
    usage,
    stopReason,
    ...(stopReason === "error" ? { errorMessage: "429: Provider returned error" } : {}),
    timestamp: 2,
  };
}

function retryMarkers(entries: readonly SessionEntry[]): readonly SessionEntry[] {
  return entries.filter(
    (entry) => entry.type === "custom_message" && entry.customType === "pi-continue:retry",
  );
}

function lastStopReason(entries: readonly SessionEntry[]): string | undefined {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (entry?.type === "message" && entry.message.role === "assistant") {
      return entry.message.stopReason;
    }
  }
  return undefined;
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

interface RealSessionHarness {
  readonly session: AgentSession;
  readonly server: ModelServer;
  readonly notifications: readonly Notification[];
  press(key: "f5" | "alt+r"): Promise<void>;
  retryMarkers(): readonly SessionEntry[];
  lastStopReason(): string | undefined;
}

interface RealSessionOptions {
  readonly build?: (session: SessionManager) => void;
  readonly extensionFactories?: readonly ExtensionFactory[];
}

async function withRealSession(
  options: RealSessionOptions,
  run: (harness: RealSessionHarness) => Promise<void>,
): Promise<void> {
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  const previousOffline = process.env.PI_OFFLINE;
  const agentDir = await mkdtemp(join(tmpdir(), "pi-continue-agent-"));
  const projectDir = await mkdtemp(join(tmpdir(), "pi-continue-project-"));
  const server = await startModelServer();
  let session: AgentSession | undefined;

  try {
    process.env.PI_CODING_AGENT_DIR = agentDir;
    process.env.PI_OFFLINE = "1";
    await writeModelsJson(agentDir, server.baseUrl);
    await writeFile(
      join(agentDir, "settings.json"),
      `${JSON.stringify({ compaction: { keepRecentTokens: 100 } }, null, 2)}\n`,
    );

    const modelRuntime = await ModelRuntime.create({
      authPath: join(agentDir, "auth.json"),
      modelsPath: join(agentDir, "models.json"),
    });
    const model = modelRuntime.getModel(LOCAL_PROVIDER, LOCAL_MODEL);
    if (!model) throw new Error(`Model ${LOCAL} is missing`);

    const settingsManager = SettingsManager.create(projectDir, agentDir);
    const resourceLoader = new DefaultResourceLoader({
      cwd: projectDir,
      agentDir,
      settingsManager,
      additionalExtensionPaths: [extensionPath],
      extensionFactories: [...(options.extensionFactories ?? [])],
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await resourceLoader.reload();
    const loaded = resourceLoader.getExtensions();
    const expectedCount = 1 + (options.extensionFactories?.length ?? 0);
    if (loaded.errors.length > 0 || loaded.extensions.length !== expectedCount) {
      throw new Error(`Extension load failed: ${JSON.stringify(loaded.errors)}`);
    }

    const sessionManager = SessionManager.inMemory(projectDir);
    if (options.build) {
      options.build(sessionManager);
    } else {
      sessionManager.appendMessage(userMessage());
      sessionManager.appendMessage(assistantMessage("aborted"));
    }

    const created = await createAgentSession({
      cwd: projectDir,
      agentDir,
      model,
      modelRuntime,
      settingsManager,
      sessionManager,
      resourceLoader,
      noTools: "all",
    });
    session = created.session;

    const notifications: Notification[] = [];
    const uiContext: ExtensionUIContext = {
      ...session.extensionRunner.getUIContext(),
      notify: (message, type) => {
        notifications.push({ message, type });
      },
    };
    await session.bindExtensions({
      uiContext,
      mode: "tui",
      commandContextActions: {
        waitForIdle: () => session!.waitForIdle(),
        newSession: async () => ({ cancelled: false }),
        fork: async () => ({ cancelled: false }),
        navigateTree: async () => ({ cancelled: false }),
        switchSession: async () => ({ cancelled: false }),
        reload: async () => {
          await session!.reload();
        },
      },
    });

    const press = async (key: "f5" | "alt+r"): Promise<void> => {
      const shortcut = session!.extensionRunner.getShortcuts({}).get(key);
      if (!shortcut) throw new Error(`Shortcut ${key} is not registered`);
      await shortcut.handler(session!.extensionRunner.createContext());
    };

    await run({
      session,
      server,
      notifications,
      press,
      retryMarkers: () => retryMarkers(session!.sessionManager.getBranch()),
      lastStopReason: () => lastStopReason(session!.sessionManager.getBranch()),
    });
  } finally {
    session?.dispose();
    await server.close();
    await rm(agentDir, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
    restoreEnv("PI_CODING_AGENT_DIR", previousAgentDir);
    restoreEnv("PI_OFFLINE", previousOffline);
  }
}

describe("continueTurn reentrancy", () => {
  it("deduplicates synchronous double-presses and still retries a subsequent interruption", async () => {
    await withRealSession(
      {},
      async ({
        session,
        server,
        notifications,
        press,
        retryMarkers: markers,
        lastStopReason: stopReason,
      }) => {
        await Promise.all([press("f5"), press("alt+r")]);
        await session.waitForIdle();

        expect(markers()).toHaveLength(1);
        expect(notifications).toEqual([
          {
            message: `Retrying interrupted or failed work with ${LOCAL} (previously anthropic/claude-sonnet)`,
            type: "info",
          },
        ]);
        expect(server.requests).toHaveLength(1);
        expect(conversationOf(server.requests[0])).toEqual([
          { role: "user", content: "Do the task" },
        ]);
        expect(stopReason()).toBe("stop");

        // A later real interruption on the same session must still retry normally.
        const releaseAborted = server.holdNext();
        const interruptedPrompt = session.prompt("Second task");
        await server.waitForRequests(2);
        await session.abort();
        releaseAborted();
        await interruptedPrompt;
        await session.waitForIdle();
        expect(stopReason()).toBe("aborted");

        await press("f5");
        await session.waitForIdle();

        expect(markers()).toHaveLength(2);
        expect(notifications).toEqual([
          {
            message: `Retrying interrupted or failed work with ${LOCAL} (previously anthropic/claude-sonnet)`,
            type: "info",
          },
          {
            message: `Retrying interrupted or failed work with ${LOCAL}`,
            type: "info",
          },
        ]);
        expect(server.requests).toHaveLength(3);
        expect(stopReason()).toBe("stop");
      },
    );
  });

  it("deduplicates concurrent shortcut triggers waiting for compaction to settle", async () => {
    await withRealSession(
      {
        build: (session) => {
          session.appendMessage(userMessage("x".repeat(4_000)));
          session.appendMessage(assistantMessage("stop", LOCAL_PROVIDER, LOCAL_MODEL));
          session.appendMessage(userMessage("y".repeat(4_000)));
          session.appendMessage(assistantMessage("aborted"));
        },
      },
      async ({
        session,
        server,
        notifications,
        press,
        retryMarkers: markers,
        lastStopReason: stopReason,
      }) => {
        const releaseCompaction = server.holdNext();
        const compaction = session.compact();
        await server.waitForRequests(1);

        const first = press("f5");
        const second = press("alt+r");

        releaseCompaction();
        await compaction;
        await Promise.all([first, second]);
        await session.waitForIdle();

        expect(markers()).toHaveLength(1);
        expect(notifications).toEqual([
          {
            message: `Retrying interrupted or failed work with ${LOCAL} (previously anthropic/claude-sonnet)`,
            type: "info",
          },
        ]);
        // 1 compaction summary request + 1 retried turn request.
        expect(server.requests).toHaveLength(2);
        expect(stopReason()).toBe("stop");
      },
    );
  });

  it("ignores a second trigger arriving during before_agent_start before the run streams", async () => {
    let resolveEntered = (): void => undefined;
    const entered = new Promise<void>((resolve) => {
      resolveEntered = resolve;
    });
    let releaseBeforeStart = (): void => undefined;
    const beforeStartGate = new Promise<void>((resolve) => {
      releaseBeforeStart = resolve;
    });
    const holdBeforeStart: ExtensionFactory = (pi) => {
      pi.on("before_agent_start", async () => {
        resolveEntered();
        await beforeStartGate;
      });
    };

    await withRealSession(
      { extensionFactories: [holdBeforeStart] },
      async ({
        session,
        server,
        notifications,
        press,
        retryMarkers: markers,
        lastStopReason: stopReason,
      }) => {
        await press("f5");
        await entered;

        // While _prepareRun is awaiting before_agent_start, ctx.isIdle() is false and ctx.signal is undefined.
        const secondPress = press("alt+r");
        releaseBeforeStart();
        await secondPress;
        await session.waitForIdle();

        expect(markers()).toHaveLength(1);
        expect(notifications).toEqual([
          {
            message: `Retrying interrupted or failed work with ${LOCAL} (previously anthropic/claude-sonnet)`,
            type: "info",
          },
        ]);
        expect(server.requests).toHaveLength(1);
        expect(stopReason()).toBe("stop");
      },
    );
  });

  it("cancels an in-flight settle wait on session_shutdown without retrying", async () => {
    await withRealSession(
      {
        build: (session) => {
          session.appendMessage(userMessage("x".repeat(4_000)));
          session.appendMessage(assistantMessage("stop", LOCAL_PROVIDER, LOCAL_MODEL));
          session.appendMessage(userMessage("y".repeat(4_000)));
          session.appendMessage(assistantMessage("aborted"));
        },
      },
      async ({ session, server, notifications, press, retryMarkers: markers }) => {
        const releaseCompaction = server.holdNext();
        const compaction = session.compact();
        await server.waitForRequests(1);

        const pendingContinue = press("f5");
        await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });

        releaseCompaction();
        await compaction;
        await pendingContinue;
        await session.waitForIdle();

        expect(notifications).toEqual([]);
        expect(markers()).toHaveLength(0);
        // Only the compaction request ran; no retry turn was triggered.
        expect(server.requests).toHaveLength(1);
      },
    );
  });
});
