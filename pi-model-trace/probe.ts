import { aborted, stripVTControlCharacters } from "node:util";
import type {
  Api,
  AssistantMessage,
  Model,
  ModelThinkingLevel,
  TextSignatureV1,
} from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { parseNumbers, type Challenge } from "./vendor/lmfpd-sdk/index.js";

const TIMEOUT_MS = 10 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;

export interface Probe {
  text: string;
  expected_count: number;
  count: number;
  error?: string;
  responder?: string;
  elapsedMs: number;
  retried: boolean;
}

export interface Totals {
  tokens: number;
  cost: number;
}

// Pi Responses stores both commentary and final answers as text blocks.
function isCommentary(signature?: string): boolean {
  if (!signature?.startsWith("{")) return false;
  try {
    const payload = JSON.parse(signature) as Partial<TextSignatureV1>;
    return payload.v === 1 && typeof payload.id === "string" && payload.phase === "commentary";
  } catch {
    return false; // Plain IDs and other providers' opaque signatures carry no phase.
  }
}

function outputBytes(message: AssistantMessage): number {
  let size = 0;
  for (const block of message.content) {
    switch (block.type) {
      case "text":
        size += Buffer.byteLength(block.text);
        break;
      case "thinking":
        size += Buffer.byteLength(block.thinking);
        break;
      case "toolCall":
        size += Buffer.byteLength(JSON.stringify(block.arguments));
        break;
    }
  }
  return size;
}

function account(pi: ExtensionAPI, message: AssistantMessage, totals: Totals) {
  const { provider, responseModel, model, usage } = message;
  const tokens =
    usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
  if (!tokens && !usage.cost.total) return;
  totals.tokens += tokens;
  totals.cost += usage.cost.total;
  pi.appendUsage?.({ kind: "model-trace", provider, model: responseModel ?? model, usage });
}

interface Batch {
  pi: ExtensionAPI;
  ctx: ExtensionCommandContext;
  model: Model<Api>;
  thinking: ModelThinkingLevel;
  signal: AbortSignal;
  totals: Totals;
}

async function attempt(batch: Batch, challenge: Challenge, progress: (count: number) => void) {
  const { ctx, model, thinking } = batch;
  const controller = new AbortController();
  const signal = AbortSignal.any([batch.signal, controller.signal]);
  const timer = setTimeout(() => controller.abort("超时"), TIMEOUT_MS);
  const stopped = aborted(signal, controller);
  let latest: AssistantMessage | undefined;
  async function read() {
    const stream = ctx.modelRegistry.streamSimple(
      model,
      {
        messages: [{ role: "user", content: challenge.prompt, timestamp: Date.now() }],
      },
      { signal, reasoning: thinking === "off" ? undefined : thinking, maxRetries: 0 },
    );
    let bytes = 0;
    let text = "";
    let nextUpdate = 0;
    for await (const event of stream) {
      if (signal.aborted) return;
      // The last delta can already carry billing even when we must stop immediately.
      if ("partial" in event) latest = event.partial;
      if (!("delta" in event)) continue;
      bytes += Buffer.byteLength(event.delta);
      if (bytes > MAX_BYTES) {
        controller.abort("超过 1 MiB");
        return;
      }
      if (event.type === "text_delta") {
        text += event.delta;
        if (Date.now() >= nextUpdate) {
          try {
            progress(parseNumbers(text).length);
          } catch {
            controller.abort("本地进度更新失败");
            return;
          }
          nextUpdate = Date.now() + 150;
        }
      }
    }
    return stream.result();
  }
  try {
    // A custom provider may ignore abort or never yield another event.
    const message = await Promise.race([read(), stopped]);
    if (batch.signal.aborted) return { error: "已取消" };
    if (controller.signal.aborted)
      return { message: latest, error: String(controller.signal.reason) };
    return { message };
  } catch {
    // Never echo provider errors: they can contain credentials and raw completions.
    return { message: latest, error: "提供商错误", retry: true };
  } finally {
    clearTimeout(timer);
  }
}

export async function runProbe(
  batch: Batch,
  challenge: Challenge,
  index: number,
  update: (status: string) => void,
): Promise<Probe> {
  const started = Date.now();
  const { expected_count } = challenge;
  const result: Probe = { text: "", count: 0, expected_count, retried: false, elapsedMs: 0 };
  for (let i = 0; i < 2 && !batch.signal.aborted; i++) {
    if (i) {
      result.retried = true;
      batch.ctx.ui.notify("ModelTrace: probe " + (index + 1) + " failed, retrying…", "warning");
      update("重试");
    }
    const { message, error, retry } = await attempt(batch, challenge, (count) =>
      update(count + "/" + expected_count),
    );
    if (batch.signal.aborted) break;
    if (message) account(batch.pi, message, batch.totals);
    result.responder = message?.responseModel
      ? stripVTControlCharacters(`${message.provider}/${message.responseModel}`)
          .replaceAll(/\s+/gu, " ")
          .slice(0, 160)
      : undefined;
    if (retry && !i) continue;
    if (error || !message) result.error = error ?? "无响应";
    else if (outputBytes(message) > MAX_BYTES) result.error = "超过 1 MiB";
    else if (message.stopReason === "error") {
      if (!i) continue;
      result.error = "提供商错误";
    } else if (message.stopReason !== "stop") result.error = "未完成 (" + message.stopReason + ")";
    else {
      result.text = message.content
        .filter((block) => block.type === "text")
        .filter((block) => !isCommentary(block.textSignature))
        .map((block) => block.text)
        .join("\n");
      result.count = parseNumbers(result.text).length;
    }
    break;
  }
  result.elapsedMs = Date.now() - started;
  if (!batch.signal.aborted)
    update(result.error ? "失败" : result.count + "/" + expected_count + " ✓");
  return result;
}
