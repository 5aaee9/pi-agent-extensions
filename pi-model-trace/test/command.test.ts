import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getPackageDir } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";

const hostManifest = JSON.parse(readFileSync(join(getPackageDir(), "package.json"), "utf8")) as {
  bin: { pi: string };
};
const cliPath = join(getPackageDir(), hostManifest.bin.pi);
const extensionPath = fileURLToPath(new URL("../index.ts", import.meta.url));
import { answers } from "./answers.ts";

interface RpcEvent {
  type?: string;
  level?: string;
  statusKey?: string;
  statusText?: string;
  id?: string;
  success?: boolean;
  message?: unknown;
  entry?: { type: string; provider: string; model: string; kind: string };
  data?: {
    messages?: unknown[];
    entries?: Array<{
      type: string;
      customType?: string;
      data?: { report: string; decision: string };
    }>;
    tokens?: { total: number };
    cost?: number;
  };
}

interface TraceSession {
  requests: Array<{
    model: string;
    reasoning_effort?: string;
    tools?: unknown[];
    messages: unknown[];
  }>;
  events: RpcEvent[];
  responses: ServerResponse[];
  send: (command: Record<string, unknown>) => void;
  waitForEvent: (predicate: (event: RpcEvent) => boolean) => Promise<RpcEvent>;
}

function chunk(delta: object, finishReason: string | null = null) {
  return (
    "data: " +
    JSON.stringify({
      id: "trace-probe",
      object: "chat.completion.chunk",
      created: 1,
      model: "served-local",
      ...(finishReason && {
        usage: { prompt_tokens: 10, completion_tokens: 300, total_tokens: 310 },
      }),
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    }) +
    "\n\n"
  );
}
function reply(response: ServerResponse, text: string, finish = "stop") {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(chunk({ reasoning_content: "private reasoning" }));
  response.write(chunk({ content: text }));
  response.write(chunk({}, finish));
  response.end("data: [DONE]\n\n");
}

async function withTrace(
  options: {
    holdResponses?: "first" | "all";
    reply?: (index: number, response: ServerResponse) => void;
    register?: boolean;
    responsesApi?: boolean;
  },
  run: (session: TraceSession) => Promise<void>,
): Promise<void> {
  const temp = await mkdtemp(join(tmpdir(), "model-trace-command-"));
  const requests: TraceSession["requests"] = [];
  const responses: ServerResponse[] = [];
  let child: ChildProcessWithoutNullStreams | undefined;
  const killGroup = (): void => {
    if (!child?.pid) return;
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      return;
    }
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
    }
  };
  process.on("exit", killGroup);
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk: Buffer) => {
      body += chunk.toString("utf8");
    });
    request.on("end", () => {
      requests.push(JSON.parse(body));
      responses.push(response);
      if (options.holdResponses === "all") return;
      if (options.holdResponses === "first" && responses.length === 1) return;
      if (options.reply) options.reply(responses.length - 1, response);
      else reply(response, answers[(responses.length - 1) % 3]);
    });
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Model server did not bind");
    const agentDir = join(temp, "agent");
    const binDir = join(temp, "bin");
    await mkdir(agentDir);
    await mkdir(binDir);
    await writeFile(
      join(agentDir, "settings.json"),
      JSON.stringify({ defaultThinkingLevel: "high" }),
    );
    await writeFile(
      join(agentDir, "models.json"),
      JSON.stringify({
        providers: {
          audit: {
            baseUrl: `http://127.0.0.1:${address.port}/v1`,
            api: options.responsesApi ? "openai-responses" : "openai-completions",
            apiKey: "local-probe-key",
            models: [
              {
                id: "local",
                reasoning: true,
                cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
                thinkingLevelMap: { off: "none", high: "high" },
                compat: { supportsReasoningEffort: true, thinkingFormat: "openai" },
                contextWindow: 128000,
                maxTokens: 4096,
              },
            ],
          },
        },
      }),
    );
    const fixture = join(temp, "runtime.ts");
    if (options.register)
      await writeFile(
        fixture,
        `export default function(pi){
      pi.on('session_start',()=>pi.registerProvider('runtime',{baseUrl:'http://127.0.0.1:${address.port}/v1',api:'openai-completions',apiKey:'runtime-key',models:[{id:'only',name:'only',input:['text'],reasoning:true,thinkingLevelMap:{off:null,minimal:'minimal'},compat:{supportsReasoningEffort:true,thinkingFormat:'openai'},cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:128000,maxTokens:4096}]}));
    }`,
      );
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: binDir,
      PI_CODING_AGENT_DIR: agentDir,
      PI_OFFLINE: "1",
    };
    env.PI_MODEL_TRACE_BIN = join(temp, "must-not-execute");
    child = spawn(
      process.execPath,
      [
        cliPath,
        "-ne",
        "-e",
        extensionPath,
        ...(options.register ? ["-e", fixture] : []),
        "--model",
        "audit/local",
        "--thinking",
        "off",
        "--mode",
        "rpc",
        "--no-session",
        "-a",
      ],
      { cwd: temp, env, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"] },
    );
    const processDone = new Promise<void>((resolve) => {
      child?.once("close", resolve);
    });
    const events: RpcEvent[] = [];
    let pending = "";
    let stderr = "";
    let processError: Error | undefined;
    child.once("error", (error) => {
      processError = error;
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      pending += chunk;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          events.push(JSON.parse(line));
        } catch {
          processError = new Error(`Invalid RPC JSON: ${line}`);
        }
      }
    });
    const session: TraceSession = {
      events,
      requests,
      responses,
      send(command) {
        child?.stdin.write(`${JSON.stringify(command)}\n`);
      },
      async waitForEvent(predicate) {
        let result: RpcEvent | undefined;
        await vi.waitFor(
          () => {
            if (processError) throw processError;
            if (child?.exitCode !== null) throw new Error(`Pi exited: ${stderr}`);
            result = events.find(predicate);
            expect(result).toBeDefined();
          },
          { timeout: 15000, interval: 20 },
        );
        if (!result) throw new Error("RPC event not found");
        return result;
      },
    };
    try {
      session.send({ id: "commands", type: "get_commands" });
      await session.waitForEvent((event) => event.id === "commands" && event.success === true);
      await run(session);
    } finally {
      killGroup();
      await processDone;
    }
  } finally {
    killGroup();
    process.off("exit", killGroup);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(temp, { recursive: true, force: true });
  }
}

async function runCommand(session: TraceSession, target = "audit/local"): Promise<string> {
  session.send({ id: "probe", type: "prompt", message: "/model-trace " + target });
  await session.waitForEvent(
    (event) => typeof event.message === "string" && event.message.startsWith("ModelTrace finished"),
  );
  session.send({ id: "entries", type: "get_entries" });
  const event = await session.waitForEvent((value) => value.id === "entries");
  const entry = event.data?.entries?.find((item) => item.customType === "model-trace");
  expect(entry?.type).toBe("custom");
  expect(entry?.data).toMatchObject({
    model: target,
    elapsedSeconds: expect.any(Number),
    decision: expect.any(String),
  });
  expect(JSON.stringify(session.events)).not.toMatch(
    /private reasoning|local-probe-key|sensitive error|47, 213, 89/,
  );
  expect(
    session.events.filter((e) => e.statusKey === "model-trace").at(-1)?.statusText,
  ).toBeUndefined();
  return entry?.data?.report ?? "";
}

describe("/model-trace through Pi RPC", () => {
  it.each(["commentary", "final_answer"])(
    "scores only final Responses text when numbers appear in %s",
    async (numericPhase) => {
      await withTrace(
        {
          responsesApi: true,
          reply: (i, res) => {
            res.writeHead(200, { "content-type": "text/event-stream" });
            const send = (event: object) => res.write("data: " + JSON.stringify(event) + "\n\n");
            send({ type: "response.created", response: { id: "resp_1", status: "in_progress" } });
            const output = ["commentary", "final_answer"].map((phase, index) => {
              const text = phase === numericPhase ? answers[i] : "No numbers here";
              const id = "msg_" + index;
              const item = {
                id,
                type: "message",
                status: "completed",
                role: "assistant",
                phase,
                content: [{ type: "output_text", text, annotations: [] }],
              };
              const position = { output_index: index, content_index: 0, item_id: id };
              send({
                type: "response.output_item.added",
                output_index: index,
                item: { ...item, content: [] },
              });
              send({
                type: "response.content_part.added",
                ...position,
                part: { type: "output_text", text: "", annotations: [] },
              });
              send({ type: "response.output_text.delta", ...position, delta: text });
              send({ type: "response.output_item.done", output_index: index, item });
              return item;
            });
            send({
              type: "response.completed",
              response: { id: "resp_1", status: "completed", output },
            });
            res.end();
          },
        },
        async (s) => {
          const report = await runCommand(s);
          expect(report).toContain(numericPhase === "commentary" ? "有效回答 0/3" : "有效回答 3/3");
          expect(s.requests).toHaveLength(3);
        },
      );
    },
    30000,
  );

  it("accounts for billed final chunks even when their text exceeds the size limit", async () => {
    await withTrace(
      {
        reply: (_, res) => {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.end(chunk({ content: "大".repeat(350000) }, "stop") + "data: [DONE]\n\n");
        },
      },
      async (s) => {
        const report = await runCommand(s);
        expect(report).toContain("超过 1 MiB");
        expect(report).toContain("930 tokens");
        expect(s.events.filter((e) => e.entry?.type === "usage")).toHaveLength(3);
        expect(s.requests).toHaveLength(3);
      },
    );
  }, 30000);

  it("uses the current host without Pi on PATH and preserves thinking off in every probe", async () => {
    await withTrace({}, async (session) => {
      const report = await runCommand(session);
      expect(report).toContain("归因结果");
      expect(report).toContain("有效回答 3/3");
      expect(session.requests).toHaveLength(3);
      for (const request of session.requests) {
        expect(request.model).toBe("local");
        expect(request.reasoning_effort).toBe("none");
        expect(request.tools ?? []).toHaveLength(0);
      }
      for (const request of session.requests)
        expect(request.messages).toEqual([{ role: "user", content: expect.any(String) }]);
      expect(new Set(session.requests.map((r) => JSON.stringify(r.messages))).size).toBe(3);
      expect(report).toContain("探针路由");
      expect(report).toContain("served-local");
      expect(report).toContain("930 tokens");
    });
  }, 30000);

  it("keeps the batch's thinking level on retry after the session level changes", async () => {
    await withTrace({ holdResponses: "first" }, async (session) => {
      const report = runCommand(session);
      await vi.waitFor(() => expect(session.requests).toHaveLength(3), { timeout: 15000 });
      session.send({ id: "thinking", type: "set_thinking_level", level: "high" });
      await session.waitForEvent(
        (event) => event.type === "thinking_level_changed" && event.level === "high",
      );
      const [first] = session.responses;
      first.writeHead(400, { "content-type": "application/json" });
      first.end(JSON.stringify({ error: { message: "sensitive error" } }));

      expect(await report).toContain("有效回答 3/3");
      expect(session.requests.map((request) => request.reasoning_effort)).toEqual([
        "none",
        "none",
        "none",
        "none",
      ]);
    });
  }, 30000);

  it("accounts for a billed attempt and its retry under the responding model", async () => {
    await withTrace(
      { reply: (i, res) => reply(res, answers[i % 3], i === 0 ? "network_error" : "stop") },
      async (session) => {
        expect(await runCommand(session)).toContain("有效回答 3/3");
        expect(session.requests).toHaveLength(4);
        session.send({ id: "stats", type: "get_session_stats" });
        const stats = await session.waitForEvent((event) => event.id === "stats");
        expect(stats.data?.tokens?.total).toBe(4 * 310);
        expect(stats.data?.cost).toBeCloseTo((4 * (10 + 300 * 2)) / 1_000_000, 10);
        const usageEntries = session.events.filter((event) => event.entry?.type === "usage");
        expect(usageEntries).toHaveLength(4);
        for (const { entry } of usageEntries) {
          expect(entry).toMatchObject({
            kind: "model-trace",
            provider: "audit",
            model: "served-local",
          });
        }
      },
    );
  }, 30000);

  it("uses a runtime-only provider and clamps off to its lowest supported effort", async () => {
    await withTrace({ register: true }, async (s) => {
      expect(await runCommand(s, "runtime/only")).toContain("有效回答 3/3");
      expect(s.requests.map((r) => r.reasoning_effort)).toEqual(["minimal", "minimal", "minimal"]);
    });
  }, 30000);

  it("discards failed numeric streams and never retries a length finish or a short answer", async () => {
    await withTrace(
      {
        reply: (i, res) =>
          reply(
            res,
            i === 2 ? "1, 2, 3" : answers[0],
            i === 1 ? "length" : i === 2 ? "stop" : "network_error",
          ),
      },
      async (s) => {
        const report = await runCommand(s);
        expect(s.requests).toHaveLength(4);
        expect(report).toContain("有效回答 0/3");
        expect(report).toMatch(/ 3\/\d+  不足/u);
        expect(report).not.toContain("归因结果");
      },
    );
  }, 30000);

  it("aborts oversized streams without retrying or scoring a valid prefix", async () => {
    await withTrace(
      {
        reply: (_, res) => {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(chunk({ content: answers[0] }));
          res.write(chunk({ reasoning_content: "大".repeat(350000) }));
        },
      },
      async (s) => {
        const report = await runCommand(s);
        expect(report).toContain("超过 1 MiB");
        expect(report).toContain("有效回答 0/3");
        expect(s.requests).toHaveLength(3);
      },
    );
  }, 30000);

  it("shows incremental per-probe status and refuses a second concurrent batch", async () => {
    await withTrace({ holdResponses: "all" }, async (s) => {
      const finished = runCommand(s);
      await vi.waitFor(() => expect(s.requests).toHaveLength(3), { timeout: 15000 });
      const [a, b, c] = s.responses;
      a.writeHead(200, { "content-type": "text/event-stream" });
      a.write(chunk({ content: "47, 213, 89, " }));
      reply(b, answers[1]);
      await s.waitForEvent((e) => !!e.statusText?.includes(" 3/") && e.statusText.includes("✓"));
      s.send({ id: "duplicate", type: "prompt", message: "/model-trace" });
      await s.waitForEvent((e) => String(e.message).includes("already in progress"));
      a.end(chunk({ content: answers[0].slice(13) }, "stop") + "data: [DONE]\n\n");
      reply(c, answers[2]);
      expect(await finished).toContain("有效回答 3/3");
      expect(s.requests).toHaveLength(3);
    });
  }, 30000);

  it("cancels running probes on session replacement without retrying or publishing a late report", async () => {
    await withTrace({ holdResponses: "all" }, async (session) => {
      session.send({ id: "probe", type: "prompt", message: "/model-trace audit/local" });
      await vi.waitFor(() => expect(session.requests).toHaveLength(3), { timeout: 15000 });
      session.send({ id: "new", type: "new_session" });
      await session.waitForEvent((event) => event.id === "new" && event.success === true);
      await vi.waitFor(() =>
        expect(session.responses.every((response) => response.destroyed)).toBe(true),
      );
      await session.waitForEvent((event) => event.id === "probe");
      session.send({ id: "messages", type: "get_messages" });
      const event = await session.waitForEvent((value) => value.id === "messages");
      expect(event.data?.messages).toEqual([]);
      expect(session.events.some((e) => e.entry?.type === "custom")).toBe(false);
      expect(session.requests).toHaveLength(3);
      expect(
        session.events.some(
          (value) => typeof value.message === "string" && value.message.includes("retrying"),
        ),
      ).toBe(false);
    });
  }, 30000);
});
