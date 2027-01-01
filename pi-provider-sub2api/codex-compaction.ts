import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { calculateCost, type Model, type Tool, type Usage } from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  ExtensionContext,
  SessionBeforeCompactEvent,
  SessionEntry,
} from "@earendil-works/pi-coding-agent";

import { preserveCodexDeveloperPrompt } from "./codex-developer-role.ts";
import { SERVICE_TIER_WIRE } from "./request-modes.ts";
import type { RelayConfig } from "./types.ts";
import { asRecord, discardResponse, errorMessage, isSafeModelId } from "./util.ts";

// Pi's extension loader aliases the public pi-ai package root to its compat entrypoint.
// Resolve serializer runtime candidates first, then import private modules by absolute
// URL so Jiti cannot rewrite subpaths as `compat.js/api/*`.
// A successful resolve is not enough: Pi 1.12.0 can return its extension view, whose
// directory does not contain those modules. Keep trying the other host lookups.
// OMP aliases the same specifiers to a compat shim without these private modules, so load
// everything optionally and skip native compaction when unavailable.
type PrivateRuntime = {
  createGrammarToolInputProperties: (typeof import("@earendil-works/pi-ai/api/constrained-sampling"))["createGrammarToolInputProperties"];
  convertResponsesMessages: (typeof import("@earendil-works/pi-ai/api/openai-responses-shared"))["convertResponsesMessages"];
  prepareResponsesPrompt: (typeof import("@earendil-works/pi-ai/api/openai-responses-shared"))["prepareResponsesPrompt"];
  normalizeContext: (typeof import("@earendil-works/pi-ai/utils/transcript"))["normalizeContext"];
  buildSessionProjection: (typeof import("@earendil-works/pi-coding-agent"))["buildSessionProjection"];
  convertToLlm: (typeof import("@earendil-works/pi-coding-agent"))["convertToLlm"];
};

function canonicalRuntimeEntry(entry: string): string {
  const url = entry.startsWith("file:") ? new URL(entry) : pathToFileURL(entry);
  try {
    return pathToFileURL(realpathSync(fileURLToPath(url))).href;
  } catch {
    return url.href;
  }
}

function piAiEntryFrom(from: string | URL): string | undefined {
  try {
    const manifest = findPackageJSON("@earendil-works/pi-ai", from);
    if (!manifest) return undefined;
    return new URL("./dist/index.js", pathToFileURL(manifest)).href;
  } catch {
    return undefined;
  }
}

function candidateRuntimeEntries(): string[] {
  const entries: string[] = [];
  const seen = new Set<string>();
  const add = (entry: string | undefined) => {
    if (!entry) return;
    const canonical = canonicalRuntimeEntry(entry);
    if (seen.has(canonical)) return;
    seen.add(canonical);
    entries.push(canonical);
  };

  try {
    add(import.meta.resolve("@earendil-works/pi-ai"));
  } catch {
    // Bundled Pi can hide the package from import.meta.resolve.
  }
  if (process.argv[1]) {
    try {
      add(piAiEntryFrom(pathToFileURL(realpathSync(process.argv[1]))));
    } catch {
      // argv[1] may be missing or not a real filesystem path.
    }
  }
  add(piAiEntryFrom(import.meta.url));
  return entries;
}

async function loadPrivateRuntimeFrom(runtimeEntry: string): Promise<PrivateRuntime | undefined> {
  try {
    const sub = (rel: string) => import(new URL(rel, runtimeEntry).href);
    const [constrainedSampling, responsesShared, transcript, codingAgent] = await Promise.all([
      sub("./api/constrained-sampling.js"),
      sub("./api/openai-responses-shared.js"),
      sub("./utils/transcript.js"),
      import("@earendil-works/pi-coding-agent"),
    ]);
    const runtime: PrivateRuntime = {
      createGrammarToolInputProperties: constrainedSampling.createGrammarToolInputProperties,
      convertResponsesMessages: responsesShared.convertResponsesMessages,
      prepareResponsesPrompt: responsesShared.prepareResponsesPrompt,
      normalizeContext: transcript.normalizeContext,
      buildSessionProjection: codingAgent.buildSessionProjection,
      convertToLlm: codingAgent.convertToLlm,
    };
    return Object.values(runtime).every((fn) => typeof fn === "function") ? runtime : undefined;
  } catch {
    return undefined;
  }
}

async function loadPrivateRuntime(): Promise<PrivateRuntime | undefined> {
  for (const runtimeEntry of candidateRuntimeEntries()) {
    const runtime = await loadPrivateRuntimeFrom(runtimeEntry);
    if (runtime) return runtime;
  }
  return undefined;
}

const privateRuntime = await loadPrivateRuntime();

const NATIVE_COMPACTION_KIND = "sub2api-codex-native-compaction";
const LEGACY_VERSION = 1;
const CURRENT_VERSION = 2;
const NATIVE_COMPACTION_SUMMARY = "[OpenAI native compaction checkpoint]";
// Large sessions (200k+ tokens) regularly need more than three minutes for remote compaction.
const COMPACTION_TIMEOUT_MS = 300_000;
const MAX_COMPACTION_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_RETAINED_COMPACTION_TOKENS = 64_000;
const MAX_RETAINED_COMPACTION_BYTES = 16 * 1024 * 1024;
const APPROXIMATE_CHARS_PER_TOKEN = 4;
const ESTIMATED_IMAGE_TOKENS = 1_200;
const SSE_LINE_BREAK = /\r\n|\r|\n/;
const CODEX_TOOL_CALL_PROVIDERS = new Set(["openai", "openai-codex", "opencode"]);
// OpenAI documents `compaction`; some Codex relays emit `compaction_summary`.
// Both are opaque replay items and must be persisted without normalization.
const COMPACTION_ITEM_TYPES = new Set(["compaction", "compaction_summary"]);
const RETAINED_ROLES = new Set(["user", "developer", "system"]);

type JsonObject = Record<string, unknown>;

interface NativeCodexCompactionDetails {
  kind: typeof NATIVE_COMPACTION_KIND;
  version: typeof LEGACY_VERSION | typeof CURRENT_VERSION;
  provider: string;
  api: "openai-codex-responses";
  model: string;
  responsesUrl: string;
  compactedWindow: JsonObject[];
  compactResponseId?: string;
  createdAt: string;
}

type NativeCheckpoint = {
  index: number;
  entry: Extract<SessionEntry, { type: "compaction" }>;
  details: NativeCodexCompactionDetails;
};

const normalizeUrl = (value: string) => value.trim().replace(/\/+$/, "");
const isNonNegativeNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

function isCompactionItem(value: unknown): value is JsonObject {
  const item = asRecord(value);
  return (
    item !== undefined &&
    typeof item.type === "string" &&
    COMPACTION_ITEM_TYPES.has(item.type) &&
    (item.id === undefined ||
      item.id === null ||
      (typeof item.id === "string" && item.id.length > 0)) &&
    typeof item.encrypted_content === "string" &&
    item.encrypted_content.length > 0
  );
}

function isRetainedMessage(value: unknown, legacy: boolean): value is JsonObject {
  const item = asRecord(value);
  if (!item) return false;
  if (legacy) {
    if (
      item.type !== "message" ||
      item.role !== "user" ||
      typeof item.id !== "string" ||
      item.id.length === 0 ||
      item.status !== "completed"
    ) {
      return false;
    }
  } else if (
    (item.type !== undefined && item.type !== "message") ||
    typeof item.role !== "string" ||
    !RETAINED_ROLES.has(item.role)
  ) {
    return false;
  }
  if (typeof item.content === "string") return true;
  if (!Array.isArray(item.content)) return false;
  for (const part of item.content) {
    const obj = asRecord(part);
    if (
      !obj ||
      (obj.type === "input_text"
        ? typeof obj.text !== "string"
        : obj.type !== "input_image" || typeof obj.image_url !== "string")
    ) {
      return false;
    }
  }
  return true;
}

function parseCompactedWindow(
  value: unknown,
  version: typeof LEGACY_VERSION | typeof CURRENT_VERSION,
): JsonObject[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const last = value.length - 1;
  if (!isCompactionItem(value[last])) return undefined;
  const legacy = version === LEGACY_VERSION;
  for (let i = 0; i < last; i += 1) {
    if (!isRetainedMessage(value[i], legacy)) return undefined;
  }
  return structuredClone(value) as JsonObject[];
}

function estimateRetainedMessageTokens(item: JsonObject) {
  const { content } = item;
  if (typeof content === "string") return Math.ceil(content.length / APPROXIMATE_CHARS_PER_TOKEN);
  if (!Array.isArray(content)) return 0;
  let tokens = 0;
  for (const part of content) {
    const obj = asRecord(part);
    if (!obj) continue;
    if (obj.type === "input_text" && typeof obj.text === "string") {
      tokens += Math.ceil(obj.text.length / APPROXIMATE_CHARS_PER_TOKEN);
    } else if (obj.type === "input_image") {
      tokens += ESTIMATED_IMAGE_TOKENS;
    }
  }
  return tokens;
}

function selectRetainedV2Messages(input: JsonObject[]) {
  let remainingTokens = MAX_RETAINED_COMPACTION_TOKENS;
  let remainingBytes = MAX_RETAINED_COMPACTION_BYTES;
  const retained: JsonObject[] = [];
  for (let i = input.length - 1; i >= 0; i -= 1) {
    const item = input[i]!;
    if (!isRetainedMessage(item, false)) continue;
    const tokens = estimateRetainedMessageTokens(item);
    if (tokens > remainingTokens) break;
    const bytes = Buffer.byteLength(JSON.stringify(item), "utf8");
    if (bytes > remainingBytes) break;
    retained.push(item);
    remainingTokens -= tokens;
    remainingBytes -= bytes;
  }
  retained.reverse();
  return retained;
}

function parseNativeCompactionDetails(value: unknown): NativeCodexCompactionDetails | undefined {
  const record = asRecord(value);
  if (
    !record ||
    record.kind !== NATIVE_COMPACTION_KIND ||
    (record.version !== LEGACY_VERSION && record.version !== CURRENT_VERSION) ||
    typeof record.provider !== "string" ||
    record.api !== "openai-codex-responses" ||
    typeof record.model !== "string" ||
    typeof record.responsesUrl !== "string" ||
    typeof record.createdAt !== "string" ||
    (record.compactResponseId !== undefined && typeof record.compactResponseId !== "string")
  ) {
    return undefined;
  }
  const compactedWindow = parseCompactedWindow(record.compactedWindow, record.version);
  if (!compactedWindow) return undefined;
  return {
    kind: NATIVE_COMPACTION_KIND,
    version: record.version,
    provider: record.provider,
    api: "openai-codex-responses",
    model: record.model,
    responsesUrl: normalizeUrl(record.responsesUrl),
    compactedWindow,
    compactResponseId: record.compactResponseId,
    createdAt: record.createdAt,
  };
}

function resolveNativeCheckpoint(
  branch: readonly SessionEntry[],
  relay: RelayConfig,
  model: Model<any>,
):
  | { status: "none" }
  | { status: "invalid"; reason: string }
  | { status: "valid"; checkpoint: NativeCheckpoint } {
  let index = branch.length - 1;
  while (index >= 0 && branch[index]?.type !== "compaction") index -= 1;
  if (index < 0) return { status: "none" };
  const entry = branch[index] as Extract<SessionEntry, { type: "compaction" }>;
  const claimsNative =
    entry.summary === NATIVE_COMPACTION_SUMMARY ||
    asRecord(entry.details)?.kind === NATIVE_COMPACTION_KIND;
  if (!claimsNative) return { status: "none" };

  const details = parseNativeCompactionDetails(entry.details);
  if (!details) return { status: "invalid", reason: "checkpoint details are malformed" };
  if (
    details.provider !== relay.provider ||
    details.api !== model.api ||
    details.model !== model.id ||
    details.responsesUrl !== normalizeUrl(relay.responsesUrl)
  ) {
    return { status: "invalid", reason: "checkpoint belongs to a different model or relay" };
  }
  return { status: "valid", checkpoint: { index, entry, details } };
}

function serializeMessages(
  rt: PrivateRuntime,
  pi: ExtensionAPI,
  model: Model<any>,
  messages: ReturnType<PrivateRuntime["buildSessionProjection"]>["messages"],
  replay?: { initialEffort?: string },
) {
  const activeNames = new Set(pi.getActiveTools());
  const activeTools: Tool[] = [];
  for (const tool of pi.getAllTools()) {
    if (activeNames.has(tool.name)) {
      activeTools.push({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      });
    }
  }
  const compat = asRecord(model.compat);
  const supportsGrammarTools = compat?.supportsOpenAIGrammarTools === true;
  // Mirror the host Codex adapter's serializer options so the replay prefix matches.
  const llmMessages = rt.convertToLlm(messages);
  // A compact request has its own current prompt; fold transcript updates
  // there even if live turns keep them in place. Replay must match the turn.
  const midConvo = replay !== undefined && compat?.supportsMidConvoSystemMessages === true;
  const context =
    midConvo && llmMessages[0]?.role === "system"
      ? rt.normalizeContext({ messages: llmMessages })
      : rt.normalizeContext({ systemPrompt: "", messages: llmMessages, tools: activeTools });
  const options = {
    grammarToolInputProperties: rt.createGrammarToolInputProperties(
      activeTools,
      supportsGrammarTools,
    ),
    supportsMidConvoSystemMessages: midConvo,
    supportsAdditionalTools: compat?.supportsAdditionalTools === true,
    supportsToolSearch: compat?.supportsToolSearch === true,
    toolOptions: {
      strict: null,
      supportsStrictMode:
        typeof compat?.supportsStrictMode === "boolean" ? compat.supportsStrictMode : true,
      supportsOpenAIGrammarTools: supportsGrammarTools,
    },
  };
  const items = (replay
    ? rt.prepareResponsesPrompt(model, context, CODEX_TOOL_CALL_PROVIDERS, {
        ...options,
        configurationUpdateEffort: compat?.supportsMidConvoEffort
          ? replay.initialEffort
          : undefined,
        effortBaseline: "initial",
      }).input
    : rt.convertResponsesMessages(
        model,
        context,
        CODEX_TOOL_CALL_PROVIDERS,
        options,
      )) as unknown as JsonObject[];

  if (replay) {
    // Historical changes precede assistant output. Only the synthetic effort
    // for a forthcoming turn can appear at the end, and Pi may coalesce it.
    if (isEffortUpdate(items.at(-1))) items.pop();
    // Keep Pi's entire live prologue (prompt and any tool declarations) before the summary.
    const summaryIndex = items.findIndex((item) => item.role === "user");
    return summaryIndex < 0 ? [] : items.slice(summaryIndex);
  }
  // Pi folds transcript system updates into the lead by default. It belongs to the live
  // request, not the history we retain or match for replay.
  const lead = items[0];
  return lead &&
    (lead.type === undefined || lead.type === "message") &&
    (lead.role === "developer" || lead.role === "system") &&
    context.messages.some((message) => message.role === "system")
    ? items.slice(1)
    : items;
}

function buildCompactionInput(
  rt: PrivateRuntime,
  pi: ExtensionAPI,
  model: Model<any>,
  branch: SessionEntry[],
  checkpoint: NativeCheckpoint | undefined,
) {
  const projection = rt.buildSessionProjection(branch, branch.at(-1)?.id ?? null);
  if (!checkpoint) return serializeMessages(rt, pi, model, projection.messages);

  const postIds = new Set<string>();
  for (let i = checkpoint.index + 1; i < branch.length; i += 1) postIds.add(branch[i]!.id);
  const postMessages: typeof projection.messages = [];
  for (const entry of projection.entries) {
    if (postIds.has(entry.sourceEntry.id)) postMessages.push(...entry.messages);
  }
  return [...checkpoint.details.compactedWindow, ...serializeMessages(rt, pi, model, postMessages)];
}

function parseCompactionUsage(model: Model<any>, value: unknown): Usage | undefined {
  if (value === undefined) return undefined;
  const record = asRecord(value);
  const inputDetails = record ? asRecord(record.input_tokens_details) : undefined;
  const outputDetails = record ? asRecord(record.output_tokens_details) : undefined;
  const totalInput = record?.input_tokens;
  const cacheRead = inputDetails?.cached_tokens;
  const rawCacheWrite = inputDetails?.cache_write_tokens;
  const output = record?.output_tokens;
  const reasoning = outputDetails?.reasoning_tokens;
  const totalTokens = record?.total_tokens;
  if (
    !isNonNegativeNumber(totalInput) ||
    !isNonNegativeNumber(cacheRead) ||
    (rawCacheWrite !== undefined && !isNonNegativeNumber(rawCacheWrite)) ||
    !isNonNegativeNumber(output) ||
    !isNonNegativeNumber(reasoning) ||
    !isNonNegativeNumber(totalTokens)
  ) {
    throw new Error("remote compaction completed with invalid usage");
  }
  const cacheWrite = rawCacheWrite ?? 0;
  const usage: Usage = {
    input: Math.max(0, totalInput - cacheRead - cacheWrite),
    output,
    cacheRead,
    cacheWrite,
    reasoning,
    totalTokens: totalTokens || totalInput + output,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
  calculateCost(model, usage);
  return usage;
}

function normalizeCreatedAt(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value > 1_000_000_000_000 ? value : value * 1000).toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const timestamp = Date.parse(value);
    return Number.isNaN(timestamp) ? value.trim() : new Date(timestamp).toISOString();
  }
  return new Date().toISOString();
}

function remoteCompactionFailureMessage(event: JsonObject) {
  const error = asRecord(event.response)?.error ?? event.error;
  if (typeof error === "string" && error.trim()) return error.trim();
  const message = asRecord(error)?.message ?? event.message;
  return typeof message === "string" && message.trim()
    ? message.trim()
    : "upstream response failed";
}

// Stream-parses the SSE response per chunk without buffering the full 32 MiB
// payload or accumulating intermediate event arrays in memory.
async function parseRemoteCompactionResponse(response: Response, model: Model<any>) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_COMPACTION_RESPONSE_BYTES) {
    discardResponse(response);
    throw new Error(`response exceeds ${MAX_COMPACTION_RESPONSE_BYTES} bytes`);
  }

  let completedResponse: JsonObject | undefined;
  let outputItemCount = 0;
  const compactionItems: JsonObject[] = [];
  let dataLines: string[] = [];

  const flushEvent = () => {
    if (dataLines.length === 0) return;
    const data = (dataLines.length === 1 ? dataLines[0]! : dataLines.join("\n")).trim();
    dataLines = [];
    if (!data || data === "[DONE]") return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      throw new Error("remote compaction stream returned invalid JSON");
    }
    const event = asRecord(parsed);
    if (!event) throw new Error("remote compaction stream returned an invalid event");
    if (completedResponse) {
      throw new Error("remote compaction stream returned an event after response.completed");
    }
    if (event.type === "error" || event.type === "response.failed") {
      throw new Error(`remote compaction failed: ${remoteCompactionFailureMessage(event)}`);
    }
    if (event.type === "response.output_item.done") {
      outputItemCount += 1;
      if (isCompactionItem(event.item)) compactionItems.push(event.item);
    } else if (event.type === "response.completed") {
      const completed = asRecord(event.response);
      if (!completed)
        throw new Error("remote compaction stream returned an invalid completed event");
      completedResponse = completed;
    }
  };

  if (response.body) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytesRead = 0;
    let remainder = "";
    let pendingCR = false;
    let streamDone = false;

    const consume = (chunk: string, final: boolean) => {
      if (!chunk && !final) return;
      if (pendingCR) {
        pendingCR = false;
        if (chunk.startsWith("\n")) chunk = chunk.slice(1);
      }
      const text = remainder + chunk;
      const lines = text.split(SSE_LINE_BREAK);
      remainder = final ? "" : (lines.pop() ?? "");
      if (!final && text.endsWith("\r")) pendingCR = true;
      for (const line of lines) {
        if (line === "") flushEvent();
        else if (line.startsWith("data:")) {
          dataLines.push(line.charCodeAt(5) === 32 ? line.slice(6) : line.slice(5));
        }
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          streamDone = true;
          break;
        }
        bytesRead += value.byteLength;
        if (bytesRead > MAX_COMPACTION_RESPONSE_BYTES) {
          throw new Error(`response exceeds ${MAX_COMPACTION_RESPONSE_BYTES} bytes`);
        }
        consume(decoder.decode(value, { stream: true }), false);
      }
      const tail = decoder.decode();
      if (tail || remainder) consume(tail, true);
      flushEvent();
    } finally {
      if (!streamDone) await reader.cancel().catch(() => undefined);
    }
  }

  if (!completedResponse) {
    throw new Error("remote compaction stream closed before response.completed");
  }
  if (compactionItems.length !== 1) {
    throw new Error(
      `remote compaction expected exactly one compaction output item, got ${compactionItems.length} from ${outputItemCount} output items`,
    );
  }
  if (typeof completedResponse.id !== "string" || completedResponse.id.length === 0) {
    throw new Error("remote compaction completed without a response id");
  }

  return {
    compactionItem: compactionItems[0]!,
    responseId: completedResponse.id,
    createdAt: normalizeCreatedAt(completedResponse.created_at),
    usage: parseCompactionUsage(model, completedResponse.usage),
  };
}

async function compactRemotely(params: {
  relay: RelayConfig;
  model: Model<any>;
  input: JsonObject[];
  lead?: ReturnType<PrivateRuntime["convertResponsesMessages"]>[number];
  serviceTier?: string;
  signal: AbortSignal;
}) {
  const signal = AbortSignal.any([params.signal, AbortSignal.timeout(COMPACTION_TIMEOUT_MS)]);
  const compactionRequest = {
    model: params.model.id,
    input: [...(params.lead ? [params.lead] : []), ...params.input, { type: "compaction_trigger" }],
    service_tier: params.serviceTier,
    stream: true,
    store: false,
  };
  const body =
    preserveCodexDeveloperPrompt(compactionRequest, {
      id: params.model.id,
      api: "openai-codex-responses",
    }) ?? compactionRequest;
  const response = await fetch(normalizeUrl(params.relay.responsesUrl), {
    method: "POST",
    headers: {
      Accept: "text/event-stream",
      Authorization: `Bearer ${params.relay.apiKey}`,
      "Content-Type": "application/json",
      "x-codex-beta-features": "remote_compaction_v2",
    },
    body: JSON.stringify(body),
    redirect: "error",
    signal,
  });
  if (!response.ok) {
    discardResponse(response);
    throw new Error(`remote compaction returned HTTP ${response.status}`);
  }
  const contentType = response.headers.get("content-type")?.toLowerCase();
  if (contentType && !contentType.includes("text/event-stream")) {
    discardResponse(response);
    throw new Error("remote compaction returned a non-SSE response");
  }

  const parsed = await parseRemoteCompactionResponse(response, params.model);
  return {
    compactedWindow: [
      ...structuredClone(selectRetainedV2Messages(params.input)),
      parsed.compactionItem,
    ],
    compactResponseId: parsed.responseId,
    createdAt: parsed.createdAt,
    usage: parsed.usage,
  };
}

function findUniqueSequence(items: unknown[], sequence: unknown[]) {
  if (sequence.length === 0 || sequence.length > items.length) return undefined;
  let matchIndex: number | undefined;
  const limit = items.length - sequence.length;
  for (let index = 0; index <= limit; index += 1) {
    let offset = 0;
    while (offset < sequence.length && isDeepStrictEqual(items[index + offset], sequence[offset])) {
      offset += 1;
    }
    if (offset < sequence.length) continue;
    if (matchIndex !== undefined) return undefined;
    matchIndex = index;
  }
  return matchIndex;
}

function isEffortUpdate(
  item: unknown,
): item is { type: "configuration_update"; reasoning: { effort: string } } {
  const obj = asRecord(item);
  return (
    obj?.type === "configuration_update" && typeof asRecord(obj.reasoning)?.effort === "string"
  );
}

function rewriteProviderPayload(
  rt: PrivateRuntime,
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  relay: RelayConfig,
  payload: unknown,
) {
  const model = ctx.model;
  const request = asRecord(payload);
  if (
    !model ||
    model.api !== "openai-codex-responses" ||
    !request ||
    request.model !== model.id ||
    !Array.isArray(request.input)
  ) {
    return undefined;
  }

  const branch = ctx.sessionManager.getBranch() as SessionEntry[];
  const checkpoint = resolveNativeCheckpoint(branch, relay, model);
  if (checkpoint.status !== "valid") return undefined;

  const { entry, index, details } = checkpoint.checkpoint;
  let hasFirstKept = false;
  for (let i = 0; i < index; i += 1) {
    if (branch[i]?.id === entry.firstKeptEntryId) {
      hasFirstKept = true;
      break;
    }
  }
  if (!hasFirstKept) return undefined;

  const prefixMessages = rt.buildSessionProjection(branch.slice(0, index + 1), entry.id).messages;
  const rawEffort = asRecord(request.reasoning)?.effort;
  const initialEffort = typeof rawEffort === "string" ? rawEffort : undefined;
  const expectedPrefix = serializeMessages(rt, pi, model, prefixMessages, { initialEffort });
  const prefixIndex = findUniqueSequence(request.input, expectedPrefix);
  if (prefixIndex === undefined) return undefined;

  const prologue = request.input.slice(0, prefixIndex);
  const precedingEffort = prologue.findLast(isEffortUpdate)?.reasoning.effort ?? initialEffort;
  // Pi omits repeated efforts. The tail can still depend on the last change
  // in the history we replace with the opaque checkpoint.
  const lastChange = expectedPrefix.findLast(isEffortUpdate);
  const retainedChange =
    lastChange && lastChange.reasoning.effort !== precedingEffort ? [lastChange] : [];

  const rewritten: JsonObject = {
    ...request,
    input: [
      ...prologue,
      ...details.compactedWindow,
      ...retainedChange,
      ...request.input.slice(prefixIndex + expectedPrefix.length),
    ],
  };
  delete rewritten.previous_response_id;
  delete rewritten.messages;
  return rewritten;
}

function parseCompressArguments(args: string) {
  const trimmed = args.trim();
  if (!trimmed) return {};
  const parts = trimmed.split(/\s+/);
  const tierOf = (value: string) =>
    Object.hasOwn(SERVICE_TIER_WIRE, value)
      ? SERVICE_TIER_WIRE[value as keyof typeof SERVICE_TIER_WIRE]
      : undefined;
  if (parts.length === 1) {
    const tier = tierOf(parts[0]!);
    if (tier) return { serviceTier: tier };
  }
  if (parts.length > 2 || !isSafeModelId(parts[0])) return undefined;
  const serviceTier = parts[1] === undefined ? undefined : tierOf(parts[1]);
  if (parts[1] !== undefined && !serviceTier) return undefined;
  return { model: parts[0], serviceTier };
}

export function registerCodexCompaction(
  pi: ExtensionAPI,
  getRelay: (provider: string) => RelayConfig | undefined,
  // Resolves the conversation model's tier, never the compress_model override.
  getConversationServiceTier: (model: Model<any>) => string | undefined = () => undefined,
  enableCommand = false,
) {
  const rt = privateRuntime;
  // Hosts without pi's private serializer modules (OMP's compat shim) keep their own compaction.
  if (!rt) return;

  const supportedRelay = (ctx: ExtensionContext) =>
    ctx.model?.api === "openai-codex-responses" ? getRelay(ctx.model.provider) : undefined;

  let pending:
    | {
        model?: string;
        serviceTier?: (typeof SERVICE_TIER_WIRE)[keyof typeof SERVICE_TIER_WIRE];
        marker: string;
        sessionId: string;
        provider: string;
        conversationModel: string;
      }
    | undefined;

  if (enableCommand) {
    pi.registerCommand("openai-compress", {
      description: "Compact with OpenAI: [model] [default|fast|ultrafast] (one request only)",
      handler: async (args, ctx) => {
        const relay = supportedRelay(ctx);
        if (!relay || !ctx.model) {
          ctx.ui.notify("/openai-compress requires a Sub2API OpenAI Codex model.", "warning");
          return;
        }
        const options = parseCompressArguments(args);
        if (!options) {
          ctx.ui.notify("Usage: /openai-compress [model] [default|fast|ultrafast]", "warning");
          return;
        }
        if (pending || !ctx.isIdle()) {
          ctx.ui.notify("Wait for the active request or compaction to finish.", "warning");
          return;
        }
        const request = {
          ...options,
          marker: `sub2api-openai-compress:${randomUUID()}`,
          sessionId: ctx.sessionManager.getSessionId(),
          provider: relay.provider,
          conversationModel: ctx.model.id,
        };
        pending = request;
        const clear = () => {
          if (pending === request) pending = undefined;
        };
        const onError = (error: Error) => {
          clear();
          ctx.ui.notify(`OpenAI compaction failed: ${errorMessage(error)}`, "error");
        };
        try {
          ctx.compact({
            // Correlate the asynchronous hook with this command; never sent to the provider.
            customInstructions: request.marker,
            onComplete: () => {
              clear();
              ctx.ui.notify("OpenAI compaction completed.", "info");
            },
            onError,
          });
        } catch (error) {
          onError(error instanceof Error ? error : new Error(String(error)));
        }
      },
    });
  }

  pi.on("session_before_compact", async (event: SessionBeforeCompactEvent, ctx) => {
    const command = pending?.marker === event.customInstructions ? pending : undefined;
    const relay = supportedRelay(ctx);
    const model = ctx.model;
    if (
      command &&
      (command.sessionId !== ctx.sessionManager.getSessionId() ||
        command.provider !== relay?.provider ||
        command.conversationModel !== model?.id)
    ) {
      return { cancel: true };
    }
    if (!relay || !model) return undefined;

    const branch = event.branchEntries as SessionEntry[];
    const prior = resolveNativeCheckpoint(branch, relay, model);
    if (prior.status === "invalid") {
      if (ctx.hasUI) ctx.ui.notify(`Codex native compaction stopped: ${prior.reason}`, "error");
      return { cancel: true };
    }
    const activeCheckpoint = prior.status === "valid" ? prior.checkpoint : undefined;
    // Pi can summarize only a checkpoint's marker, so a session that holds one stays native.
    if (!relay.nativeCompaction && !activeCheckpoint && !command) return undefined;
    try {
      const input = buildCompactionInput(rt, pi, model, branch, activeCheckpoint);
      const compressModelId = command?.model ?? relay.compressModel ?? model.id;
      // Unknown relay model IDs are valid overrides, but must not inherit conversation prices.
      const compressModel =
        compressModelId === model.id
          ? model
          : (ctx.modelRegistry.find(relay.provider, compressModelId) ?? {
              ...model,
              id: compressModelId,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            });
      // Use the conversation model's role and Pi's Unicode normalization.
      const [lead] = rt.convertResponsesMessages(
        model,
        rt.normalizeContext({ systemPrompt: ctx.getSystemPrompt(), messages: [] }),
        CODEX_TOOL_CALL_PROVIDERS,
      );
      const compacted = await compactRemotely({
        relay,
        model: compressModel,
        input,
        lead,
        serviceTier:
          command?.serviceTier ??
          (relay.compressServiceTier
            ? SERVICE_TIER_WIRE[relay.compressServiceTier]
            : getConversationServiceTier(model)),
        signal: event.signal,
      });
      if (ctx.hasUI && !command && event.customInstructions?.trim()) {
        ctx.ui.notify("Native compaction ignores custom instructions.", "info");
      }
      return {
        compaction: {
          summary: NATIVE_COMPACTION_SUMMARY,
          firstKeptEntryId: event.preparation.firstKeptEntryId,
          tokensBefore: event.preparation.tokensBefore,
          usage: compacted.usage,
          details: {
            kind: NATIVE_COMPACTION_KIND,
            version: CURRENT_VERSION,
            provider: relay.provider,
            api: "openai-codex-responses",
            model: model.id,
            responsesUrl: normalizeUrl(relay.responsesUrl),
            compactedWindow: compacted.compactedWindow,
            compactResponseId: compacted.compactResponseId,
            createdAt: compacted.createdAt,
          } satisfies NativeCodexCompactionDetails,
        },
      };
    } catch (error) {
      if (command || event.signal.aborted || activeCheckpoint) {
        if (!event.signal.aborted && ctx.hasUI) {
          ctx.ui.notify(`Codex native compaction stopped: ${errorMessage(error)}`, "error");
        }
        return { cancel: true };
      }
      if (ctx.hasUI) {
        ctx.ui.notify(
          `Codex native compaction unavailable; using Pi compaction: ${errorMessage(error)}`,
          "warning",
        );
      }
      return undefined;
    }
  });

  pi.on("before_provider_request", (event, ctx) => {
    const relay = supportedRelay(ctx);
    return relay ? rewriteProviderPayload(rt, pi, ctx, relay, event.payload) : undefined;
  });
}
