import { trimModelsDevCatalog } from "./cache.ts";
import { inputTypesFromModalities, pickCost } from "./model-metadata.ts";
import {
  extractThinkingValues,
  mapThinkingLevels,
  thinkingFromSuffix,
  variantKey,
} from "./thinking.ts";
import type {
  CacheDocument,
  CostFields,
  DiscoveredModel,
  JsonRecord,
  ModelsDevCatalog,
  ModelsDevOptions,
  ProviderDefinition,
} from "./types.ts";
import { asRecord, fetchJson, hasKeys, sanitizeDisplayString, toPositiveInteger } from "./util.ts";

const MAX_MODELS_DEV_RESPONSE_BYTES = 16 * 1024 * 1024;
const MERGE_RECORD_KEYS = ["cost", "limit", "modalities"] as const;
const COST_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

interface LookupCandidate {
  fullId: string;
  modelId: string;
  providerHint?: string;
}

interface CatalogEntry {
  record: JsonRecord;
  order: number;
}

/** Lowercased key -> value of the first key with that spelling, built once per record. */
const lowercaseIndexes = new WeakMap<JsonRecord, Map<string, unknown>>();
/** Flat lookup across every provider's `models` in catalog order, built lazily on first miss. */
const globalProviderIndexes = new WeakMap<
  JsonRecord,
  { exact: Map<string, CatalogEntry>; lower: Map<string, CatalogEntry> }
>();

function lookupRecord(record: JsonRecord | undefined, id: string): JsonRecord | undefined {
  if (!record) return undefined;
  const exact = asRecord(record[id]);
  if (exact) return exact;
  let index = lowercaseIndexes.get(record);
  if (!index) {
    index = new Map();
    for (const [key, value] of Object.entries(record)) {
      const lower = key.toLowerCase();
      if (!index.has(lower)) index.set(lower, value);
    }
    lowercaseIndexes.set(record, index);
  }
  return asRecord(index.get(id.toLowerCase()));
}

function lookupCandidate(record: JsonRecord, candidate: LookupCandidate): JsonRecord | undefined {
  return (
    lookupRecord(record, candidate.fullId) ??
    (candidate.modelId !== candidate.fullId ? lookupRecord(record, candidate.modelId) : undefined)
  );
}

const earlierEntry = (current: CatalogEntry | undefined, next: CatalogEntry | undefined) =>
  next && (!current || next.order < current.order) ? next : current;

function lookupGlobalProvider(
  providers: JsonRecord,
  fullId: string,
  modelId: string,
): JsonRecord | undefined {
  let index = globalProviderIndexes.get(providers);
  if (!index) {
    const exact = new Map<string, CatalogEntry>();
    const lower = new Map<string, CatalogEntry>();
    let order = 0;
    for (const value of Object.values(providers)) {
      const models = asRecord(asRecord(value)?.models);
      if (!models) continue;
      for (const [key, entry] of Object.entries(models)) {
        const record = asRecord(entry);
        if (!record) continue;
        if (!exact.has(key)) exact.set(key, { record, order });
        const lowerKey = key.toLowerCase();
        if (!lower.has(lowerKey)) lower.set(lowerKey, { record, order });
      }
      order++;
    }
    index = { exact, lower };
    globalProviderIndexes.set(providers, index);
  }
  // Tie-break precedence within the same provider matches `lookupCandidate`.
  let best = earlierEntry(index.exact.get(fullId), index.lower.get(fullId.toLowerCase()));
  if (modelId !== fullId) {
    best = earlierEntry(best, index.exact.get(modelId));
    best = earlierEntry(best, index.lower.get(modelId.toLowerCase()));
  }
  return best?.record;
}

function mergeModelsDevRecords(base: JsonRecord | undefined, override: JsonRecord): JsonRecord {
  if (!base) return override;
  const result = { ...base, ...override };
  for (const key of MERGE_RECORD_KEYS) {
    const baseValue = asRecord(base[key]);
    const overrideValue = asRecord(override[key]);
    if (baseValue || overrideValue) result[key] = { ...baseValue, ...overrideValue };
  }
  return result;
}

function findModelsDevModel(
  provider: ProviderDefinition,
  catalog: ModelsDevCatalog,
  id: string,
  suffix: string | null,
): JsonRecord | undefined {
  const candidates: LookupCandidate[] = (suffix ? [id.slice(0, -suffix.length - 1), id] : [id]).map(
    (value) => {
      const slash = value.indexOf("/");
      return slash >= 0
        ? { fullId: value, modelId: value.slice(slash + 1), providerHint: value.slice(0, slash) }
        : { fullId: value, modelId: value };
    },
  );
  const preferredRecords: JsonRecord[] = [];
  for (const providerId of [
    provider.modelsDevProvider,
    provider.name,
    ...candidates.map((candidate) => candidate.providerHint),
  ]) {
    if (!providerId) continue;
    const models = asRecord(lookupRecord(catalog.providers, providerId)?.models);
    if (models && !preferredRecords.includes(models)) preferredRecords.push(models);
  }

  for (const candidate of candidates) {
    const modelOnly = lookupCandidate(catalog.models, candidate);
    let found: JsonRecord | undefined;
    for (const models of preferredRecords) {
      found = lookupCandidate(models, candidate);
      if (found) break;
    }
    found ??= lookupGlobalProvider(catalog.providers, candidate.fullId, candidate.modelId);
    if (found) return mergeModelsDevRecords(modelOnly, found);
    if (modelOnly) return modelOnly;
  }
  return undefined;
}

export function enrichWithModelsDev(
  provider: ProviderDefinition,
  model: DiscoveredModel,
  catalog: ModelsDevCatalog,
): DiscoveredModel {
  if (!provider.useModelsDev) return model;
  const suffix = variantKey(model.id);
  const record = findModelsDevModel(provider, catalog, model.id, suffix);
  if (!record) return model;

  const limit = asRecord(record.limit);
  const nameProvided = model.nameProvided ?? model.name !== model.id;
  const externalName =
    !nameProvided && typeof record.name === "string" ? sanitizeDisplayString(record.name) : "";

  let { cost, costProvided } = model;
  let costFields: CostFields = model.costFields ?? {
    input: cost.input !== 0,
    output: cost.output !== 0,
    cacheRead: cost.cacheRead !== 0,
    cacheWrite: cost.cacheWrite !== 0,
  };
  if (COST_KEYS.some((key) => !costFields[key])) {
    const externalCost = pickCost(record);
    cost = { ...cost };
    costFields = { ...costFields };
    for (const key of COST_KEYS) {
      if (!costFields[key]) {
        cost[key] = externalCost.cost[key];
        costFields[key] = externalCost.fields[key];
      }
    }
    costProvided =
      costFields.input || costFields.output || costFields.cacheRead || costFields.cacheWrite;
  } else {
    costProvided = true;
  }

  let { reasoning, reasoningProvided, thinkingLevelMap, thinkingLevelMapProvided } = model;
  if (!reasoningProvided || !thinkingLevelMapProvided) {
    const reasoningOptions = Array.isArray(record.reasoning_options)
      ? record.reasoning_options
      : undefined;
    const suffixThinking = thinkingFromSuffix(suffix);
    const externalReasoning =
      typeof record.reasoning === "boolean"
        ? record.reasoning
        : reasoningOptions !== undefined || suffixThinking !== null;
    if (!reasoningProvided) {
      reasoning = externalReasoning;
      reasoningProvided =
        typeof record.reasoning === "boolean" || reasoningOptions !== undefined || suffix !== null;
    }
    if (!thinkingLevelMapProvided) {
      const effortValues =
        reasoningOptions?.flatMap((option) => {
          const entry = asRecord(option);
          return entry?.type === "effort" ? extractThinkingValues(entry.values) : [];
        }) ?? [];
      const effectiveEfforts =
        effortValues.length > 0
          ? effortValues
          : suffixThinking && suffixThinking !== "off"
            ? [suffixThinking]
            : undefined;
      thinkingLevelMap = mapThinkingLevels(externalReasoning, effectiveEfforts) ?? thinkingLevelMap;
      thinkingLevelMapProvided = reasoningOptions !== undefined || suffix !== null;
    }
  }

  let { input, inputProvided } = model;
  if (!inputProvided) {
    const modalities = asRecord(record.modalities)?.input;
    if (Array.isArray(modalities)) {
      input = inputTypesFromModalities(modalities);
      inputProvided = true;
    }
  }

  return {
    ...model,
    name: externalName || model.name,
    nameProvided: nameProvided || externalName.length > 0,
    contextWindow: model.contextWindow ?? toPositiveInteger(limit?.context),
    maxTokens: model.maxTokens ?? toPositiveInteger(limit?.output),
    cost,
    costProvided,
    costFields,
    reasoning,
    reasoningProvided,
    thinkingLevelMap,
    thinkingLevelMapProvided,
    input,
    inputProvided,
  };
}

export const emptyModelsDevCatalog = (): ModelsDevCatalog => ({ providers: {}, models: {} });

const modelsDevCacheKey = (options: ModelsDevOptions) =>
  JSON.stringify({ apiURL: options.apiURL, modelsURL: options.modelsURL });

/**
 * The cached catalog, if it is usable for these options, and whether it is past
 * its TTL. Disabled models.dev yields an empty catalog that never expires.
 */
export function cachedModelsDevCatalog(
  options: ModelsDevOptions,
  cache: CacheDocument,
): { catalog: ModelsDevCatalog; expired: boolean } | undefined {
  if (!options.enabled) return { catalog: emptyModelsDevCatalog(), expired: false };
  const cached = cache.modelsDev;
  if (
    cached === undefined ||
    (cached.cacheKey !== undefined && cached.cacheKey !== modelsDevCacheKey(options)) ||
    !Number.isFinite(cached.fetchedAt) ||
    (!hasKeys(cached.providers) && !hasKeys(cached.models))
  ) {
    return undefined;
  }
  return {
    catalog: { providers: cached.providers, models: cached.models },
    expired: Date.now() - cached.fetchedAt > options.ttlSeconds * 1000,
  };
}

export async function loadModelsDevCatalog(
  options: ModelsDevOptions,
  cache: CacheDocument,
  persist: () => Promise<void>,
  signal: AbortSignal,
  forceRefresh: boolean,
): Promise<ModelsDevCatalog> {
  if (!options.enabled) return emptyModelsDevCatalog();
  const usableCached = cachedModelsDevCatalog(options, cache);
  if (!forceRefresh && usableCached && !usableCached.expired) return usableCached.catalog;
  const headers = { Accept: "application/json" };
  const [apiResult, modelsResult] = await Promise.allSettled([
    fetchJson(options.apiURL, signal, headers, MAX_MODELS_DEV_RESPONSE_BYTES),
    fetchJson(options.modelsURL, signal, headers, MAX_MODELS_DEV_RESPONSE_BYTES),
  ]);
  const providers =
    apiResult.status === "fulfilled" ? asRecord(apiResult.value) : usableCached?.catalog.providers;
  const models =
    modelsResult.status === "fulfilled"
      ? asRecord(modelsResult.value)
      : usableCached?.catalog.models;
  if (!providers && !models) {
    console.warn(
      usableCached
        ? "[custom-provider] models.dev refresh failed; using cached metadata"
        : "[custom-provider] failed to fetch models.dev metadata",
    );
    return usableCached?.catalog ?? emptyModelsDevCatalog();
  }

  const catalog = trimModelsDevCatalog({ providers: providers ?? {}, models: models ?? {} });
  cache.modelsDev = {
    ...catalog,
    fetchedAt: Date.now(),
    cacheKey: modelsDevCacheKey(options),
    trimmed: true,
  };
  try {
    await persist();
  } catch (error) {
    console.warn("[custom-provider] failed to write models.dev cache:", error);
  }
  if (apiResult.status === "rejected" || modelsResult.status === "rejected") {
    console.warn("[custom-provider] models.dev refresh partially failed; using available metadata");
  }
  return catalog;
}
