// ---------------------------------------------------------------------------
// Ollama chat API (`api: "ollama-chat"`, POST /api/chat over NDJSON)
// ---------------------------------------------------------------------------

import { setTimeout as sleep } from "node:timers/promises";

import {
  calculateCost,
  clampThinkingLevel,
  collapseSystemMessages,
  createAssistantMessageEventStream,
  getCurrentTools,
  getSystemMessageText,
  parseToolCallArguments,
  type Api,
  type AssistantMessage,
  type AssistantMessageEventStream,
  type Model,
  type SimpleStreamOptions,
  type StreamOptions,
  type TextContent,
  type ThinkingContent,
  type ToolCall,
  type ToolResultMessage,
  type TranscriptContext,
  type UserMessage,
} from "@earendil-works/pi-ai";

import { buildBaseOptions, transformMessages } from "./pi-ai-internal.ts";
import type { JsonRecord } from "./types.ts";
import { asRecord, hasHeader, hasKeys, readResponseText, toNonNegativeNumber } from "./util.ts";

export const OLLAMA_SHOW_CONCURRENCY = 4;
const OLLAMA_MAX_ERROR_BODY_CHARS = 4000;
const TRAILING_SLASHES_RE = /\/+$/;

/** pi thinking levels mapped onto the effort strings Ollama's `think` accepts. */
export const OLLAMA_THINKING_LEVELS = ["low", "medium", "high", "max"];

interface OllamaChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  thinking?: string;
  images?: string[];
  tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[];
  tool_name?: string;
  tool_call_id?: string;
}

/** Extract text blocks and base64 images from a pi message content value. */
function ollamaContentParts(content: UserMessage["content"] | ToolResultMessage["content"]): {
  text: string;
  images?: string[];
} {
  if (typeof content === "string") return { text: content };
  if (content.length === 1 && content[0]!.type === "text") return { text: content[0]!.text };
  const text: string[] = [];
  let images: string[] | undefined;
  for (const block of content) {
    if (block.type === "text") text.push(block.text);
    else if (block.type === "image") (images ??= []).push(block.data);
  }
  return { text: text.join("\n"), images };
}

function toOllamaMessages(context: TranscriptContext): OllamaChatMessage[] {
  const messages: OllamaChatMessage[] = [];
  for (const message of context.messages) {
    if (message.role === "system") {
      const text = getSystemMessageText(message).trim();
      if (text) messages.push({ role: "system", content: text });
    } else if (message.role === "assistant") {
      const textParts: string[] = [];
      const thinkingParts: string[] = [];
      const toolCalls: NonNullable<OllamaChatMessage["tool_calls"]> = [];
      for (const block of message.content) {
        if (block.type === "text") textParts.push(block.text);
        else if (block.type === "thinking") thinkingParts.push(block.thinking);
        else if (block.type === "toolCall") {
          toolCalls.push({ function: { name: block.name, arguments: block.arguments ?? {} } });
        }
      }
      const thinking = thinkingParts.join("\n");
      messages.push({
        role: "assistant",
        content: textParts.join("\n"),
        ...(thinking ? { thinking } : {}),
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
    } else {
      const { text, images } = ollamaContentParts(message.content);
      messages.push({
        role: message.role === "user" ? "user" : "tool",
        content: text,
        ...(message.role === "toolResult"
          ? { tool_name: message.toolName, tool_call_id: message.toolCallId }
          : {}),
        ...(images ? { images } : {}),
      });
    }
  }
  return messages;
}

/**
 * Map pi's reasoning option to Ollama's `think` field (`boolean` or effort string).
 * Non-thinking models omit the field; an unset or `off` level sends `false` explicitly.
 */
function ollamaThink(
  model: Model<Api>,
  options?: SimpleStreamOptions,
): boolean | string | undefined {
  if (!model.reasoning) return undefined;
  if (!options?.reasoning) return false;
  const level = clampThinkingLevel(model, options.reasoning);
  if (level === "off") return false;
  const mapped = model.thinkingLevelMap?.[level];
  return typeof mapped === "string" ? mapped : true;
}

function buildOllamaPayload(
  model: Model<Api>,
  context: TranscriptContext,
  options: StreamOptions,
  think: boolean | string | undefined,
): JsonRecord {
  const ollamaOptions: JsonRecord = {};
  if (typeof options.temperature === "number") ollamaOptions.temperature = options.temperature;
  if (typeof options.maxTokens === "number") ollamaOptions.num_predict = options.maxTokens;
  if (model.contextWindow > 0) ollamaOptions.num_ctx = model.contextWindow;
  if (options.samplingParams) Object.assign(ollamaOptions, options.samplingParams);
  const payload: JsonRecord = {
    model: model.id,
    messages: toOllamaMessages(context),
    stream: true,
  };
  if (think !== undefined) payload.think = think;
  if (hasKeys(ollamaOptions)) payload.options = ollamaOptions;
  const tools = getCurrentTools(context.messages);
  if (tools.length > 0) {
    payload.tools = tools.map((tool) => ({
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
  }
  return payload;
}

/** Read an ndjson response body line by line, invoking `onLine` per JSON object. */
async function readNdjson(
  response: Response,
  onLine: (value: JsonRecord) => Promise<void>,
): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let value: unknown;
    try {
      value = JSON.parse(trimmed);
    } catch {
      return; // tolerate partial/garbage lines between valid chunks
    }
    const record = asRecord(value);
    if (record) await onLine(record);
  };
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let start = 0;
    let newline = buffer.indexOf("\n", start);
    while (newline >= 0) {
      await flush(buffer.slice(start, newline));
      start = newline + 1;
      newline = buffer.indexOf("\n", start);
    }
    if (start > 0) buffer = buffer.slice(start);
    if (done) break;
  }
  await flush(buffer);
}

/**
 * Stream a completion from Ollama's native chat API (`POST {baseUrl}/api/chat`).
 * The response is NDJSON: each line is a partial `message` chunk until a final
 * line with `done: true` carries `done_reason` and token counts.
 */
function streamOllamaChat(
  model: Model<Api>,
  context: TranscriptContext,
  options?: StreamOptions & { think?: boolean | string },
): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();

  (async () => {
    const output: AssistantMessage = {
      role: "assistant",
      content: [],
      api: model.api,
      provider: model.provider,
      model: model.id,
      usage: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason: "pending",
      timestamp: Date.now(),
    };

    try {
      let payload: unknown = buildOllamaPayload(model, context, options ?? {}, options?.think);
      const nextPayload = await options?.onPayload?.(payload, model);
      if (nextPayload !== undefined) payload = nextPayload;
      const serializedPayload = JSON.stringify(payload);

      const headers: Record<string, string> = {
        "content-type": "application/json",
        ...model.headers,
      };
      for (const [key, value] of Object.entries(options?.headers ?? {})) {
        if (value === null) delete headers[key];
        else headers[key] = value;
      }
      if (options?.apiKey && !hasHeader(headers, "authorization")) {
        headers.Authorization = `Bearer ${options.apiKey}`;
      }

      const fetchImpl = options?.fetch ?? fetch;
      const url = `${model.baseUrl.replace(TRAILING_SLASHES_RE, "")}/api/chat`;
      const maxRetries = options?.maxRetries ?? 0;
      const maxRetryDelayMs = options?.maxRetryDelayMs ?? 60_000;
      const timeoutSignal =
        options?.timeoutMs !== undefined ? AbortSignal.timeout(options.timeoutMs) : undefined;
      const signal =
        options?.signal && timeoutSignal
          ? AbortSignal.any([options.signal, timeoutSignal])
          : (options?.signal ?? timeoutSignal ?? null);

      let response: Response | undefined;
      for (let attempt = 0; ; attempt++) {
        const backoff = Math.min(maxRetryDelayMs, 500 * 2 ** attempt);
        try {
          response = await fetchImpl(url, {
            method: "POST",
            headers,
            body: serializedPayload,
            signal,
          });
        } catch (error) {
          if (attempt < maxRetries && !options?.signal?.aborted) {
            await sleep(backoff, undefined, { signal: options?.signal });
            continue;
          }
          throw error;
        }
        await options?.onResponse?.(
          { status: response.status, headers: Object.fromEntries(response.headers.entries()) },
          model,
        );
        const retriable = response.status === 429 || response.status >= 500;
        if (retriable && attempt < maxRetries && !options?.signal?.aborted) {
          const retryAfter = Number(response.headers.get("retry-after") ?? Number.NaN);
          const requested = Number.isFinite(retryAfter) ? retryAfter * 1000 : 0;
          await response.body?.cancel().catch(() => undefined);
          await sleep(Math.min(maxRetryDelayMs, Math.max(requested, backoff)), undefined, {
            signal: options?.signal,
          });
          continue;
        }
        break;
      }

      if (!response) throw new Error("Ollama request produced no response");
      if (!response.ok) {
        const body = await readResponseText(response, OLLAMA_MAX_ERROR_BODY_CHARS).catch(() => "");
        let parsedError: unknown;
        try {
          parsedError = asRecord(JSON.parse(body))?.error;
        } catch {
          parsedError = undefined;
        }
        const detail =
          typeof parsedError === "string" && parsedError.trim()
            ? parsedError
            : body || response.statusText;
        throw new Error(`HTTP ${response.status}: ${detail}`);
      }

      stream.push({ type: "start", partial: output });

      let active: { block: TextContent | ThinkingContent; index: number } | undefined;
      const closeBlock = () => {
        if (!active) return;
        const { block, index } = active;
        stream.push(
          block.type === "text"
            ? { type: "text_end", contentIndex: index, content: block.text, partial: output }
            : {
                type: "thinking_end",
                contentIndex: index,
                content: block.thinking,
                partial: output,
              },
        );
        active = undefined;
      };
      const pushDelta = (type: "text" | "thinking", delta: string) => {
        if (!delta) return;
        if (active?.block.type !== type) {
          closeBlock();
          const block: TextContent | ThinkingContent =
            type === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "" };
          const index = output.content.push(block) - 1;
          active = { block, index };
          stream.push({
            type: type === "text" ? "text_start" : "thinking_start",
            contentIndex: index,
            partial: output,
          });
        }
        if (active.block.type === "text") active.block.text += delta;
        else active.block.thinking += delta;
        stream.push({
          type: type === "text" ? "text_delta" : "thinking_delta",
          contentIndex: active.index,
          delta,
          partial: output,
        });
      };

      let toolCallIndex = 0;
      let sawDone = false;
      await readNdjson(response, async (chunk) => {
        await options?.onProviderStreamEvent?.(chunk, model);
        const message = asRecord(chunk.message);
        if (typeof message?.thinking === "string") pushDelta("thinking", message.thinking);
        if (typeof message?.content === "string") pushDelta("text", message.content);
        if (Array.isArray(message?.tool_calls)) {
          for (const rawCall of message.tool_calls) {
            const fn = asRecord(asRecord(rawCall)?.function);
            if (typeof fn?.name !== "string" || !fn.name) continue;
            const rawArgs = fn.arguments;
            const recordArgs = asRecord(rawArgs);
            const args =
              rawArgs === undefined
                ? { arguments: {} }
                : recordArgs
                  ? { arguments: recordArgs as ToolCall["arguments"] }
                  : parseToolCallArguments(
                      typeof rawArgs === "string" ? rawArgs : JSON.stringify(rawArgs),
                    );
            const toolCall: ToolCall = {
              type: "toolCall",
              // Ollama does not generate call ids; synthesize one for matching.
              id: `ollama_call_${toolCallIndex++}`,
              name: fn.name,
              ...args,
            };
            closeBlock();
            const contentIndex = output.content.push(toolCall) - 1;
            stream.push({ type: "toolcall_start", contentIndex, partial: output });
            stream.push({ type: "toolcall_end", contentIndex, toolCall, partial: output });
          }
        }
        if (chunk.done === true) {
          sawDone = true;
          const input = toNonNegativeNumber(chunk.prompt_eval_count) ?? 0;
          const cacheRead = toNonNegativeNumber(chunk.prompt_eval_cached_count) ?? 0;
          const outputTokens = toNonNegativeNumber(chunk.eval_count) ?? 0;
          Object.assign(output.usage, {
            input,
            output: outputTokens,
            cacheRead,
            cacheWrite: 0,
            totalTokens: input + outputTokens + cacheRead,
          });
          output.usage.cost = calculateCost(model, output.usage);
          const reason = typeof chunk.done_reason === "string" ? chunk.done_reason : "stop";
          output.rawStopReason = reason;
          output.stopReason =
            reason === "length" ? "length" : toolCallIndex > 0 ? "toolUse" : "stop";
        }
        if (typeof chunk.error === "string" && chunk.error.trim()) throw new Error(chunk.error);
      });

      closeBlock();

      if (options?.signal?.aborted) throw new Error("Request was aborted");
      if (!sawDone || output.stopReason === "pending") {
        throw new Error("Ollama stream ended without a done event");
      }
      stream.push({
        type: "done",
        reason: output.stopReason as "stop" | "length" | "toolUse",
        message: output,
      });
      stream.end();
    } catch (error) {
      output.stopReason = options?.signal?.aborted ? "aborted" : "error";
      output.errorMessage = error instanceof Error ? error.message : String(error);
      stream.push({ type: "error", reason: output.stopReason, error: output });
      stream.end();
    }
  })();

  return stream;
}

export const streamOllamaChatSimple = (
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
): AssistantMessageEventStream => {
  const transcript = collapseSystemMessages(context);
  const base = buildBaseOptions(model, transcript, options);
  const transformed = transformMessages(transcript.messages, model);
  return streamOllamaChat(
    model,
    { ...transcript, messages: transformed },
    { ...base, think: ollamaThink(model, options) },
  );
};
