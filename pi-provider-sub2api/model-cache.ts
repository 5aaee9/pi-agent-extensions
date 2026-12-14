import { readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

import {
  MAX_RESPONSE_BYTES,
  SUPPORTED_API_SET,
  THINKING_LEVELS,
  THINKING_LEVEL_SET,
  XAI_EFFORTS,
  XAI_EFFORT_SET,
} from "./types.ts";
import type {
  DiscoveredModel,
  RelayConfig,
  SupportedApi,
  XaiEffort,
  XaiRemoteReasoning,
} from "./types.ts";
import {
  asRecord,
  atomicWriteJson,
  createSerialQueue,
  firstStrictNonNegativeNumber,
  hasControlCharacters,
  isSafeModelId,
  sanitizeDisplayString,
  toPositiveInteger,
} from "./util.ts";

// Relay discovery results, separate from Pi's models-store.json catalog cache.
// Pi's catalog has no Sub2API inventory and no Codex supported_reasoning_levels.
const DISCOVERY_CACHE_FILENAME = "sub2api-models.json";
const DISCOVERY_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const CACHE_VERSION = 1;
// Accept pre-Persistent inventories offline. parseUniqueSubset returns only current levels.
const CACHED_LEVELS = new Set([...THINKING_LEVEL_SET, "ultra"]);

interface StoredEntry {
  baseUrl: string;
  api?: SupportedApi;
  xai: boolean;
  // Absent on entries written before timestamps existed; those count as expired.
  fetchedAt?: number;
  // Shares fetchedAt with the model list; scales registered model prices.
  priceMultiplier?: number;
  models: DiscoveredModel[];
}

function parseUniqueSubset<T extends string>(
  value: unknown,
  allowed: ReadonlySet<string>,
  order: readonly T[],
): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const selected = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || !allowed.has(entry) || selected.has(entry)) return undefined;
    selected.add(entry);
  }
  return order.filter((item) => selected.has(item));
}

function parseStrictInput(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 2) return undefined;
  const input: ("text" | "image")[] = [];
  for (const entry of value) {
    if ((entry !== "text" && entry !== "image") || input.includes(entry)) return undefined;
    input.push(entry);
  }
  return input;
}

function parseXaiReasoning(value: unknown): XaiRemoteReasoning | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const flag = record.supportsReasoningEffort;
  if (flag !== undefined && typeof flag !== "boolean") return undefined;
  let efforts: XaiEffort[] | undefined;
  if ("efforts" in record) {
    efforts = parseUniqueSubset(record.efforts, XAI_EFFORT_SET, XAI_EFFORTS);
    if (!efforts) return undefined;
  }
  return {
    ...(typeof flag === "boolean" ? { supportsReasoningEffort: flag } : {}),
    ...(efforts !== undefined ? { efforts } : {}),
  };
}

function parseModel(value: unknown): DiscoveredModel | undefined {
  const model = asRecord(value);
  if (!model || !isSafeModelId(model.id) || typeof model.name !== "string") return undefined;
  const name = sanitizeDisplayString(model.name);
  if (!name) return undefined;
  const parsed: DiscoveredModel = { id: model.id, name };
  if (model.supportsPersistent === true) parsed.supportsPersistent = true;
  if (Array.isArray(model.serviceTiers)) {
    parsed.serviceTiers = model.serviceTiers.filter(
      (id) => id === "priority" || id === "ultrafast",
    );
  }
  const optionalField = <K extends keyof DiscoveredModel>(
    key: K,
    parse: (raw: unknown) => DiscoveredModel[K] | undefined,
  ) => {
    if (!(key in model)) return true;
    const resolved = parse(model[key]);
    if (resolved === undefined) return false;
    parsed[key] = resolved;
    return true;
  };
  const valid =
    optionalField("contextWindow", toPositiveInteger) &&
    optionalField("maxTokens", toPositiveInteger) &&
    optionalField("supportedThinkingLevels", (v) =>
      parseUniqueSubset(v, CACHED_LEVELS, THINKING_LEVELS),
    ) &&
    optionalField("reasoning", (v) => (typeof v === "boolean" ? v : undefined)) &&
    optionalField("input", parseStrictInput) &&
    optionalField("remoteMaxTokens", (v) => {
      if (!Array.isArray(v)) return undefined;
      const tokens: number[] = [];
      for (const entry of v) {
        const n = toPositiveInteger(entry);
        if (n === undefined) return undefined;
        tokens.push(n);
      }
      return tokens;
    }) &&
    optionalField("xaiReasoning", parseXaiReasoning);
  return valid ? parsed : undefined;
}

function parseEntry(provider: string, value: unknown): StoredEntry | undefined {
  if (!isSafeModelId(provider, 128)) return undefined;
  const entry = asRecord(value);
  if (
    !entry ||
    typeof entry.baseUrl !== "string" ||
    entry.baseUrl.length === 0 ||
    entry.baseUrl.length > 2048 ||
    hasControlCharacters(entry.baseUrl) ||
    typeof entry.xai !== "boolean" ||
    !Array.isArray(entry.models)
  ) {
    return undefined;
  }
  if (
    entry.api !== undefined &&
    (typeof entry.api !== "string" || !SUPPORTED_API_SET.has(entry.api))
  ) {
    return undefined;
  }
  const models: DiscoveredModel[] = [];
  const seen = new Set<string>();
  for (const raw of entry.models) {
    const model = parseModel(raw);
    if (!model || seen.has(model.id)) return undefined;
    seen.add(model.id);
    models.push(model);
  }
  const fetchedAt =
    typeof entry.fetchedAt === "number" &&
    Number.isSafeInteger(entry.fetchedAt) &&
    entry.fetchedAt >= 0
      ? entry.fetchedAt
      : undefined;
  const priceMultiplier =
    typeof entry.priceMultiplier === "number"
      ? firstStrictNonNegativeNumber(entry.priceMultiplier)
      : undefined;
  return {
    baseUrl: entry.baseUrl,
    api: entry.api as SupportedApi | undefined,
    xai: entry.xai,
    fetchedAt,
    priceMultiplier,
    models,
  };
}

function sameIdentity(entry: StoredEntry, relay: RelayConfig) {
  return entry.baseUrl === relay.baseUrl && entry.xai === relay.xai && entry.api === relay.api;
}

async function readEntries(path: string) {
  const entries = new Map<string, StoredEntry>();
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_RESPONSE_BYTES) return entries;
    const root = asRecord(JSON.parse(await readFile(path, "utf8")) as unknown);
    const providers = root?.version === CACHE_VERSION ? asRecord(root.providers) : undefined;
    if (!providers) return entries;
    for (const [provider, raw] of Object.entries(providers)) {
      const entry = parseEntry(provider, raw);
      if (entry) entries.set(provider, entry);
    }
  } catch {
    // Unreadable or malformed caches fall back to fresh discovery.
  }
  return entries;
}

async function writeCache(path: string, entries: Map<string, StoredEntry>) {
  let permissions = 0o600;
  try {
    permissions = (await stat(path)).mode & 0o777;
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
  }
  await atomicWriteJson(
    path,
    { version: CACHE_VERSION, providers: Object.fromEntries(entries) },
    permissions,
  );
}

export async function loadDiscoveryCache(agentDir: string) {
  let directory = agentDir;
  try {
    directory = await realpath(agentDir);
  } catch {
    // Discovery still works when the agent directory cannot be canonicalized.
  }
  const path = join(directory, DISCOVERY_CACHE_FILENAME);
  let entries = await readEntries(path);
  const enqueue = createSerialQueue();
  const commit = async (next: Map<string, StoredEntry>) => {
    await writeCache(path, next);
    entries = next;
  };
  return {
    get(relay: RelayConfig, now = Date.now()) {
      const entry = entries.get(relay.provider);
      if (!entry || !sameIdentity(entry, relay)) return undefined;
      return {
        models: entry.models as readonly DiscoveredModel[],
        fresh: entry.fetchedAt !== undefined && now - entry.fetchedAt < DISCOVERY_CACHE_TTL_MS,
        priceMultiplier: entry.priceMultiplier,
      };
    },
    store(relay: RelayConfig, models: readonly DiscoveredModel[], priceMultiplier?: number) {
      return enqueue(async () => {
        const current = entries.get(relay.provider);
        const keptMultiplier =
          priceMultiplier ??
          (current && sameIdentity(current, relay) ? current.priceMultiplier : undefined);
        const next = new Map(entries);
        next.set(relay.provider, {
          baseUrl: relay.baseUrl,
          api: relay.api,
          xai: relay.xai,
          fetchedAt: Date.now(),
          priceMultiplier: keptMultiplier,
          models: structuredClone(models) as DiscoveredModel[],
        });
        await commit(next);
      });
    },
    setPriceMultiplier(relay: RelayConfig, priceMultiplier: number) {
      return enqueue(async () => {
        const current = entries.get(relay.provider);
        if (!current || !sameIdentity(current, relay)) return;
        const next = new Map(entries);
        next.set(relay.provider, { ...current, priceMultiplier });
        await commit(next);
      });
    },
  };
}
