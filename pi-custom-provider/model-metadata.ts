import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";

import {
  extractThinkingValues,
  mapThinkingLevels,
  normalizeThinkingName,
  OFF_THINKING_SET,
  parseThinkingLevelMap,
} from "./thinking.ts";
import type { CostFields, DiscoveredModel, JsonRecord, SupportedApi } from "./types.ts";
import {
  asRecord,
  hasKeys,
  isSafeModelId,
  pickField,
  readBoolean,
  sanitizeDisplayString,
  toNonNegativeNumber,
  toPositiveInteger,
} from "./util.ts";

const REASONING_PARAM_RE = /reasoning|thinking/i;
const IMAGE_MODALITY_RE = /image|vision|multimodal/i;

const CAPABILITY_THINKING_KEYS = [
  "supported_reasoning_levels",
  "supportedReasoningLevels",
  "reasoning_levels",
  "reasoningLevels",
  "reasoning_effort",
  "reasoningEffort",
] as const;
const MODEL_THINKING_KEYS = [
  ...CAPABILITY_THINKING_KEYS.slice(0, 4),
  "thinking_levels",
  "thinkingLevels",
  ...CAPABILITY_THINKING_KEYS.slice(4),
] as const;
const NESTED_THINKING_KEYS = ["levels", "efforts", "supported", "supported_levels", "effort"];
const REASONING_KEYS = [
  "reasoning",
  "supports_reasoning",
  "supportsReasoning",
  "thinking",
  "supports_thinking",
  "supportsThinking",
];
const MODEL_CONTEXT_KEYS = [
  "context_window",
  "contextWindow",
  "context_length",
  "max_input_tokens",
  "maxInputTokens",
  "max_context_tokens",
  "maxContextTokens",
];
const LIMIT_CONTEXT_KEYS = ["context", "input"];
const CONTEXT_OBJ_KEYS = ["window", "length"];
const MODEL_MAX_TOKEN_KEYS = [
  "max_tokens",
  "maxTokens",
  "max_output_tokens",
  "maxOutputTokens",
  "max_completion_tokens",
  "maxCompletionTokens",
];
const COST_KEYS = {
  input: ["input", "input_cost", "inputCost", "input_per_million_tokens", "inputPerMillionTokens"],
  output: [
    "output",
    "output_cost",
    "outputCost",
    "output_per_million_tokens",
    "outputPerMillionTokens",
    "reasoning",
  ],
  prompt: ["prompt", "prompt_cost", "promptCost"],
  completion: ["completion", "completion_cost", "completionCost"],
  cacheRead: [
    "cacheRead",
    "cache_read",
    "cache_read_cost",
    "cacheReadCost",
    "cache_read_per_million_tokens",
  ],
  cacheWrite: [
    "cacheWrite",
    "cache_write",
    "cache_write_cost",
    "cacheWriteCost",
    "cache_write_per_million_tokens",
  ],
} as const;
const MODEL_INPUT_KEYS = ["input_modalities", "inputModalities", "modalities", "input"];
const SUB_INPUT_KEYS = ["input_modalities", "inputModalities"];

// First element of each tuple is the canonical compat key name.
const ANTHROPIC_COMPAT_BOOLEANS: readonly (readonly string[])[] = [
  ["forceAdaptiveThinking", "adaptive_thinking", "adaptiveThinking"],
  ["supportsStrictTools", "supports_strict_tools"],
];
const OTHER_COMPAT_BOOLEANS: readonly (readonly string[])[] = [
  ["supportsReasoningEffort", "supports_reasoning_effort"],
  ["supportsDeveloperRole", "supports_developer_role"],
  ["supportsUsageInStreaming", "supports_usage_in_streaming"],
  ["supportsStrictMode", "supports_strict_mode"],
];

const nonEmptyThinking = (value: unknown) => {
  const values = extractThinkingValues(value);
  return values.length > 0 ? values : undefined;
};

function hasReasoningParameter(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.some((parameter) => typeof parameter === "string" && REASONING_PARAM_RE.test(parameter))
  );
}

function pickReasoning(
  model: JsonRecord,
  capabilities: JsonRecord | undefined,
  thinkingValues: string[] | undefined,
): { reasoning: boolean; provided: boolean } {
  let hasField = false;
  for (const source of [model, capabilities]) {
    if (!source) continue;
    for (const key of REASONING_KEYS) {
      const value = source[key];
      if (value === undefined) continue;
      hasField = true;
      const parsed = readBoolean(value);
      if (parsed !== undefined) return { reasoning: parsed, provided: true };
    }
  }
  if (
    hasReasoningParameter(model.supported_parameters) ||
    hasReasoningParameter(capabilities?.supported_parameters)
  ) {
    return { reasoning: true, provided: true };
  }
  return {
    reasoning:
      thinkingValues?.some((value) => !OFF_THINKING_SET.has(normalizeThinkingName(value))) ?? false,
    provided: hasField || thinkingValues !== undefined,
  };
}

export function inputTypesFromModalities(values: readonly unknown[]): ("text" | "image")[] {
  return values.some((value) => typeof value === "string" && IMAGE_MODALITY_RE.test(value))
    ? ["text", "image"]
    : ["text"];
}

const asArray = (value: unknown) => (Array.isArray(value) ? value : undefined);

function pickInput(
  model: JsonRecord,
  capabilities: JsonRecord | undefined,
): { input: ("text" | "image")[]; provided: boolean } {
  const raw =
    pickField(model, MODEL_INPUT_KEYS, asArray) ??
    asArray(asRecord(model.modalities)?.input) ??
    pickField(asRecord(model.architecture), SUB_INPUT_KEYS, asArray) ??
    pickField(capabilities, SUB_INPUT_KEYS, asArray);
  return raw
    ? { input: inputTypesFromModalities(raw), provided: true }
    : { input: ["text"], provided: false };
}

export function pickCostRecord(source: JsonRecord | undefined): {
  cost: ProviderModelConfig["cost"];
  provided: boolean;
  fields: CostFields;
} {
  if (!source) {
    return {
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      provided: false,
      fields: { input: false, output: false, cacheRead: false, cacheWrite: false },
    };
  }
  const directInput = pickField(source, COST_KEYS.input, toNonNegativeNumber);
  const directOutput = pickField(source, COST_KEYS.output, toNonNegativeNumber);
  const prompt = pickField(source, COST_KEYS.prompt, toNonNegativeNumber);
  const completion = pickField(source, COST_KEYS.completion, toNonNegativeNumber);
  // OpenRouter and several gateways publish prompt/completion rates per token.
  const usesPerTokenRates = prompt !== undefined || completion !== undefined;
  const rawCacheRead = pickField(source, COST_KEYS.cacheRead, toNonNegativeNumber);
  const rawCacheWrite = pickField(source, COST_KEYS.cacheWrite, toNonNegativeNumber);
  const fields: CostFields = {
    input: directInput !== undefined || prompt !== undefined,
    output: directOutput !== undefined || completion !== undefined,
    cacheRead: rawCacheRead !== undefined,
    cacheWrite: rawCacheWrite !== undefined,
  };
  return {
    cost: {
      input: directInput ?? (usesPerTokenRates ? (prompt ?? 0) * 1_000_000 : 0),
      output: directOutput ?? (usesPerTokenRates ? (completion ?? 0) * 1_000_000 : 0),
      cacheRead: rawCacheRead ?? 0,
      cacheWrite: rawCacheWrite ?? 0,
    },
    provided: fields.input || fields.output || fields.cacheRead || fields.cacheWrite,
    fields,
  };
}

export function pickCost(model: JsonRecord) {
  return pickCostRecord(asRecord(model.cost) ?? asRecord(model.pricing));
}

function pickCompat(
  model: JsonRecord,
  capabilities: JsonRecord | undefined,
  api: SupportedApi,
): JsonRecord | undefined {
  const configured = asRecord(model.compat);
  const result: JsonRecord = configured ? structuredClone(configured) : {};
  const rules = api === "anthropic-messages" ? ANTHROPIC_COMPAT_BOOLEANS : OTHER_COMPAT_BOOLEANS;
  for (const keys of rules) {
    const target = keys[0]!;
    if (result[target] !== undefined) continue;
    for (const key of keys) {
      const candidate =
        typeof model[key] === "boolean"
          ? model[key]
          : typeof capabilities?.[key] === "boolean"
            ? capabilities[key]
            : undefined;
      if (candidate !== undefined) {
        result[target] = candidate;
        break;
      }
    }
  }
  if (api === "anthropic-messages") {
    if (
      result.forceAdaptiveThinking === undefined &&
      (asRecord(model.thinking)?.type === "adaptive" ||
        asRecord(model.reasoning)?.type === "adaptive")
    ) {
      result.forceAdaptiveThinking = true;
    }
  } else {
    if (typeof model.thinkingFormat === "string") result.thinkingFormat = model.thinkingFormat;
    if (typeof model.thinking_format === "string") result.thinkingFormat = model.thinking_format;
  }
  return hasKeys(result) ? result : undefined;
}

export function parseDiscoveredModel(
  model: JsonRecord,
  api: SupportedApi,
): DiscoveredModel | undefined {
  const id = model.id ?? model.slug ?? model.model_id ?? model.modelId ?? model.model;
  if (!isSafeModelId(id)) return undefined;
  const capabilities = asRecord(model.capabilities);
  const limit = asRecord(model.limit);
  const limits = asRecord(model.limits);
  const nameValue = model.display_name ?? model.displayName ?? model.name;
  const sanitizedName = typeof nameValue === "string" ? sanitizeDisplayString(nameValue) : "";
  const thinkingValues =
    pickField(model, MODEL_THINKING_KEYS, nonEmptyThinking) ??
    pickField(capabilities, CAPABILITY_THINKING_KEYS, nonEmptyThinking) ??
    pickField(asRecord(model.reasoning), NESTED_THINKING_KEYS, nonEmptyThinking) ??
    pickField(asRecord(model.thinking), NESTED_THINKING_KEYS, nonEmptyThinking);
  const { reasoning, provided: reasoningProvided } = pickReasoning(
    model,
    capabilities,
    thinkingValues,
  );
  const explicitThinkingMap = parseThinkingLevelMap(
    model.thinkingLevelMap ?? model.thinking_level_map ?? model.reasoning_effort_map,
  );
  const { input, provided: inputProvided } = pickInput(model, capabilities);
  const pickedCost = pickCost(model);
  return {
    id,
    name: sanitizedName || id,
    nameProvided: sanitizedName.length > 0,
    reasoning,
    reasoningProvided,
    thinkingLevelMap: mapThinkingLevels(reasoning, thinkingValues, explicitThinkingMap),
    thinkingLevelMapProvided: thinkingValues !== undefined || explicitThinkingMap !== undefined,
    input,
    inputProvided,
    contextWindow:
      pickField(model, MODEL_CONTEXT_KEYS, toPositiveInteger) ??
      pickField(limit, LIMIT_CONTEXT_KEYS, toPositiveInteger) ??
      pickField(limits, LIMIT_CONTEXT_KEYS, toPositiveInteger) ??
      pickField(asRecord(model.context), CONTEXT_OBJ_KEYS, toPositiveInteger),
    maxTokens:
      pickField(model, MODEL_MAX_TOKEN_KEYS, toPositiveInteger) ??
      toPositiveInteger(limit?.output) ??
      toPositiveInteger(limits?.output),
    cost: pickedCost.cost,
    costProvided: pickedCost.provided,
    costFields: pickedCost.fields,
    compat: pickCompat(model, capabilities, api),
  };
}

export function parseModelList(
  values: readonly unknown[],
  api: SupportedApi,
  limit = values.length,
): DiscoveredModel[] {
  const seen = new Set<string>();
  const models: DiscoveredModel[] = [];
  const count = Math.min(values.length, limit);
  for (let i = 0; i < count; i++) {
    const record = asRecord(values[i]);
    if (!record) continue;
    const model = parseDiscoveredModel(record, api);
    if (!model || seen.has(model.id)) continue;
    seen.add(model.id);
    models.push(model);
  }
  return models;
}
