import type { ProviderModelConfig } from "@earendil-works/pi-coding-agent";

export const SUPPORTED_APIS = [
  "openai-completions",
  "anthropic-messages",
  "openai-responses",
  "ollama-chat",
] as const;
export type SupportedApi = (typeof SUPPORTED_APIS)[number];

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export type ThinkingLevelMap = Partial<Record<ThinkingLevel, string | null>>;

export type JsonRecord = Record<string, unknown>;
export interface CostFields {
  input: boolean;
  output: boolean;
  cacheRead: boolean;
  cacheWrite: boolean;
}

export interface CacheOptions {
  enabled: boolean;
  ttlSeconds: number;
  file?: string;
}

export interface ModelsDevOptions {
  enabled: boolean;
  ttlSeconds: number;
  file?: string;
  apiURL: string;
  modelsURL: string;
}

export interface ModelsDevCatalog {
  providers: JsonRecord;
  models: JsonRecord;
}

interface ModelsDevCache extends ModelsDevCatalog {
  fetchedAt: number;
  cacheKey?: string;
  /** Set once the catalog holds only the fields enrichment reads; older caches lack it. */
  trimmed?: true;
}

export interface PromptReplacement {
  models: string[];
  from: string;
  to: string;
}

export interface ProviderDefinition {
  name: string;
  baseURL: string;
  requestBaseURL: string;
  cacheKey: string;
  api: SupportedApi;
  apiKey?: string;
  headers: Record<string, string>;
  modelsURL: string;
  authHeader: "authorization" | "x-api-key";
  useAuthorizationHeader: boolean;
  modelsDevProvider?: string;
  useModelsDev: boolean;
  compat?: JsonRecord;
  modelOverrides: Record<string, JsonRecord>;
  modelDefaults?: JsonRecord;
  fallbackModels: DiscoveredModel[];
  reasoningPattern?: RegExp;
  sessionAffinityHeader?: string;
  promptReplacements: PromptReplacement[];
  cache: CacheOptions;
}

export interface DiscoveredModel {
  id: string;
  name: string;
  nameProvided: boolean;
  reasoning: boolean;
  thinkingLevelMap?: ThinkingLevelMap;
  input: ("text" | "image")[];
  contextWindow?: number;
  maxTokens?: number;
  cost: ProviderModelConfig["cost"];
  costProvided: boolean;
  costFields?: CostFields;
  reasoningProvided: boolean;
  inputProvided: boolean;
  thinkingLevelMapProvided: boolean;
  compat?: JsonRecord;
  rank?: number;
  label?: string;
}

export interface CachedProviderModels {
  cacheKey: string;
  fetchedAt: number;
  models: DiscoveredModel[];
}

export interface CacheDocument {
  version: 1;
  providers: Record<string, CachedProviderModels>;
  modelsDev?: ModelsDevCache;
}

export interface RootConfig {
  providers: Record<string, unknown>;
  cache: Partial<CacheOptions>;
  modelsDev: ModelsDevOptions;
}
