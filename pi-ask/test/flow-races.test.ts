import { getEventListeners } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { createRemoteAskRuntime } from "../src/remote-ask.ts";
import { createInitialState } from "../src/state/transitions.ts";
import { runAskFlow } from "../src/ui/controller.ts";
import { runDialogFlow } from "../src/ui/dialog-flow.ts";
import { record, runAskTool } from "./host-plane.ts";
import { startAskTui } from "./tui-plane.ts";

class LocalEventBus {
  readonly events: Array<{ channel: string; data: unknown }> = [];
  private readonly handlers = new Map<string, Array<(data: unknown) => void>>();

  emit(channel: string, data: unknown): void {
    this.events.push({ channel, data });
    for (const handler of this.handlers.get(channel) ?? []) {
      handler(data);
    }
  }

  on(channel: string, handler: (data: unknown) => void): () => void {
    const handlers = this.handlers.get(channel) ?? [];
    handlers.push(handler);
    this.handlers.set(channel, handlers);
    return () => {
      this.handlers.set(
        channel,
        (this.handlers.get(channel) ?? []).filter((candidate) => candidate !== handler),
      );
    };
  }
}

const singleQuestion = {
  id: "goal",
  label: "Goal",
  prompt: "Which goal?",
  options: [
    { value: "fast", label: "Fast" },
    { value: "safe", label: "Safe" },
  ],
};

const multiThreeOptions = {
  id: "checks",
  label: "Checks",
  prompt: "RACE_MULTI_PROMPT: Which checks?",
  type: "multi" as const,
  options: [
    { value: "lint", label: "Lint" },
    { value: "unit", label: "Unit" },
    { value: "e2e", label: "E2E" },
  ],
};

describe("pi-ask flow race and state-machine regressions", () => {
  it("bug 1: Tab to review under auto-submit does not poison completed state or prematurely submit on return", async () => {
    const host = await startAskTui(
      {
        statusEnabled: false,
        config: {
          behaviour: { autoSubmitWhenAnsweredWithoutNotes: true },
        },
      },
      { questions: [multiThreeOptions] },
    );
    try {
      await host.waitFor((text) => text.includes("RACE_MULTI_PROMPT"), "the multi-select prompt");

      const afterSpace = host.output().length;
      host.terminal.write(" ");
      await host.waitFor((text) => text.slice(afterSpace).includes("[x]"), "option 1 toggled");

      const afterTab = host.output().length;
      host.terminal.write("\t");
      await host.waitFor((text) => text.slice(afterTab).includes("Review answers"), "review tab");

      const afterBack = host.output().length;
      host.terminal.write("\x1b[Z");
      await host.waitFor(
        (text) => text.slice(afterBack).includes("RACE_MULTI_PROMPT"),
        "back on Q1",
      );

      // Before the fix, moveTab set state.completed = true without finishing, so pressing "2"
      // (which calls commitState with finish: true) immediately submitted with only ["lint", "unit"].
      const afterDigit2 = host.output().length;
      host.terminal.write("2");
      await host.waitFor(
        (text) => text.slice(afterDigit2).includes("Unit") && !text.includes("ASK_HOST_FINISHED"),
        "option 2 toggled without premature submit",
      );

      const afterDigit3 = host.output().length;
      host.terminal.write("3");
      await host.waitFor(
        (text) => text.slice(afterDigit3).includes("E2E") && !text.includes("ASK_HOST_FINISHED"),
        "option 3 toggled without premature submit",
      );

      host.terminal.write("\r");
      await host.waitFor((text) => text.includes("ASK_HOST_FINISHED"), "auto-submit on Enter");

      const toolResult = (await host.plane.entries())
        .map(({ message }) => message)
        .find(
          (message) =>
            typeof message === "object" &&
            message !== null &&
            "role" in message &&
            message.role === "toolResult",
        );
      expect(toolResult).toMatchObject({
        toolName: "ask_user_question",
        isError: false,
        details: {
          cancelled: false,
          answers: {
            checks: {
              values: ["lint", "unit", "e2e"],
            },
          },
        },
      });
    } finally {
      await host.close();
    }
  }, 45_000);

  it("bug 2a: RPC mode accepts at most one concurrent remote submit in the same tick", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "pi-ask-rpc-remote-race-"));
    const logPath = join(tempDir, "events.jsonl");
    const bridgePath = join(tempDir, "bridge.ts");
    await writeFile(
      bridgePath,
      [
        'import { appendFileSync } from "node:fs";',
        "export default function duplicateBridge(pi) {",
        '  const log = (channel, data) => appendFileSync(process.env.ASK_RACE_LOG, JSON.stringify({ channel, data }) + "\\n");',
        '  pi.events.on("@eko24ive/pi-ask:submit-result", (data) => log("submit-result", data));',
        '  pi.events.on("@eko24ive/pi-ask:completed", (data) => log("completed", data));',
        '  pi.events.on("@eko24ive/pi-ask:started", (event) => {',
        '    log("started", event);',
        '    pi.events.emit("@eko24ive/pi-ask:submit", {',
        '      version: 1, requestId: "req-1", flowId: event.flowId,',
        '      response: { kind: "answer", answers: { goal: { values: ["fast"] } } },',
        "    });",
        '    pi.events.emit("@eko24ive/pi-ask:submit", {',
        '      version: 1, requestId: "req-2", flowId: event.flowId,',
        '      response: { kind: "answer", answers: { goal: { values: ["safe"] } } },',
        "    });",
        "  });",
        "}",
      ].join("\n"),
    );

    try {
      const run = await runAskTool([{ title: "Plan", questions: [singleQuestion] }], {
        respond: () => undefined,
        extraArgs: ["-e", bridgePath],
        env: { ASK_RACE_LOG: logPath },
      });

      const end = run.events.find((event) => event.type === "tool_execution_end");
      expect(end?.isError).toBe(false);
      expect(record(record(end?.result).details)).toMatchObject({
        cancelled: false,
        answers: { goal: { values: ["fast"] } },
      });

      const logged = (await readFile(logPath, "utf8"))
        .trim()
        .split("\n")
        .map((line) => record(JSON.parse(line)));
      const submitResults = logged
        .filter((entry) => entry.channel === "submit-result")
        .map((entry) => record(entry.data));

      expect(submitResults).toHaveLength(2);
      expect(submitResults[0]).toMatchObject({ requestId: "req-1", ok: true });
      expect(submitResults[1]).toMatchObject({
        requestId: "req-2",
        ok: false,
        error: "flow_not_found",
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }, 30_000);

  it("bug 2b: RPC mode rejects a remote submit arriving after timeout settle before askQuestions resumes", async () => {
    const bus = new LocalEventBus();
    const remoteAsk = createRemoteAskRuntime(bus as unknown as ExtensionAPI["events"]);
    const initialState = createInitialState({ questions: [singleQuestion] });
    let capturedFlowId: string | undefined;
    bus.on("@eko24ive/pi-ask:started", (data) => {
      capturedFlowId = record(data).flowId as string;
    });

    const select: ExtensionContext["ui"]["select"] = (_title, _options, opts) =>
      new Promise<string | undefined>((resolve) => {
        opts?.signal?.addEventListener(
          "abort",
          () => {
            // Fires synchronously inside settle(expireFlow), before askQuestions resumes.
            if (capturedFlowId) {
              bus.emit("@eko24ive/pi-ask:submit", {
                version: 1,
                requestId: "late-after-timeout",
                flowId: capturedFlowId,
                response: { kind: "answer", answers: { goal: { values: ["fast"] } } },
              });
            }
            resolve(undefined);
          },
          { once: true },
        );
      });

    const result = await runDialogFlow(
      {
        ui: {
          input: () => Promise.resolve(undefined),
          select,
        } as unknown as ExtensionContext["ui"],
      },
      initialState,
      {
        remote: { runtime: remoteAsk, source: "tool", toolCallId: "tc-timeout-race" },
        timeoutSeconds: 0.05,
      },
    );

    expect(result).toMatchObject({ cancelled: true, timedOut: true, answers: {} });
    const submitResult = bus.events.find(
      (entry) => entry.channel === "@eko24ive/pi-ask:submit-result",
    );
    expect(submitResult?.data).toMatchObject({
      requestId: "late-after-timeout",
      ok: false,
      error: "flow_not_found",
    });
    remoteAsk.disposeAll();
  });

  it("bug 3: RPC flow does not pass a duplicate dialog timeout that can swallow timedOut: true", async () => {
    const initialState = createInitialState({ questions: [singleQuestion] });
    const seenOpts: Array<{ timeout?: number }> = [];

    const select: ExtensionContext["ui"]["select"] = (_title, _options, opts) => {
      seenOpts.push({ timeout: opts?.timeout });
      // Simulate Pi's rpc-mode dialog timeout resolving undefined before dialog-flow's timer.
      if (opts?.timeout) {
        return Promise.resolve(undefined);
      }
      return new Promise<string | undefined>((resolve) => {
        opts?.signal?.addEventListener("abort", () => resolve(undefined), { once: true });
      });
    };

    const result = await runDialogFlow(
      {
        ui: {
          input: () => Promise.resolve(undefined),
          select,
        } as unknown as ExtensionContext["ui"],
      },
      initialState,
      { timeoutSeconds: 0.05 },
    );

    expect(seenOpts).toEqual([{ timeout: undefined }]);
    expect(result).toMatchObject({ cancelled: true, timedOut: true, answers: {} });
  });

  it("bug 4a: TUI mode closes cleanly when the tool AbortSignal fires while open", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "pi-ask-tui-abort-"));
    const logPath = join(tempDir, "abort-events.jsonl");
    const aborterPath = join(tempDir, "aborter.ts");
    await writeFile(
      aborterPath,
      [
        'import { appendFileSync } from "node:fs";',
        "export default function abortCompanion(pi) {",
        "  let activeCtx;",
        '  const log = (channel, data) => appendFileSync(process.env.ASK_ABORT_LOG, JSON.stringify({ channel, data }) + "\\n");',
        '  pi.on("turn_start", (_event, ctx) => { activeCtx = ctx; });',
        '  pi.events.on("@eko24ive/pi-ask:completed", (data) => log("completed", data));',
        '  pi.events.on("@eko24ive/pi-ask:submit-result", (data) => log("submit-result", data));',
        '  pi.events.on("@eko24ive/pi-ask:started", (event) => {',
        '    log("started", event);',
        "    setTimeout(() => {",
        "      activeCtx?.abort();",
        "      setTimeout(() => {",
        '        pi.events.emit("@eko24ive/pi-ask:submit", {',
        '          version: 1, requestId: "after-abort", flowId: event.flowId,',
        '          response: { kind: "answer", answers: { goal: { values: ["fast"] } } },',
        "        });",
        "      }, 150);",
        "    }, 150);",
        "  });",
        "}",
      ].join("\n"),
    );

    const host = await startAskTui(
      {
        statusEnabled: true,
        extraArgs: ["-e", aborterPath],
        env: { ASK_ABORT_LOG: logPath },
      },
      { questions: [{ ...singleQuestion, prompt: "ABORT_ME_PROMPT: Pick one" }] },
    );
    try {
      await host.waitFor(
        (text) => text.includes("ABORT_ME_PROMPT"),
        "the TUI form to open before abort",
      );

      // Wait until the companion extension observes completed and late submit-result.
      const deadline = Date.now() + 10_000;
      let logged: Array<Record<string, unknown>> = [];
      while (Date.now() < deadline) {
        try {
          logged = (await readFile(logPath, "utf8"))
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((line) => record(JSON.parse(line)));
          if (
            logged.some((entry) => entry.channel === "completed") &&
            logged.some((entry) => entry.channel === "submit-result")
          ) {
            break;
          }
        } catch {
          // log file not created yet
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }

      const completed = logged.find((entry) => entry.channel === "completed");
      expect(completed?.data).toMatchObject({
        result: { cancelled: true },
      });
      const lateSubmit = logged.find((entry) => entry.channel === "submit-result");
      expect(lateSubmit?.data).toMatchObject({
        requestId: "after-abort",
        ok: false,
        error: "flow_not_found",
      });
    } finally {
      await host.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  }, 30_000);

  it("bug 4b: TUI runAskFlow settles immediately on a pre-aborted signal without opening custom UI", async () => {
    const controller = new AbortController();
    controller.abort();
    let customCalled = false;

    const result = await runAskFlow(
      {
        cwd: process.cwd(),
        hasUI: true,
        mode: "tui",
        ui: {
          custom: () => {
            customCalled = true;
            return new Promise(() => {});
          },
        },
      } as unknown as ExtensionContext,
      { questions: [singleQuestion] },
      { signal: controller.signal },
    );

    expect(customCalled).toBe(false);
    expect(result).toMatchObject({ cancelled: true, answers: {} });
  });

  it("bug 4c: removes AbortSignal listeners after TUI and RPC flows finish normally", async () => {
    const rpcAbort = new AbortController();
    const rpcResult = await runDialogFlow(
      {
        ui: {
          input: () => Promise.resolve(undefined),
          select: () => Promise.resolve("1. Fast"),
        } as unknown as ExtensionContext["ui"],
      },
      createInitialState({ questions: [singleQuestion] }),
      { signal: rpcAbort.signal, timeoutSeconds: 0 },
    );
    expect(rpcResult).toMatchObject({ cancelled: false, answers: { goal: { values: ["fast"] } } });
    expect(getEventListeners(rpcAbort.signal, "abort")).toHaveLength(0);

    const tuiAbort = new AbortController();
    const bus = new LocalEventBus();
    const remoteAsk = createRemoteAskRuntime(bus as unknown as ExtensionAPI["events"]);
    const custom: ExtensionContext["ui"]["custom"] = async (factory) =>
      await new Promise((resolve) => {
        void Promise.resolve(
          factory(
            { requestRender() {} } as never,
            {
              fg: (_color: string, text: string) => text,
              bold: (text: string) => text,
            } as never,
            {} as never,
            (res) => {
              resolve(res);
            },
          ),
        ).then((component) => {
          expect(getEventListeners(tuiAbort.signal, "abort")).toHaveLength(1);
          component.handleInput?.("\x1b");
        });
      });

    const tuiResult = await runAskFlow(
      {
        cwd: process.cwd(),
        hasUI: true,
        mode: "tui",
        ui: { custom },
      } as unknown as ExtensionContext,
      { questions: [singleQuestion] },
      {
        remote: { runtime: remoteAsk, source: "tool", toolCallId: "tc-listener-cleanup" },
        signal: tuiAbort.signal,
      },
    );
    expect(tuiResult).toMatchObject({ cancelled: true });
    expect(getEventListeners(tuiAbort.signal, "abort")).toHaveLength(0);
    remoteAsk.disposeAll();
  });
});
