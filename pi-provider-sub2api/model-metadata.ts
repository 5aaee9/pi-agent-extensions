import { join } from "node:path";

import type {
  AnthropicMessagesCompat,
  Api,
  Model,
  ModelCost,
  ProviderStreams,
} from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";

import { getAgentDir } from "./config.ts";
import { OPENAI, REQUEST_TIMEOUT_MS } from "./types.ts";
import type {
  BuiltinModelMetadata,
  ModelMetadataCatalogs,
  RelayConfig,
  SupportedApi,
} from "./types.ts";

type CompatModule = typeof import("@earendil-works/pi-ai/compat");

const CLAUDE = /^claude-/i;
// Claude 4.6+ uses adaptive thinking instead of token-budget thinking.
const ADAPTIVE_CLAUDE = /^claude-(?:fable-5|(?:haiku|opus|sonnet)-(?:4-[6-9]|[5-9]))(?:-|$)/i;
const CLAUDE_HAIKU_4_5 = /^claude-haiku-4-5(?:-|$)/i;

function safeCompatApi(loader: unknown): ProviderStreams | undefined {
  if (typeof loader !== "function") return undefined;
  try {
    return (loader as () => ProviderStreams)();
  } catch {
    return undefined;
  }
}

// OMP's pi-compat shim omits pi's Codex and Responses adapters; load both once
// dynamically so availability follows the host runtime.
async function loadCompatApis() {
  try {
    const compat = (await import("@earendil-works/pi-ai/compat")) as CompatModule;
    return {
      codex: safeCompatApi(compat.openAICodexResponsesApi),
      responses: safeCompatApi(compat.openAIResponsesApi),
    };
  } catch {
    return {};
  }
}

const compatApis = await loadCompatApis();
export const CODEX_API = compatApis.codex;
export const XAI_RESPONSES_API = compatApis.responses;

const METADATA_PROVIDERS = ["anthropic", "openai", "openai-codex", "xai"] as const;
export const BUILTIN_MODEL_METADATA: ModelMetadataCatalogs = new Map(
  METADATA_PROVIDERS.map((provider) => [
    provider,
    new Map<string, BuiltinModelMetadata>(
      getBuiltinModels(provider).map((model) => [model.id, model]),
    ),
  ]),
);
const METADATA_PROVIDERS_BY_API: Record<SupportedApi, (typeof METADATA_PROVIDERS)[number][]> = {
  "anthropic-messages": ["anthropic"],
  "openai-codex-responses": ["openai-codex", "openai"],
  "openai-responses": ["openai", "xai"],
  "openai-completions": ["openai", "xai"],
};

export function getModelApi(modelId: string, configuredApi?: SupportedApi): SupportedApi {
  if (!CODEX_API && configuredApi === "openai-codex-responses") return "openai-responses";
  if (configuredApi) return configuredApi;
  if (CLAUDE.test(modelId)) return "anthropic-messages";
  // OpenAI models use pi's Codex adapter for its Codex-shaped requests; the
  // relay fetch rewrites them to the standard /v1/responses endpoint.
  // Hosts without pi's adapter (OMP) take the plain Responses API instead.
  if (OPENAI.test(modelId)) return CODEX_API ? "openai-codex-responses" : "openai-responses";
  return "openai-responses";
}

export function getApiBaseUrl(relay: RelayConfig, api: SupportedApi) {
  return api === "anthropic-messages" ? relay.anthropicBaseUrl : relay.baseUrl;
}

export function getThinkingLevelMap(
  reasoning: boolean,
  api: SupportedApi,
  supportedThinkingLevels?: string[],
  ultraEnabled = false,
  builtinThinkingLevelMap?: Model<Api>["thinkingLevelMap"],
) {
  if (!reasoning) return undefined;
  if (api === "anthropic-messages") return { xhigh: "max", ...builtinThinkingLevelMap };
  // Codex sends "none" for off, which models such as Astra reject.
  // Keep off unavailable when Pi's catalog explicitly disables it.
  const off =
    api === "openai-codex-responses" && builtinThinkingLevelMap?.off !== null ? "none" : null;
  if (!supportedThinkingLevels) return { off, minimal: "low", xhigh: "xhigh" };

  const supported = new Set(supportedThinkingLevels);
  const pick = (level: string) => (supported.has(level) ? level : null);
  return {
    off,
    minimal: pick("low"),
    low: pick("low"),
    medium: pick("medium"),
    high: pick("high"),
    xhigh: pick("xhigh"),
    max: ultraEnabled && supported.has("ultra") ? "ultra" : (pick("max") ?? pick("ultra")),
  };
}

export function getModelCompat(
  modelId: string,
  api: SupportedApi,
  builtinCompat?: Model<Api>["compat"],
): Model<Api>["compat"] | undefined {
  if (api !== "anthropic-messages") return undefined;
  const compat: AnthropicMessagesCompat = {
    ...(builtinCompat as AnthropicMessagesCompat | undefined),
  };
  delete compat.allowedFallbackModels;
  if (ADAPTIVE_CLAUDE.test(modelId)) compat.forceAdaptiveThinking = true;
  return Object.keys(compat).length > 0 ? compat : undefined;
}

export function getDefaultMaxTokens(modelId: string) {
  return CLAUDE_HAIKU_4_5.test(modelId) ? 8192 : 16384;
}

export function getModelMetadataIds(modelId: string) {
  return modelId.toLowerCase() === "gpt-5.6" ? [modelId, "gpt-5.6-sol"] : [modelId];
}

export async function loadCachedModelMetadata(): Promise<ModelMetadataCatalogs | undefined> {
  try {
    const agentDir = getAgentDir();
    const [{ ModelRuntime }, { InMemoryCredentialStore }] = await Promise.all([
      import("@earendil-works/pi-coding-agent"),
      import("@earendil-works/pi-ai"),
    ]);
    if (
      typeof ModelRuntime?.create !== "function" ||
      typeof InMemoryCredentialStore !== "function"
    ) {
      return undefined;
    }
    // Use the host SDK to restore its cached catalog, rather than parsing a
    // private store format or resolving the user's provider credentials.
    const runtime = await ModelRuntime.create({
      credentials: new InMemoryCredentialStore(),
      modelsPath: join(agentDir, "models.json"),
      modelsStorePath: join(agentDir, "models-store.json"),
      allowModelNetwork: false,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return new Map(
      METADATA_PROVIDERS.map((provider) => [
        provider,
        new Map<string, BuiltinModelMetadata>(
          runtime.getModels(provider).map((model) => [model.id, model]),
        ),
      ]),
    );
  } catch {
    // Unreadable catalogs and hosts without ModelRuntime keep the static
    // catalog fallback. Metadata restoration failures must not prevent discovery.
    return undefined;
  }
}

export function getBuiltinModelMetadata(
  modelId: string,
  api: SupportedApi,
  cachedMetadata?: ModelMetadataCatalogs,
) {
  for (const candidate of getModelMetadataIds(modelId)) {
    for (const provider of METADATA_PROVIDERS_BY_API[api]) {
      const metadata =
        cachedMetadata?.get(provider)?.get(candidate) ??
        BUILTIN_MODEL_METADATA.get(provider)?.get(candidate);
      if (metadata) return metadata;
    }
  }
  return undefined;
}

export function scaleModelCost(cost: ModelCost | undefined, multiplier: number): ModelCost {
  if (!cost) return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const scale = <T extends ModelCost>(rates: T): T => ({
    ...rates,
    input: rates.input * multiplier,
    output: rates.output * multiplier,
    cacheRead: rates.cacheRead * multiplier,
    cacheWrite: rates.cacheWrite * multiplier,
  });
  return cost.tiers ? { ...scale(cost), tiers: cost.tiers.map(scale) } : scale(cost);
}
