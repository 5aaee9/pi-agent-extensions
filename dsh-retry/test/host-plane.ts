/**
 * The real host services around this plugin, mounted in one process: the agent
 * loop, the built-in retry executor, the `llm-pi-ai` adapter, session
 * persistence and the projection registry. The adapter talks to a local model
 * endpoint, so every stream, failure and session event a test measures is
 * produced by the host.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Context } from "@deepseek-ai/cordis";
import { AgentRegistry, type Agent, type AgentHandle } from "@deepseek-ai/dsh-agent";
import AgentLoop from "@deepseek-ai/dsh-agent-loop";
import { createUserMessage, LlmRuntime } from "@deepseek-ai/dsh-llm";
import * as PiAi from "@deepseek-ai/dsh-llm-pi-ai";
import * as LlmRetry from "@deepseek-ai/dsh-llm-retry";
import { SessionId } from "@deepseek-ai/dsh-session";
import type { SessionData } from "@deepseek-ai/dsh-session-data";
import PersistedSessionDataService from "@deepseek-ai/dsh-session-data-persisted";
import * as SessionPersistence from "@deepseek-ai/dsh-session-persistence-jsonl";
import { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import SessionStore from "@deepseek-ai/dsh-session-store";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import * as NativeTools from "@deepseek-ai/dsh-tool-registry-native";
import ToolsService from "@deepseek-ai/dsh-tools";

import * as Retry from "../index.ts";
import type { RetryView } from "../src/shared/view.ts";
import { startModelServer, type Exchange } from "./model-server.ts";
import type { Script } from "./replies.ts";

const KEY_REF = "DSH_RETRY_HOST_TEST_KEY";

export class TemporaryRoot implements Disposable {
  readonly path = mkdtempSync(join(tmpdir(), "dsh-retry-host-"));

  [Symbol.dispose](): void {
    rmSync(this.path, { recursive: true, force: true });
  }
}

/** A session with its agent, driven the way the composer drives it. */
export interface Conversation {
  readonly agent: Agent;
  /** Send a message and wait for the turn; the scripts answer its model requests in order. */
  ask(...scripts: Script[]): Promise<void>;
  view(): RetryView;
  /** Wait for the turn to settle, whatever its outcome. */
  idle(): Promise<void>;
}

export interface HostPlane extends AsyncDisposable {
  readonly ctx: Context;
  open(id: string): Promise<Conversation>;
  resume(id: string): Promise<Conversation>;
  /** How many model requests the local endpoint received. */
  readonly requests: number;
  /** Dispose only the retry plugin's row fiber, leaving the rest of the host up. */
  disposeRetry(): Promise<void>;
}

export interface MountOptions {
  /** Plain row configuration for this plugin (the Config schema parses it). */
  readonly pluginConfig?: Record<string, unknown>;
  /** Raw row configuration handed to apply unchanged (volatile references, no parsing). */
  readonly rawConfig?: Record<string, unknown>;
  /** Provider retry policy; defaults to normal mode with no built-in retries. */
  readonly builtinRetry?:
    | { mode: "normal"; maxRetries: number; backoff?: Record<string, number> }
    | { mode: "always" };
  /** Extra rows appended after this plugin (e.g. a later waterfall listener). */
  readonly after?: (ctx: Context) => Promise<void>;
}

/** Mount the host. Disposing it waits for pending writes, as a Host shutdown does. */
export async function mountHost(
  root: TemporaryRoot,
  options: MountOptions = {},
): Promise<HostPlane> {
  process.env[KEY_REF] = "local-endpoint-key";
  let scripts: Script[] = [];
  const server = await startModelServer(async (exchange) => {
    const script = scripts.shift();
    if (script === undefined) exchange.fail(400, "the test expected no further request");
    else await script(exchange);
  });
  const ctx = new Context();
  const handles: AgentHandle[] = [];
  let retryFork: { dispose(): Promise<unknown> } | undefined;
  const dispose = async (): Promise<void> => {
    for (const handle of handles) await handle.dispose();
    await ctx.fiber.dispose();
    await server.close();
  };
  try {
    await ctx.plugin(SessionPersistence, { root: join(root.path, "sessions") }).await();
    await ctx.plugin(PersistedSessionDataService).await();
    await ctx.plugin(SessionStore).await();
    await ctx.plugin(SessionProjectionRegistry).await();
    await ctx.plugin(LlmRuntime).await();
    const route = {
      baseURL: server.baseURL,
      apiKeyEnv: KEY_REF,
      retryPolicy: options.builtinRetry ?? {
        mode: "normal" as const,
        maxRetries: 0,
        backoff: { initialDelayMs: 1, maxDelayMs: 1, jitterRatio: 0 },
      },
    };
    await ctx
      .plugin(PiAi, {
        providers: {
          chat: {
            ...route,
            api: "openai-completions",
            models: [{ id: "model-a" }],
          },
        },
      })
      .await();
    await ctx.plugin(AgentRegistry).await();
    await ctx.plugin(SystemPrompt).await();
    await ctx.plugin(ToolsService).await();
    await ctx.plugin(NativeTools).await();
    await ctx.plugin(AgentLoop, {}).await();
    await ctx.plugin(LlmRetry).await();
    if (options.rawConfig !== undefined) {
      retryFork = await ctx.plugin(
        { apply: Retry.apply, inject: [...Retry.inject] },
        options.rawConfig as never,
      );
    } else {
      retryFork = await ctx.plugin(
        { apply: Retry.apply, inject: [...Retry.inject], Config: Retry.Config },
        options.pluginConfig ?? {},
      );
    }
    if (options.after !== undefined) await options.after(ctx);
  } catch (error) {
    await dispose();
    throw error;
  }

  const converse = (handle: AgentHandle, _data?: SessionData): Conversation => {
    handles.push(handle);
    const { agent } = handle;
    return {
      agent,
      async ask(...next) {
        scripts = next;
        agent.followup(
          createUserMessage({
            content: [{ type: "text", text: "Hello" }],
            source: { kind: "user" },
          }),
        );
        await agent.whenIdle();
      },
      async idle() {
        await agent.whenIdle();
      },
      view() {
        const { values } = ctx.sessionProjections.getProjections(agent.session, ["dshRetry"]);
        if (values.dshRetry === undefined) throw new Error("dshRetry is not served");
        return values.dshRetry;
      },
    };
  };
  return {
    ctx,
    get requests() {
      return server.requests.length;
    },
    async open(id) {
      const data = await ctx.sessionData.create(SessionId(id));
      return converse(
        await ctx.agents.createFromData(data, {
          agentOptions: { provider: "chat", model: "model-a" },
        }),
        data,
      );
    },
    async resume(id) {
      return converse(await ctx.agents.resume({ resumeSessionId: SessionId(id) }));
    },
    async disposeRetry() {
      await retryFork?.dispose();
    },
    [Symbol.asyncDispose]: dispose,
  };
}

/** A script that fails with an HTTP status the model endpoint answers with. */
export function httpFail(status: number, message: string): Script {
  return async (exchange: Exchange) => exchange.fail(status, message);
}

/** A script that ends the SSE stream cleanly without any terminal chunk. */
export function truncatedStream(): Script {
  return async (exchange: Exchange) => {
    exchange.chunk({ role: "assistant", content: "partial" });
    exchange.end();
  };
}
