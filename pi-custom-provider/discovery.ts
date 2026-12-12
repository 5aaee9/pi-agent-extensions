import type { ProviderConfig, ProviderModelConfig } from "@earendil-works/pi-coding-agent";

import { resolveConfigValue, toProviderValue } from "./config.ts";
import { inputTypesFromModalities, parseModelList, pickCostRecord } from "./model-metadata.ts";
import {
  OLLAMA_SHOW_CONCURRENCY,
  OLLAMA_THINKING_LEVELS,
  streamOllamaChatSimple,
} from "./ollama.ts";
import { parseThinkingLevelMap } from "./thinking.ts";
import type {
  CacheDocument,
  DiscoveredModel,
  JsonRecord,
  ProviderDefinition,
  ThinkingLevelMap,
} from "./types.ts";
import { asRecord, fetchJson, hasHeader, mergeCompat, toPositiveInteger } from "./util.ts";

const DEFAULT_CONTEXT_WINDOW = 128_000;
const DEFAULT_MAX_TOKENS = 16_384;

async function discoveryHeaders(
  provider: ProviderDefinition,
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(provider.headers)) {
    headers[key] = (await resolveConfigValue(value, signal)) ?? value;
  }
  const apiKey = await resolveConfigValue(provider.apiKey, signal);
  if (apiKey && !hasHeader(headers, provider.authHeader)) {
    if (provider.authHeader === "x-api-key") headers["x-api-key"] = apiKey;
    else headers.Authorization = `Bearer ${apiKey}`;
  }
  headers.Accept ??= "application/json";
  if (provider.api === "anthropic-messages") headers["anthropic-version"] ??= "2023-06-01";
  return headers;
}

async function fetchModels(
  provider: ProviderDefinition,
  signal: AbortSignal,
): Promise<DiscoveredModel[]> {
  const headers = await discoveryHeaders(provider, signal);
  const payload = await fetchJson(provider.modelsURL, signal, headers);
  const values = Array.isArray(payload)
    ? payload
    : (asRecord(payload)?.data ?? asRecord(payload)?.models);
  if (!Array.isArray(values)) throw new Error("model response must contain a data or models array");
  const entries =
    provider.api === "ollama-chat"
      ? await enrichOllamaModels(
          provider,
          values.map((value) => asRecord(value) ?? {}),
          headers,
          signal,
        )
      : values;
  return parseModelList(entries, provider.api);
}

/**
 * Ollama `/api/tags` only lists model names. `POST /api/show` per model reveals
 * `capabilities` (e.g. "thinking", "vision", "tools") and `model_info`, whose
 * `*.context_length` key carries the trained context window. The results are
 * folded back into the generic metadata record so `parseDiscoveredModel` sees
 * the usual `reasoning`/`input_modalities`/`context_window` fields.
 */
async function enrichOllamaModels(
  provider: ProviderDefinition,
  records: JsonRecord[],
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<JsonRecord[]> {
  const showURL = `${provider.requestBaseURL}/api/show`;
  const result = Array.from<JsonRecord>({ length: records.length });
  let cursor = 0;
  const worker = async () => {
    while (cursor < records.length) {
      const index = cursor++;
      const record = records[index]!;
      result[index] = record;
      const name = record.model ?? record.name ?? record.id;
      if (typeof name !== "string" || !name.trim()) continue;
      try {
        const shown = asRecord(
          await fetchJson(showURL, signal, headers, undefined, JSON.stringify({ model: name })),
        );
        if (shown) result[index] = mergeOllamaShowRecord(record, shown);
      } catch (error) {
        if (signal.aborted) throw error;
        console.warn(`[custom-provider:${provider.name}] /api/show failed for ${name}:`, error);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(OLLAMA_SHOW_CONCURRENCY, records.length) }, worker),
  );
  return result;
}

function mergeOllamaShowRecord(tag: JsonRecord, shown: JsonRecord): JsonRecord {
  const merged: JsonRecord = { ...tag };
  if (Array.isArray(shown.capabilities)) {
    let hasCapabilities = false;
    let thinking = false;
    let vision = false;
    for (const value of shown.capabilities) {
      if (typeof value !== "string") continue;
      hasCapabilities = true;
      const lower = value.toLowerCase();
      if (lower === "thinking") thinking = true;
      else if (lower === "vision") vision = true;
    }
    if (hasCapabilities) {
      merged.reasoning = thinking;
      if (vision) merged.input_modalities = ["text", "image"];
      // Ollama thinking-capable models accept effort strings low/medium/high/max.
      if (thinking) merged.supported_reasoning_levels = [...OLLAMA_THINKING_LEVELS];
    }
  }
  const modelInfo = asRecord(shown.model_info);
  if (modelInfo) {
    for (const [key, value] of Object.entries(modelInfo)) {
      if (!key.toLowerCase().endsWith(".context_length")) continue;
      const context = toPositiveInteger(value);
      if (context !== undefined) {
        merged.context_window ??= context;
        break;
      }
    }
  }
  return merged;
}

/**
 * Apply provider-level heuristics after upstream parsing and models.dev
 * enrichment: `reasoningPattern` marks models reasoning-capable by id, and
 * `modelDefaults` fills any field still unprovided (`thinkingLevelMap` defaults
 * apply only to reasoning models).
 */
export function applyProviderHeuristics(
  provider: ProviderDefinition,
  model: DiscoveredModel,
): DiscoveredModel {
  const patternMatched = !model.reasoningProvided && provider.reasoningPattern?.test(model.id);
  const defaults = provider.modelDefaults;
  if (!patternMatched && !defaults) return model;

  const next = { ...model };
  if (patternMatched) {
    next.reasoning = true;
    next.reasoningProvided = true;
  }
  if (!defaults) return next;

  if (!next.reasoningProvided && typeof defaults.reasoning === "boolean") {
    next.reasoning = defaults.reasoning;
    next.reasoningProvided = true;
  }
  if (!next.inputProvided && Array.isArray(defaults.input)) {
    next.input = inputTypesFromModalities(defaults.input);
    next.inputProvided = true;
  }
  next.contextWindow ??= toPositiveInteger(defaults.contextWindow ?? defaults.context_window);
  next.maxTokens ??= toPositiveInteger(defaults.maxTokens ?? defaults.max_tokens);
  if (!next.costProvided) {
    const picked = pickCostRecord(asRecord(defaults.cost));
    if (picked.provided) {
      next.cost = picked.cost;
      next.costProvided = true;
      next.costFields = picked.fields;
    }
  }
  if (next.reasoning && !next.thinkingLevelMapProvided) {
    const map = parseThinkingLevelMap(defaults.thinkingLevelMap);
    if (map) {
      next.thinkingLevelMap = map;
      next.thinkingLevelMapProvided = true;
    }
  }
  if (
    next.rank === undefined &&
    typeof defaults.rank === "number" &&
    Number.isFinite(defaults.rank)
  ) {
    next.rank = defaults.rank;
  }
  if (next.label === undefined && typeof defaults.label === "string") {
    const label = defaults.label.trim();
    if (label) next.label = label;
  }
  next.compat = mergeCompat(asRecord(defaults.compat), next.compat);
  return next;
}

export function modelConfigForProvider(
  provider: ProviderDefinition,
  discovered: DiscoveredModel,
): Extract<ProviderModelConfig, { reasoning: boolean }> {
  const override = provider.modelOverrides[discovered.id];
  const overrideCompat = asRecord(override?.compat);
  const contextWindow =
    (typeof override?.contextWindow === "number"
      ? override.contextWindow
      : discovered.contextWindow) ?? DEFAULT_CONTEXT_WINDOW;
  const maxTokens = Math.min(
    (typeof override?.maxTokens === "number" ? override.maxTokens : discovered.maxTokens) ??
      DEFAULT_MAX_TOKENS,
    contextWindow,
  );
  const rank =
    typeof override?.rank === "number" && Number.isFinite(override.rank)
      ? override.rank
      : discovered.rank;
  const label = (typeof override?.label === "string" && override.label.trim()) || discovered.label;
  return {
    id: discovered.id,
    name:
      typeof override?.name === "string" && override.name.trim() ? override.name : discovered.name,
    api: provider.api,
    baseUrl: provider.requestBaseURL,
    reasoning: typeof override?.reasoning === "boolean" ? override.reasoning : discovered.reasoning,
    thinkingLevelMap:
      override?.thinkingLevelMap !== undefined
        ? structuredClone(override.thinkingLevelMap as ThinkingLevelMap)
        : discovered.thinkingLevelMap,
    input: Array.isArray(override?.input)
      ? structuredClone(override.input as ("text" | "image")[])
      : discovered.input,
    cost: asRecord(override?.cost)
      ? structuredClone(override!.cost as ProviderModelConfig["cost"])
      : discovered.cost,
    contextWindow,
    maxTokens,
    compat: mergeCompat(
      provider.compat,
      discovered.compat,
      overrideCompat ? structuredClone(overrideCompat) : undefined,
    ),
    ...(rank !== undefined ? { rank } : {}),
    ...(label !== undefined ? { label } : {}),
  };
}

export function credentialApiKey(credential: unknown): string | undefined {
  const record = asRecord(credential);
  const value =
    record?.type === "api_key" ? record.key : record?.type === "oauth" ? record.access : undefined;
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function providerConfig(
  provider: ProviderDefinition,
  models: DiscoveredModel[],
  refreshModels?: ProviderConfig["refreshModels"],
): ProviderConfig {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(provider.headers)) {
    headers[key] = toProviderValue(value);
  }
  return {
    name: provider.name,
    baseUrl: provider.requestBaseURL,
    // Always register the key: pi's availability check only counts apiKey/oauth,
    // so a key hidden inside headers leaves the provider "unconfigured" and its
    // models are filtered out of the model list entirely. authHeader tells pi
    // to also send Authorization: Bearer <apiKey> at request time (it would
    // clobber a user-configured Authorization header, so skip it there).
    apiKey: provider.apiKey === undefined ? undefined : toProviderValue(provider.apiKey),
    api: provider.api,
    ...(provider.useAuthorizationHeader && !hasHeader(headers, "authorization")
      ? { authHeader: true }
      : {}),
    headers,
    models: models.map((model) => modelConfigForProvider(provider, model)),
    ...(provider.api === "ollama-chat" ? { streamSimple: streamOllamaChatSimple } : {}),
    ...(refreshModels ? { refreshModels } : {}),
  };
}

/**
 * The provider's matching cache entry, if any, and whether it is past its TTL.
 * An entry for another API, base URL, or models URL, or a provider with the
 * cache disabled, has no usable entry.
 */
export function cachedProviderModels(
  provider: ProviderDefinition,
  cache: CacheDocument,
): { models: DiscoveredModel[]; expired: boolean } | undefined {
  const cached = cache.providers[provider.name];
  if (
    !provider.cache.enabled ||
    cached?.cacheKey !== provider.cacheKey ||
    !Array.isArray(cached.models) ||
    !Number.isFinite(cached.fetchedAt)
  ) {
    return undefined;
  }
  return {
    models: cached.models,
    expired: Date.now() - cached.fetchedAt > provider.cache.ttlSeconds * 1000,
  };
}

export async function discoverProvider(
  provider: ProviderDefinition,
  cache: CacheDocument,
  persist: () => Promise<void>,
  signal: AbortSignal,
  forceRefresh: boolean,
): Promise<DiscoveredModel[]> {
  const cached = cachedProviderModels(provider, cache);
  if (!forceRefresh && cached && !cached.expired) return cached.models;

  try {
    const models = await fetchModels(provider, signal);
    if (models.length === 0 && provider.fallbackModels.length > 0) {
      console.warn(
        `[custom-provider:${provider.name}] upstream returned no usable models; using fallbackModels`,
      );
      return provider.fallbackModels;
    }
    if (provider.cache.enabled) {
      cache.providers[provider.name] = {
        cacheKey: provider.cacheKey,
        fetchedAt: Date.now(),
        models,
      };
      await persist();
    }
    return models;
  } catch (error) {
    if (cached || provider.fallbackModels.length > 0) {
      console.warn(
        `[custom-provider:${provider.name}] model discovery failed; using ${cached ? "cached models" : "fallbackModels"}`,
      );
      return cached ? cached.models : provider.fallbackModels;
    }
    console.error(`[custom-provider:${provider.name}] failed to fetch models:`, error);
    return [];
  }
}
