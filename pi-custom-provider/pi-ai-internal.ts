// ---------------------------------------------------------------------------
// Adapted internals from @earendil-works/pi-ai (`dist/api/simple-options.js`,
// `dist/api/transform-messages.js`, and `dist/utils/estimate.js`), aligned with 1.10.0.
//
// Pi's extension module mapping exposes selected public entrypoints,
// including transcript helpers, but the `api/*` submodules cannot be
// imported at extension runtime (static, dynamic, or `import.meta.resolve` all
// fail under the compiled pi binary). `test/vendored-drift.test.ts` compares this
// file with the pinned host's on the same fixtures, so a pin bump that changes
// upstream fails there until it is ported here.
// ---------------------------------------------------------------------------

import {
  clampThinkingLevel,
  getSystemMessageText,
  type Api,
  type AssistantMessage,
  type ImageContent,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type StreamOptions,
  type SystemMessage,
  type TextContent,
  type Tool,
  type ToolCall,
  type ToolResultMessage,
  type TranscriptContext,
  type Usage,
  type UserMessage,
} from "@earendil-works/pi-ai";

// ---------------------------------------------------------------------------
// utils/estimate.js
// ---------------------------------------------------------------------------

const CHARS_PER_TOKEN = 3.5;
const ESTIMATED_IMAGE_CHARS = 4800;

function calculateContextTokens(usage: Usage): number {
  return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "undefined";
  } catch {
    return "[unserializable]";
  }
}

function estimateContentTokens(
  content: UserMessage["content"] | ToolResultMessage["content"],
): number {
  if (typeof content === "string") return Math.ceil(content.length / CHARS_PER_TOKEN);
  let chars = 0;
  for (const block of content) {
    chars += block.type === "text" ? block.text.length : ESTIMATED_IMAGE_CHARS;
  }
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

function estimateToolsTokens(tools: Pick<Tool, "name">[] | undefined): number {
  return tools && tools.length > 0
    ? Math.ceil(safeJsonStringify(tools).length / CHARS_PER_TOKEN)
    : 0;
}

function estimateMessageTokens(message: Message): number {
  if (message.role === "system") {
    return (
      Math.ceil(getSystemMessageText(message).length / CHARS_PER_TOKEN) +
      estimateToolsTokens(message.toolsAdded) +
      estimateToolsTokens(message.toolsRemoved)
    );
  }
  if (message.role === "user" || message.role === "toolResult") {
    return estimateContentTokens(message.content);
  }
  let chars = 0;
  for (const block of message.content) {
    if (block.type === "text") chars += block.text.length;
    else if (block.type === "thinking") chars += block.thinking.length;
    else chars += block.name.length + safeJsonStringify(block.arguments).length;
  }
  return Math.ceil(chars / CHARS_PER_TOKEN);
}

export function estimateContextTokens(context: TranscriptContext | Message[]): {
  tokens: number;
  usageTokens: number;
  trailingTokens: number;
  lastUsageIndex: number | null;
} {
  const messages: Message[] = Array.isArray(context) ? context : context.messages;
  let latestPrefixTimestamp = Number.NEGATIVE_INFINITY;
  let lastUsageIndex: number | null = null;
  let usageTokens = 0;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (
      message.role === "assistant" &&
      // A newer prefix message (e.g. compaction summary) invalidates earlier usage.
      message.timestamp >= latestPrefixTimestamp &&
      message.stopReason !== "aborted" &&
      message.stopReason !== "error"
    ) {
      const total = calculateContextTokens(message.usage);
      if (total > 0) {
        usageTokens = total;
        lastUsageIndex = i;
      }
    }
    latestPrefixTimestamp = Math.max(latestPrefixTimestamp, message.timestamp);
  }
  let trailingTokens = 0;
  for (let i = lastUsageIndex === null ? 0 : lastUsageIndex + 1; i < messages.length; i++) {
    trailingTokens += estimateMessageTokens(messages[i]!);
  }
  return { tokens: usageTokens + trailingTokens, usageTokens, trailingTokens, lastUsageIndex };
}

// ---------------------------------------------------------------------------
// api/simple-options.js
// ---------------------------------------------------------------------------

const CONTEXT_SAFETY_TOKENS = 4096;
const CONTEXT_SAFETY_RATIO = 0.15;
const MIN_OUTPUT_WITH_RATIO_MARGIN = 32768;
const MIN_MAX_TOKENS = 1;

export function clampMaxTokensToContext(
  model: Model<Api>,
  context: TranscriptContext,
  maxTokens: number,
): number {
  if (model.contextWindow <= 0) return Math.max(MIN_MAX_TOKENS, maxTokens);
  const input = estimateContextTokens(context).tokens;
  const margin = Math.max(CONTEXT_SAFETY_TOKENS, Math.ceil(input * CONTEXT_SAFETY_RATIO));
  let room = model.contextWindow - input - margin;
  if (room < MIN_OUTPUT_WITH_RATIO_MARGIN) {
    room = Math.min(
      MIN_OUTPUT_WITH_RATIO_MARGIN,
      model.contextWindow - input - CONTEXT_SAFETY_TOKENS,
    );
  }
  return Math.min(maxTokens, Math.max(MIN_MAX_TOKENS, room));
}

export function buildBaseOptions(
  model: Model<Api>,
  context: TranscriptContext,
  options?: SimpleStreamOptions,
  apiKey?: string,
): StreamOptions {
  const effectiveThinkingLevel = clampThinkingLevel(model, options?.reasoning ?? "off");
  const thinkingLevelParams = model.samplingParamsByThinkingLevel?.[effectiveThinkingLevel];
  const samplingParams =
    model.samplingParams || thinkingLevelParams || options?.samplingParams
      ? { ...model.samplingParams, ...thinkingLevelParams, ...options?.samplingParams }
      : undefined;
  return {
    temperature: options?.temperature,
    samplingParams,
    maxTokens: clampMaxTokensToContext(model, context, options?.maxTokens ?? model.maxTokens),
    signal: options?.signal,
    telemetry: options?.telemetry,
    apiKey: apiKey || options?.apiKey,
    fetch: options?.fetch,
    transport: options?.transport,
    cacheRetention: options?.cacheRetention,
    sessionId: options?.sessionId,
    disableContinuation: options?.disableContinuation,
    headers: options?.headers,
    identity: options?.identity,
    onPayload: options?.onPayload,
    onResponse: options?.onResponse,
    onProviderStreamEvent: options?.onProviderStreamEvent,
    timeoutMs: options?.timeoutMs,
    websocketConnectTimeoutMs: options?.websocketConnectTimeoutMs,
    maxRetries: options?.maxRetries,
    maxRetryDelayMs: options?.maxRetryDelayMs,
    metadata: options?.metadata,
    env: options?.env,
  };
}

// ---------------------------------------------------------------------------
// api/transform-messages.js
// ---------------------------------------------------------------------------

const NON_VISION_USER_IMAGE_PLACEHOLDER = "(image omitted: model does not support images)";
const NON_VISION_TOOL_IMAGE_PLACEHOLDER = "(tool image omitted: model does not support images)";

function replaceImagesWithPlaceholder(
  content: (TextContent | ImageContent)[],
  placeholder: string,
): (TextContent | ImageContent)[] {
  let result: (TextContent | ImageContent)[] | undefined;
  let previousWasPlaceholder = false;
  for (let i = 0; i < content.length; i++) {
    const block = content[i]!;
    if (block.type === "image") {
      result ??= content.slice(0, i);
      if (!previousWasPlaceholder) result.push({ type: "text", text: placeholder });
      previousWasPlaceholder = true;
    } else {
      result?.push(block);
      previousWasPlaceholder = block.text === placeholder;
    }
  }
  return result ?? content;
}

/**
 * Single-pass equivalent of pi-ai's `transformMessages`: normalizes null content,
 * downgrades unsupported images, strips cross-model thinking/signatures, normalizes
 * tool call IDs, skips errored/aborted turns, holds mid-tool-call system messages,
 * and synthesizes missing tool results for orphaned calls.
 */
export function transformMessages(
  messages: Message[],
  model: Model<Api>,
  normalizeToolCallId?: (id: string, model: Model<Api>, source: AssistantMessage) => string,
): Message[] {
  const supportsImages = model.input.includes("image");
  const toolCallIdMap = new Map<string, string>();
  const result: Message[] = [];
  let pendingToolCalls: ToolCall[] = [];
  const existingToolResultIds = new Set<string>();
  const heldSystemMessages: SystemMessage[] = [];

  const closePendingToolCalls = () => {
    if (pendingToolCalls.length > 0) {
      for (const tc of pendingToolCalls) {
        if (!existingToolResultIds.has(tc.id)) {
          result.push({
            role: "toolResult",
            toolCallId: tc.id,
            toolName: tc.name,
            content: [{ type: "text", text: "No result provided" }],
            isError: true,
            timestamp: Date.now(),
          });
        }
      }
      pendingToolCalls = [];
      existingToolResultIds.clear();
    }
    if (heldSystemMessages.length > 0) {
      result.push(...heldSystemMessages);
      heldSystemMessages.length = 0;
    }
  };

  for (const rawMsg of messages) {
    const msg = rawMsg.content == null ? ({ ...rawMsg, content: [] } as Message) : rawMsg;
    if (msg.role === "assistant") {
      closePendingToolCalls();
      const isSameModel =
        msg.provider === model.provider && msg.api === model.api && msg.model === model.id;
      if (msg.stopReason === "error" || msg.stopReason === "aborted") {
        if (!isSameModel && normalizeToolCallId) {
          for (const block of msg.content) {
            if (block.type === "toolCall") {
              const normalizedId = normalizeToolCallId(block.id, model, msg);
              if (normalizedId !== block.id) toolCallIdMap.set(block.id, normalizedId);
            }
          }
        }
        continue;
      }
      const content: AssistantMessage["content"] = [];
      const toolCalls: ToolCall[] = [];
      for (const block of msg.content) {
        if (block.type === "thinking") {
          if (!isSameModel) continue;
          if (
            block.redacted ||
            block.thinkingSignature ||
            (block.thinking && block.thinking.trim() !== "")
          ) {
            content.push(block);
          }
        } else if (block.type === "text") {
          content.push(isSameModel ? block : { type: "text", text: block.text });
        } else if (block.type === "toolCall") {
          let normalized = block;
          if (!isSameModel && block.thoughtSignature) {
            normalized = { ...block };
            delete normalized.thoughtSignature;
          }
          if (!isSameModel && normalizeToolCallId) {
            const normalizedId = normalizeToolCallId(block.id, model, msg);
            if (normalizedId !== block.id) {
              toolCallIdMap.set(block.id, normalizedId);
              normalized = { ...normalized, id: normalizedId };
            }
          }
          content.push(normalized);
          toolCalls.push(normalized);
        } else {
          content.push(block);
        }
      }
      if (toolCalls.length > 0) {
        pendingToolCalls = toolCalls;
        existingToolResultIds.clear();
      }
      result.push({ ...msg, content });
    } else if (msg.role === "toolResult") {
      const content = supportsImages
        ? msg.content
        : replaceImagesWithPlaceholder(msg.content, NON_VISION_TOOL_IMAGE_PLACEHOLDER);
      const mappedId = toolCallIdMap.get(msg.toolCallId);
      const toolCallId = mappedId && mappedId !== msg.toolCallId ? mappedId : msg.toolCallId;
      existingToolResultIds.add(toolCallId);
      result.push(
        content === msg.content && toolCallId === msg.toolCallId
          ? msg
          : { ...msg, content, toolCallId },
      );
    } else if (msg.role === "system") {
      if (pendingToolCalls.length > 0) heldSystemMessages.push(msg);
      else result.push(msg);
    } else if (msg.role === "user") {
      closePendingToolCalls();
      result.push(
        !supportsImages && Array.isArray(msg.content)
          ? {
              ...msg,
              content: replaceImagesWithPlaceholder(msg.content, NON_VISION_USER_IMAGE_PLACEHOLDER),
            }
          : msg,
      );
    } else {
      result.push(msg);
    }
  }
  closePendingToolCalls();
  return result;
}
