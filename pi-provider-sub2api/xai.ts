import type {
  Api,
  AssistantMessageEventStream,
  Model,
  SimpleStreamOptions,
  TranscriptContext,
} from "@earendil-works/pi-ai";

import { XAI_RESPONSES_API } from "./model-metadata.ts";
import { XAI_EFFORTS, XAI_EFFORT_SET } from "./types.ts";
import type {
  BuiltinModelMetadata,
  DiscoveredModel,
  XaiEffort,
  XaiRemoteReasoning,
} from "./types.ts";
import {
  asRecord,
  firstMaxTokensWithinContext,
  firstPositiveInteger,
  toInputModalities,
  toPositiveInteger,
} from "./util.ts";

const DEFAULT_CONTEXT_WINDOW = 200_000;
const DEFAULT_MAX_TOKENS = 16_384;
const PI_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const GROK_PREFIXES = ["xai/", "x-ai/", "grok/"];
const GROK_MEDIA_IDS = new Set([
  "grok-imagine",
  "grok-imagine-1",
  "grok-imagine-edit",
  "grok-video-1.5",
]);
const GROK_MEDIA_PREFIXES = ["imagine", "grok-imagine-image", "grok-imagine-video"];
const GROK_CLIENT_TOOL_CACHE_HEADER = "X-Sub2API-Grok-Client-Tool-Cache";
const ENCRYPTED_REASONING = "reasoning.encrypted_content";

// Mirrors Sub2API's IsGrokImagineModel. Normalization is for classification only;
// registered IDs keep their original spelling.
export function isGrokMediaModel(modelId: string) {
  let normalized = modelId.trim().toLowerCase();
  for (const candidate of GROK_PREFIXES) {
    if (normalized.startsWith(candidate)) {
      normalized = normalized.slice(candidate.length).trim();
      break;
    }
  }
  return (
    GROK_MEDIA_IDS.has(normalized) ||
    GROK_MEDIA_PREFIXES.some((mediaPrefix) => normalized.startsWith(mediaPrefix))
  );
}

function toXaiEffort(value: unknown): XaiEffort | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return XAI_EFFORT_SET.has(normalized) ? (normalized as XaiEffort) : undefined;
}

function toEffortList(entries: unknown[], read: (entry: unknown) => unknown): XaiEffort[] {
  const efforts = new Set<XaiEffort>();
  for (const entry of entries) {
    const effort = toXaiEffort(read(entry));
    if (effort) efforts.add(effort);
  }
  return XAI_EFFORTS.filter((effort) => efforts.has(effort));
}

export function pickXaiReasoning(model: Record<string, unknown>): XaiRemoteReasoning {
  const flag = model.supportsReasoningEffort;
  let efforts: XaiEffort[] | undefined;
  if (Array.isArray(model.reasoningEfforts)) {
    efforts = toEffortList(model.reasoningEfforts, (entry) => asRecord(entry)?.value);
  } else {
    const levels = Array.isArray(model.supported_reasoning_levels)
      ? model.supported_reasoning_levels
      : Array.isArray(model.supportedReasoningLevels)
        ? model.supportedReasoningLevels
        : undefined;
    if (levels) {
      efforts = toEffortList(levels, (entry) =>
        typeof entry === "string" ? entry : asRecord(entry)?.effort,
      );
    }
  }
  return {
    ...(typeof flag === "boolean" ? { supportsReasoningEffort: flag } : {}),
    ...(efforts ? { efforts } : {}),
  };
}

// Reads a catalog thinking map with Pi's level semantics: null disables a level,
// xhigh/max need an explicit value, and an unset `off` sends "none". A present map
// is an authoritative bound, even when it enables no recognized effort.
function catalogEfforts(metadata: BuiltinModelMetadata | undefined): XaiEffort[] | undefined {
  const map = asRecord(metadata?.thinkingLevelMap);
  if (!map) return undefined;
  const efforts = new Set<XaiEffort>();
  for (const level of PI_THINKING_LEVELS) {
    const mapped = map[level];
    if (mapped === null || ((level === "xhigh" || level === "max") && mapped === undefined)) {
      continue;
    }
    const effort = toXaiEffort(mapped ?? (level === "off" ? "none" : level));
    if (effort) efforts.add(effort);
  }
  return XAI_EFFORTS.filter((effort) => efforts.has(effort));
}

// Resolves each field independently: remote inventory, cached xAI catalog, bundled
// xAI catalog, then defaults. Catalog entries are exact-ID matches.
export function resolveXaiMetadata(
  model: DiscoveredModel,
  cached: BuiltinModelMetadata | undefined,
  bundled: BuiltinModelMetadata | undefined,
) {
  const contextWindow =
    firstPositiveInteger(model.contextWindow, cached?.contextWindow, bundled?.contextWindow) ??
    DEFAULT_CONTEXT_WINDOW;
  const maxTokens =
    firstMaxTokensWithinContext(
      contextWindow,
      ...(model.remoteMaxTokens ?? [model.maxTokens]),
      toPositiveInteger(cached?.maxTokens),
      toPositiveInteger(bundled?.maxTokens),
    ) ?? Math.min(DEFAULT_MAX_TOKENS, contextWindow);
  const input = model.input ??
    toInputModalities(cached?.input) ??
    toInputModalities(bundled?.input) ?? ["text"];

  const remote = model.xaiReasoning ?? {};
  const reasoning =
    remote.supportsReasoningEffort === true ||
    remote.efforts?.some((effort) => effort !== "none") === true ||
    (typeof cached?.reasoning === "boolean" ? cached.reasoning : bundled?.reasoning === true);
  const efforts =
    remote.supportsReasoningEffort === false
      ? []
      : (remote.efforts ?? catalogEfforts(cached) ?? catalogEfforts(bundled) ?? []);

  let thinkingLevelMap: NonNullable<Model<Api>["thinkingLevelMap"]> | undefined;
  if (reasoning) {
    const supported = new Set(efforts);
    const pick = (effort: XaiEffort) => (supported.has(effort) ? effort : null);
    // Without configurable efforts only `off` remains selectable; its mapping stays
    // unset so the request wrapper can omit the reasoning control entirely.
    thinkingLevelMap = {
      ...(efforts.length ? { off: pick("none") } : {}),
      minimal: null,
      low: pick("low"),
      medium: pick("medium"),
      high: pick("high"),
      xhigh: pick("xhigh"),
      max: null,
    };
  }
  return {
    contextWindow,
    maxTokens,
    input,
    reasoning,
    thinkingLevelMap,
    cost: cached?.cost ?? bundled?.cost,
  };
}

function hasSupportedEffort(model: Model<Api>, effort: string) {
  const map = model.thinkingLevelMap;
  if (!map) return false;
  for (const key in map) {
    if (map[key as keyof typeof map] === effort) return true;
  }
  return false;
}

// Applied after the caller's payload hooks so they cannot reintroduce stored
// responses, an unsupported effort, or drop encrypted reasoning.
function normalizeXaiPayload(payload: unknown, model: Model<Api>): unknown {
  const request = asRecord(payload);
  if (!request) return payload;
  const normalized: Record<string, unknown> = { ...request, store: false };

  // A level whose mapping is unset (the no-override `off`) makes the adapter send
  // `effort: "none"`; omit any effort the model does not advertise instead.
  const effort = asRecord(normalized.reasoning)?.effort;
  if (
    normalized.reasoning !== undefined &&
    (!model.reasoning || typeof effort !== "string" || !hasSupportedEffort(model, effort))
  ) {
    delete normalized.reasoning;
  }
  if (!model.reasoning) return normalized;
  const include = Array.isArray(normalized.include) ? (normalized.include as unknown[]) : [];
  normalized.include = include.includes(ENCRYPTED_REASONING)
    ? include
    : [...include, ENCRYPTED_REASONING];
  return normalized;
}

export function streamXai(
  model: Model<Api>,
  context: TranscriptContext,
  options: SimpleStreamOptions = {},
): AssistantMessageEventStream {
  if (!XAI_RESPONSES_API) {
    throw new Error("Pi's OpenAI Responses adapter is unavailable for this xAI entry");
  }
  const { onPayload } = options;
  const upstreamFetch = options.fetch ?? globalThis.fetch;
  return XAI_RESPONSES_API.streamSimple(model, context, {
    ...options,
    onPayload: async (payload, payloadModel) => {
      const replacement = await onPayload?.(payload, payloadModel);
      return normalizeXaiPayload(replacement ?? payload, payloadModel);
    },
    // Request-scoped: rejects redirects and keeps client functions named web_search or
    // x_search local by opting out of Sub2API's Free-account mixed-tool cache route.
    fetch: (input, init) => {
      const request = input instanceof Request ? input : undefined;
      const headers = new Headers(init?.headers ?? request?.headers);
      headers.set(GROK_CLIENT_TOOL_CACHE_HEADER, "off");
      return upstreamFetch(input, { ...init, headers, redirect: "error" });
    },
  });
}
