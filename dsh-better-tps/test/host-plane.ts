/**
 * The real services this plugin's host half uses, mounted through Cordis: session
 * data and store, projection registry, and the JSON storage stack over a temporary
 * directory. Sessions are written through the store's own `append`, with streams
 * whose timestamps the test chooses.
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Context } from "@deepseek-ai/cordis";
import { AssistantStreamAccumulator, createAssistantMessage } from "@deepseek-ai/dsh-llm";
import type { StreamChunk, TokenUsage } from "@deepseek-ai/dsh-llm";
import { SessionId, SessionSeq, type Session } from "@deepseek-ai/dsh-session";
import type { SessionData } from "@deepseek-ai/dsh-session-data";
import PersistedSessionDataService from "@deepseek-ai/dsh-session-data-persisted";
import { SessionProjectionRegistry } from "@deepseek-ai/dsh-session-projection";
import SessionStore from "@deepseek-ai/dsh-session-store";
import Storage from "@deepseek-ai/dsh-storage";
import * as StorageDomain from "@deepseek-ai/dsh-storage-domain";
import * as StorageJson from "@deepseek-ai/dsh-storage-json";
import { onTestFinished } from "vitest";

import * as BetterTps from "../index.ts";
import type { BetterTpsView, RequestRecord, TurnRecord } from "../index.ts";

export const MODEL = "model-a";
const PROVIDER = "local";

export function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "dsh-better-tps-host-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

export interface HostPlane {
  readonly ctx: Context;
  open(id: string): Promise<Session>;
  /** Fork a session at its latest event. */
  fork(parent: Session, id: string): Promise<Session>;
  view(session: Session): BetterTpsView;
  /** Unload everything, as a Host shutdown does, and wait for pending writes. */
  stop(): Promise<void>;
}

export async function mountHost(root = temporaryRoot()): Promise<HostPlane> {
  const ctx = new Context();
  let stopped: Promise<void> | undefined;
  const stop = (): Promise<void> => (stopped ??= Promise.resolve(ctx.fiber.dispose()));
  onTestFinished(stop);
  await ctx.plugin(PersistedSessionDataService).await();
  await ctx.plugin(SessionStore).await();
  await ctx.plugin(SessionProjectionRegistry).await();
  await ctx.plugin(Storage).await();
  await ctx.plugin(StorageJson, { root }).await();
  await ctx.plugin(StorageDomain, { backend: "json" }).await();
  await ctx.plugin(BetterTps).await();
  const parents = new WeakMap<Session, SessionData>();
  const publish = (data: SessionData): Session => {
    ctx.effect(() => () => data.close(), "close test session data");
    const session = ctx.sessions.prepare(data, { mode: "create" });
    parents.set(session, data);
    ctx.effect(() => ctx.sessions.enter(session), "detach test session");
    ctx.sessions.announce(session);
    return session;
  };
  return {
    ctx,
    async open(id) {
      return publish(await ctx.sessionData.create(SessionId(id)));
    },
    async fork(parent, id) {
      const data = parents.get(parent);
      if (data === undefined) throw new Error("fork() takes a session this plane opened");
      return publish(await data.fork(SessionId(id), { at: SessionSeq(parent.seq - 1) }));
    },
    view(session) {
      const view = ctx.sessionProjections.getProjections(session, ["betterTps"]).values.betterTps;
      if (view === undefined) throw new Error("the betterTps projection is not served");
      return view;
    },
    stop,
  };
}

export function storedTurns(root: string, sessionId: string): TurnRecord[] {
  const path = join(root, "better_tps", "sessions", `${sessionId}.json`);
  const document = JSON.parse(readFileSync(path, "utf8")) as { record: { turns: TurnRecord[] } };
  return document.record.turns;
}

/** A chunk at a time in milliseconds after the request started. */
type Timed = readonly [at: number, chunk: StreamChunk];

/** Text that the estimator counts as exactly `tokens` tokens. */
export const words = (tokens: number): string => "word ".repeat(tokens);

export const text = (at: number, content: string): Timed => [
  at,
  { type: "text-delta", index: 1, text: content },
];
export const reasoning = (at: number, content: string): Timed => [
  at,
  { type: "reasoning-delta", index: 0, text: content },
];
export const reasoningStart = (at: number): Timed => [
  at,
  { type: "block-start", index: 0, blockType: "reasoning" },
];
export const reasoningEnd = (at: number): Timed => [
  at,
  { type: "block-end", index: 0, block: { type: "reasoning", text: "" } },
];

/** `tokens` tokens every `every` ms, both ends included. */
export function steady(from: number, to: number, every: number, tokens: number): Timed[] {
  const chunks: Timed[] = [];
  for (let at = from; at <= to; at += every) chunks.push(text(at, words(tokens)));
  return chunks;
}

export function usage(outputTokens: number, reasoningTokens?: number): TokenUsage {
  return {
    inputTokens: 100,
    outputTokens,
    ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
  };
}

export interface Reply {
  readonly chunks: readonly Timed[];
  readonly usage?: TokenUsage;
  readonly model?: string;
  readonly interrupted?: boolean;
}

function record(startedAt: number, chunks: readonly Timed[]) {
  const stream = new AssistantStreamAccumulator();
  for (const [at, chunk] of chunks) stream.push({ time: startedAt + at, chunk });
  return [...stream.snapshot()];
}

/** Append one model request as the agent loop logs it, `failed` attempts first. */
export function request(
  session: Session,
  turn: number,
  step: number,
  reply: Reply,
  failed: readonly (readonly Timed[])[] = [],
): void {
  const model = reply.model ?? MODEL;
  let startedAt = session.append("step/start", { turn, step }).time;
  for (const chunks of failed) {
    startedAt = session.append("assistant/attempt", {
      turn,
      step,
      stream: record(startedAt, chunks),
    }).time;
  }
  session.append(
    "assistant/message",
    {
      turn,
      step,
      message: createAssistantMessage({
        content: [{ type: "text", text: "reply" }],
        source: { provider: PROVIDER, model },
      }),
      stream: record(startedAt, reply.chunks),
      ...(reply.usage === undefined ? {} : { usage: reply.usage }),
      ...(reply.interrupted === true ? { interrupted: true } : {}),
    },
    { surfaceOp: "append" },
  );
  session.append("step/end", { turn, step });
}

/** Run one turn with these requests. */
export function turn(
  session: Session,
  number: number,
  replies: readonly Reply[],
  outcome: "completed" | "aborted" = "completed",
): void {
  session.append("turn/start", { turn: number });
  for (const [index, reply] of replies.entries()) request(session, number, index + 1, reply);
  endTurn(session, number, outcome);
}

export function endTurn(
  session: Session,
  number: number,
  outcome: "completed" | "aborted" = "completed",
): void {
  session.append("turn/end", {
    turn: number,
    reason:
      outcome === "completed"
        ? { kind: "completed" }
        : { kind: "aborted", reason: { kind: "user" } },
  });
}

/** Measure one reply in a session of its own and return its stored entry. */
export async function measured(reply: Reply): Promise<RequestRecord> {
  const root = temporaryRoot();
  const host = await mountHost(root);
  turn(await host.open("measured"), 1, [reply]);
  await host.stop();
  const entry = storedTurns(root, "measured")[0]?.requests[0];
  if (entry === undefined) throw new Error("no request was stored");
  return entry;
}
