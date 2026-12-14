import { getModelApi, getModelMetadataIds } from "./model-metadata.ts";
import { EXCLUDED, OPENAI, REASONING, THINKING_LEVELS, THINKING_LEVEL_SET } from "./types.ts";
import type { DiscoveredModel, RelayConfig } from "./types.ts";
import {
  asRecord,
  discardResponse,
  fetchText,
  firstMaxTokensWithinContext,
  firstPositiveInteger,
  isSafeModelId,
  sanitizeDisplayString,
  toInputModalities,
  toPositiveInteger,
} from "./util.ts";
import { isGrokMediaModel, pickXaiReasoning } from "./xai.ts";

function pickRemoteLimits(model: Record<string, unknown>, collectAllMax: boolean) {
  const limit = asRecord(model.limit);
  const limits = asRecord(model.limits);
  const contextWindow = firstPositiveInteger(
    model.context_window,
    model.contextWindow,
    model.context_length,
    model.max_context_tokens,
    model.max_input_tokens,
    limit?.context,
    limits?.context,
  );
  const rawMax = [
    model.max_tokens,
    model.maxTokens,
    model.max_output_tokens,
    model.max_completion_tokens,
    limit?.output,
    limits?.output,
  ];
  if (!collectAllMax) return { contextWindow, maxTokens: firstPositiveInteger(...rawMax) };
  const remoteMaxTokens: number[] = [];
  for (const value of rawMax) {
    const parsed = toPositiveInteger(value);
    if (parsed !== undefined) remoteMaxTokens.push(parsed);
  }
  return { contextWindow, maxTokens: remoteMaxTokens[0], remoteMaxTokens };
}

function pickRemoteThinkingLevels(model: Record<string, unknown>) {
  const raw = model.supported_reasoning_levels ?? model.supportedReasoningLevels;
  if (!Array.isArray(raw)) return {};
  const supported = new Set<string>();
  let recognized = raw.length === 0;
  let supportsPersistent = false;
  for (const value of raw) {
    const effort = typeof value === "string" ? value : asRecord(value)?.effort;
    if (typeof effort !== "string") continue;
    const normalized = effort.trim().toLowerCase();
    if (normalized === "persistent") supportsPersistent = true;
    else if (normalized === "none") recognized = true;
    else if (THINKING_LEVEL_SET.has(normalized)) {
      supported.add(normalized);
      recognized = true;
    }
  }
  return {
    supportedThinkingLevels: recognized
      ? THINKING_LEVELS.filter((level) => supported.has(level))
      : undefined,
    supportsPersistent: supportsPersistent || undefined,
  };
}

async function fetchJsonRecord(url: string, apiKey: string, missingBodyLabel: string) {
  const result = await fetchText(url, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
  });
  if (!result) throw new Error("request failed");
  if (!result.response.ok) {
    discardResponse(result.response);
    throw new Error(`HTTP ${result.response.status} ${result.response.statusText}`.trim());
  }
  if ("bodyError" in result) throw result.bodyError;
  if (!("text" in result)) throw new Error(`${missingBodyLabel} response body is unavailable`);
  return asRecord(JSON.parse(result.text) as unknown);
}

async function fetchModelInventory(relay: RelayConfig): Promise<DiscoveredModel[]> {
  const payload = await fetchJsonRecord(`${relay.baseUrl}/models`, relay.apiKey, "model");
  if (!Array.isArray(payload?.data)) {
    if (relay.xai) throw new Error("model inventory must contain a data array");
    return [];
  }

  const seen = new Set<string>();
  const models: DiscoveredModel[] = [];
  for (const raw of payload.data) {
    const model = asRecord(raw);
    if (!model || !isSafeModelId(model.id) || seen.has(model.id)) continue;
    seen.add(model.id);
    // Sub2API lists Grok image/video generators beside chat models. Excluding every
    // non-chat ID here lets an inventory without chat models fail visibly.
    if (relay.xai && (isGrokMediaModel(model.id) || EXCLUDED.test(model.id))) continue;

    const rawName =
      typeof model.display_name === "string"
        ? model.display_name
        : typeof model.name === "string"
          ? model.name
          : "";
    const { contextWindow, maxTokens, remoteMaxTokens } = pickRemoteLimits(model, relay.xai);
    models.push({
      id: model.id,
      name: (rawName ? sanitizeDisplayString(rawName) : "") || model.id,
      contextWindow,
      maxTokens,
      ...(relay.xai
        ? {
            // Every valid alias, so one that does not fit the context falls through.
            remoteMaxTokens,
            input: toInputModalities(model.input_modalities),
            xaiReasoning: pickXaiReasoning(model),
          }
        : { supportedThinkingLevels: pickRemoteThinkingLevels(model).supportedThinkingLevels }),
    });
  }
  if (relay.xai && models.length === 0) {
    throw new Error("model inventory contains no valid chat model IDs");
  }
  return models;
}

async function fetchCodexManifest(relay: RelayConfig) {
  const payload = await fetchJsonRecord(
    `${relay.anthropicBaseUrl}/backend-api/codex/models`,
    relay.apiKey,
    "Codex manifest",
  );
  if (!Array.isArray(payload?.models)) {
    throw new Error("Codex manifest must contain a models array");
  }

  const models = new Map<string, DiscoveredModel>();
  for (const value of payload.models) {
    const model = asRecord(value);
    if (!model || !isSafeModelId(model.slug) || models.has(model.slug)) continue;
    const { supportedThinkingLevels, supportsPersistent } = pickRemoteThinkingLevels(model);
    const displayName =
      typeof model.display_name === "string" ? sanitizeDisplayString(model.display_name) : "";
    const { contextWindow, maxTokens } = pickRemoteLimits(model, false);
    const serviceTiers = Array.isArray(model.service_tiers)
      ? model.service_tiers
          .map((tier) => asRecord(tier)?.id)
          .filter((id): id is "priority" | "ultrafast" => id === "priority" || id === "ultrafast")
      : undefined;
    models.set(model.slug, {
      id: model.slug,
      name: displayName || model.slug,
      contextWindow,
      maxTokens,
      supportedThinkingLevels,
      supportsPersistent,
      serviceTiers,
      reasoning: Boolean(supportedThinkingLevels?.length),
      input: toInputModalities(model.input_modalities) ?? ["text"],
    });
  }
  return models;
}

function enrichFromManifest(model: DiscoveredModel, manifest: Map<string, DiscoveredModel>) {
  if (!OPENAI.test(model.id)) return model;
  let contextWindow = model.contextWindow;
  let supported =
    model.supportedThinkingLevels !== undefined
      ? new Set(model.supportedThinkingLevels)
      : undefined;
  let matched = false;
  const maxCandidates: (number | undefined)[] = [model.maxTokens];
  for (const id of getModelMetadataIds(model.id)) {
    const entry = manifest.get(id);
    if (!entry) continue;
    matched = true;
    contextWindow ??= toPositiveInteger(entry.contextWindow);
    maxCandidates.push(entry.maxTokens);
    if (entry.supportedThinkingLevels !== undefined) {
      supported ??= new Set();
      for (const level of entry.supportedThinkingLevels) supported.add(level);
    }
  }
  if (!matched) return model;
  return {
    ...model,
    serviceTiers: manifest.get(model.id)?.serviceTiers,
    supportsPersistent: manifest.get(model.id)?.supportsPersistent,
    contextWindow,
    maxTokens: firstMaxTokensWithinContext(contextWindow, ...maxCandidates),
    supportedThinkingLevels: supported
      ? THINKING_LEVELS.filter((level) => supported.has(level))
      : undefined,
  };
}

async function discoverModels(relay: RelayConfig): Promise<DiscoveredModel[]> {
  if (relay.api === "openai-codex-responses") {
    return [...(await fetchCodexManifest(relay)).values()];
  }
  // xAI entries use /v1/models as their sole inventory and metadata source.
  if (relay.xai) return fetchModelInventory(relay);
  const models = await fetchModelInventory(relay);
  const needsCodexMetadata = models.some(
    (model) =>
      !EXCLUDED.test(model.id) &&
      OPENAI.test(model.id) &&
      (getModelApi(model.id, relay.api) === "openai-codex-responses" ||
        model.contextWindow === undefined ||
        model.maxTokens === undefined ||
        model.maxTokens > model.contextWindow ||
        (REASONING.test(model.id) && !model.supportedThinkingLevels?.includes("max"))),
  );
  if (!needsCodexMetadata) return models;

  // The manifest only enriches an inventory that already succeeded. A manifest
  // failure keeps that inventory instead of failing discovery.
  let manifest: Map<string, DiscoveredModel>;
  try {
    manifest = await fetchCodexManifest(relay);
  } catch {
    return models;
  }
  return manifest.size ? models.map((model) => enrichFromManifest(model, manifest)) : models;
}

export async function fetchModels(
  relay: RelayConfig,
): Promise<{ ok: true; models: DiscoveredModel[] } | { ok: false; error: Error }> {
  try {
    return { ok: true, models: await discoverModels(relay) };
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    const what = relay.api === "openai-codex-responses" ? "Codex model manifest" : "models";
    console.error(`[sub2api:${relay.provider}] failed to fetch ${what}:`, failure);
    return { ok: false, error: failure };
  }
}
