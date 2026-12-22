/**
 * The real host services around this plugin, mounted in one process: the agent loop,
 * the retry policy, the `llm-pi-ai` adapter, session persistence, the projection
 * registry and the JSON storage. The adapter talks to a local model endpoint, so every
 * stream, timestamp and session event a test measures was produced by the host.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Context } from "@deepseek-ai/cordis";
import { AgentRegistry, type Agent, type AgentHandle } from "@deepseek-ai/dsh-agent";
import AgentLoop from "@deepseek-ai/dsh-agent-loop";
import { createUserMessage, LlmRuntime } from "@deepseek-ai/dsh-llm";
import * as PiAi from "@deepseek-ai/dsh-llm-pi-ai";
import * as LlmRetry from "@deepseek-ai/dsh-llm-retry";
import { SessionId, SessionSeq } from "@deepseek-ai/dsh-session";
import type { SessionData } from "@deepseek-ai/dsh-session-data";
import PersistedSessionDataService from "@deepseek-ai/dsh-session-data-persisted";
import * as SessionPersistence from "@deepseek-ai/dsh-session-persistence-jsonl";
import { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import SessionStore from "@deepseek-ai/dsh-session-store";
import Storage from "@deepseek-ai/dsh-storage";
import * as StorageDomain from "@deepseek-ai/dsh-storage-domain";
import * as StorageJson from "@deepseek-ai/dsh-storage-json";
import SystemPrompt from "@deepseek-ai/dsh-system-prompt";
import * as NativeTools from "@deepseek-ai/dsh-tool-registry-native";
import ToolsService from "@deepseek-ai/dsh-tools";

import * as BetterTps from "../index.ts";
import type { BetterTpsView, RequestRecord, TurnRecord } from "../index.ts";
import { startModelServer } from "./model-server.ts";
import type { Script } from "./replies.ts";

/** A model reached through the Chat Completions or the Responses API. */
export type Route = readonly [provider: "chat" | "responses", model: string];
export const CHAT: Route = ["chat", "model-a"];
export const RESPONSES: Route = ["responses", "model-r"];

const KEY_REF = "BETTER_TPS_HOST_TEST_KEY";

export class TemporaryRoot implements Disposable {
  readonly path = mkdtempSync(join(tmpdir(), "dsh-better-tps-host-"));

  storedTurns(sessionId: string): TurnRecord[] {
    const path = join(this.path, "storages", "better_tps", "sessions", `${sessionId}.json`);
    const document = JSON.parse(readFileSync(path, "utf8")) as { record: { turns: TurnRecord[] } };
    return document.record.turns;
  }

  [Symbol.dispose](): void {
    rmSync(this.path, { recursive: true, force: true });
  }
}

/** A session with its agent, driven the way the composer drives it. */
export interface Conversation {
  readonly agent: Agent;
  /** Send a message and wait for the turn; the scripts answer its model requests in order. */
  ask(...scripts: Script[]): Promise<void>;
  view(): BetterTpsView;
  /** Fork the session at its latest event. */
  fork(id: string): Promise<Conversation>;
}

export interface HostPlane extends AsyncDisposable {
  readonly ctx: Context;
  open(id: string, route?: Route): Promise<Conversation>;
  /** Open a session another host stored under the same root. */
  resume(id: string): Promise<Conversation>;
}

/** Mount the host. Disposing it waits for pending writes, as a Host shutdown does. */
export async function mountHost(root: TemporaryRoot): Promise<HostPlane> {
  process.env[KEY_REF] = "local-endpoint-key";
  let scripts: Script[] = [];
  const server = await startModelServer(async (exchange) => {
    const script = scripts.shift();
    if (script === undefined) exchange.fail(400, "the test expected no further request");
    else await script(exchange);
  });
  const ctx = new Context();
  const handles: AgentHandle[] = [];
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
      retryPolicy: {
        mode: "normal" as const,
        maxRetries: 1,
        backoff: { initialDelayMs: 500, maxDelayMs: 500, jitterRatio: 0 },
      },
    };
    await ctx
      .plugin(PiAi, {
        providers: {
          chat: {
            ...route,
            api: "openai-completions",
            models: [{ id: "model-a" }, { id: "model-b" }],
          },
          responses: { ...route, api: "openai-responses", models: [{ id: "model-r" }] },
        },
      })
      .await();
    await ctx.plugin(AgentRegistry).await();
    await ctx.plugin(SystemPrompt).await();
    await ctx.plugin(ToolsService).await();
    await ctx.plugin(NativeTools).await();
    await ctx.plugin(AgentLoop, {}).await();
    await ctx.plugin(LlmRetry).await();
    await ctx.plugin(Storage).await();
    await ctx.plugin(StorageJson, { root: join(root.path, "storages") }).await();
    await ctx.plugin(StorageDomain, { backend: "json" }).await();
    await ctx.plugin(BetterTps).await();
  } catch (error) {
    await dispose();
    throw error;
  }

  const converse = (handle: AgentHandle, data?: SessionData): Conversation => {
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
      view() {
        const { values } = ctx.sessionProjections.getProjections(agent.session, ["betterTps"]);
        if (values.betterTps === undefined) throw new Error("betterTps is not served");
        return values.betterTps;
      },
      async fork(id) {
        if (data === undefined) throw new Error("fork() takes a conversation from open()");
        const child = await data.fork(SessionId(id), { at: SessionSeq(agent.session.seq - 1) });
        return converse(await ctx.agents.createFromData(child, { mode: "create" }), child);
      },
    };
  };
  return {
    ctx,
    async open(id, [provider, model] = CHAT) {
      const data = await ctx.sessionData.create(SessionId(id));
      const agentOptions = { provider, model };
      return converse(
        await ctx.agents.createFromData(data, { mode: "create", agentOptions }),
        data,
      );
    },
    async resume(id) {
      return converse(await ctx.agents.resume({ resumeSessionId: SessionId(id) }));
    },
    [Symbol.asyncDispose]: dispose,
  };
}

/** Measure one reply in a host of its own and return its stored entry. */
export async function measured(script: Script, route?: Route): Promise<RequestRecord> {
  using root = new TemporaryRoot();
  {
    await using host = await mountHost(root);
    await (await host.open("measured", route)).ask(script);
  }
  const entry = root.storedTurns("measured")[0]?.requests[0];
  if (entry === undefined) throw new Error("no request was stored");
  return entry;
}
