import { exec } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";

import { parseModelList } from "./model-metadata.ts";
import { parsePromptReplacements } from "./prompt-replacements.ts";
import { SUPPORTED_APIS } from "./types.ts";
import type {
  CacheOptions,
  JsonRecord,
  ModelsDevOptions,
  ProviderDefinition,
  RootConfig,
  SupportedApi,
} from "./types.ts";
import {
  asRecord,
  firstNonBlankString,
  firstNonNegativeNumber,
  firstString,
  hasControlCharacters,
  isSafeModelId,
} from "./util.ts";

const CONFIG_FILENAME = "custom-provider.json";
const DEFAULT_CACHE_TTL_SECONDS = 60 * 60;
const MODELS_DEV_DEFAULTS: ModelsDevOptions = {
  enabled: true,
  ttlSeconds: 24 * 60 * 60,
  apiURL: "https://models.dev/api.json",
  modelsURL: "https://models.dev/models.json",
};

const API_ALIASES: ReadonlyMap<string, SupportedApi> = new Map(
  (
    [
      [
        "openai-completions",
        ["openai-chat-compatible", "openai-chat", "chat-completions", "openai"],
      ],
      ["anthropic-messages", ["anthropic"]],
      ["openai-responses", ["responses"]],
      ["ollama-chat", ["ollama", "ollama-chat-api"]],
    ] as const
  ).flatMap(([api, aliases]) => [
    [api, api],
    ...aliases.map((alias): [string, SupportedApi] => [alias, api]),
  ]),
);

const ROOT_CONFIG_KEYS = new Set([
  "providers",
  "cache",
  "cacheFile",
  "cacheTTLSeconds",
  "cacheTtlSeconds",
  "modelsDev",
]);
const TRAILING_SLASHES_RE = /\/+$/;
const ENV_REF_RE = /\$(?:[A-Z_][A-Z0-9_]*|\{[A-Z_][A-Z0-9_]*\})/;
const DOLLAR_RE = /\$/g;
const CONFIG_TOKEN_RE = /\$\$|\$!|\$\{([A-Z_][A-Z0-9_]*)\}|\$([A-Z_][A-Z0-9_]*)/g;
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const execAsync = promisify(exec);

function parseApi(value: unknown): SupportedApi {
  if (value === undefined) return "openai-completions";
  if (typeof value !== "string") throw new Error("api must be a string");
  const api = API_ALIASES.get(value.trim().toLowerCase());
  if (!api) {
    throw new Error(
      `unsupported api ${JSON.stringify(value)}; expected ${SUPPORTED_APIS.join(", ")}`,
    );
  }
  return api;
}

function normalizeBaseUrls(value: string) {
  const configured = value.trim();
  if (!configured || hasControlCharacters(value)) throw new Error("baseURL must be a valid URL");
  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error(`invalid baseURL ${JSON.stringify(value)}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("baseURL must use http or https");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("baseURL must not include credentials, query, or fragment");
  }
  const pathname = parsed.pathname.replace(TRAILING_SLASHES_RE, "");
  const hasV1Suffix = pathname.endsWith("/v1");
  const rootPath = hasV1Suffix ? pathname.slice(0, -3).replace(TRAILING_SLASHES_RE, "") : pathname;
  return {
    v1BaseURL: `${parsed.origin}${hasV1Suffix ? pathname : `${pathname}/v1`}`,
    rootBaseURL: `${parsed.origin}${rootPath}`,
  };
}

// Do not attach the child-process error: it can contain the command and secrets.
export async function resolveCredentialCommand(
  value: string,
  signal?: AbortSignal,
): Promise<string> {
  let output: string;
  try {
    const result = await execAsync(value.slice(1), {
      encoding: "utf8",
      timeout: 10_000,
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024,
      signal,
    });
    output = result.stdout.trim();
  } catch {
    throw new Error(
      "Credential command failed (nonzero exit, timeout, cancellation, or output limit)",
    );
  }
  if (!output || hasControlCharacters(output)) {
    throw new Error(
      "Credential command must output a non-empty single-line value without control characters",
    );
  }
  return output;
}

export function expandPath(value: string, baseDir: string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/") || value.startsWith("~\\")) return join(homedir(), value.slice(2));
  return baseDir ? (isAbsolute(value) ? value : join(baseDir, value)) : resolve(value);
}

export function getAgentDir(): string {
  const configured = process.env.PI_CODING_AGENT_DIR?.trim();
  return configured ? expandPath(configured, "") : join(homedir(), ".pi", "agent");
}

export const getConfigPath = (): string => join(getAgentDir(), CONFIG_FILENAME);

export function toProviderValue(value: string): string {
  if (
    value.startsWith("!") ||
    value.startsWith("$!") ||
    value.includes("$$") ||
    ENV_REF_RE.test(value)
  ) {
    return value;
  }
  const escaped = value.replace(DOLLAR_RE, "$$$$");
  return escaped.startsWith("!") ? `$!${escaped.slice(1)}` : escaped;
}

export async function resolveConfigValue(
  value: string | undefined,
  signal?: AbortSignal,
): Promise<string | undefined> {
  if (!value) return value;
  if (value.startsWith("!")) return resolveCredentialCommand(value, signal);
  if (!value.includes("$")) return value;
  return value.replace(
    CONFIG_TOKEN_RE,
    (match, braced: string | undefined, bare: string | undefined) => {
      if (match === "$$") return "$";
      if (match === "$!") return "!";
      return process.env[braced ?? bare!] ?? "";
    },
  );
}

function parseCacheOptions(value: unknown, defaults: Partial<CacheOptions>): CacheOptions {
  if (value === false) return { enabled: false, ttlSeconds: 0 };
  const record = asRecord(value);
  return {
    enabled: record?.enabled !== false && defaults.enabled !== false,
    ttlSeconds:
      firstNonNegativeNumber(
        record?.ttlSeconds,
        record?.ttl_seconds,
        record?.ttl,
        defaults.ttlSeconds,
      ) ?? DEFAULT_CACHE_TTL_SECONDS,
    file: firstString(record?.file, defaults.file),
  };
}

function parseModelsDevOptions(
  value: unknown,
  cacheDefaults: Partial<CacheOptions>,
): ModelsDevOptions {
  if (value === false) return { ...MODELS_DEV_DEFAULTS, enabled: false };
  const record = asRecord(value);
  return {
    enabled: record?.enabled !== false,
    ttlSeconds:
      firstNonNegativeNumber(record?.ttlSeconds, record?.ttl_seconds, record?.ttl) ??
      MODELS_DEV_DEFAULTS.ttlSeconds,
    file: firstString(record?.file, record?.cacheFile, cacheDefaults.file),
    apiURL: firstNonBlankString(record?.apiURL, record?.apiUrl) ?? MODELS_DEV_DEFAULTS.apiURL,
    modelsURL:
      firstNonBlankString(record?.modelsURL, record?.modelsUrl) ?? MODELS_DEV_DEFAULTS.modelsURL,
  };
}

function parseModelOverrides(value: unknown): Record<string, JsonRecord> {
  const record = asRecord(value);
  if (!record) return {};
  const result: Record<string, JsonRecord> = {};
  for (const [id, override] of Object.entries(record)) {
    const parsed = asRecord(override);
    if (isSafeModelId(id) && parsed) result[id] = structuredClone(parsed);
  }
  return result;
}

function parseReasoningPattern(name: string, value: unknown): RegExp | undefined {
  if (value === undefined || value === null || value === false) return undefined;
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`provider ${name} reasoningPattern must be a non-empty string`);
  }
  try {
    return new RegExp(value, "i");
  } catch (error) {
    throw new Error(
      `provider ${name} reasoningPattern is not a valid regex: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function parseSessionAffinityHeader(name: string, value: unknown): string | undefined {
  if (value === undefined || value === null || value === false) return undefined;
  const header = value === true ? "x-session-id" : typeof value === "string" ? value.trim() : "";
  if (!header || !HEADER_NAME_RE.test(header)) {
    throw new Error(`provider ${name} sessionAffinityHeader must be a valid HTTP header name`);
  }
  return header;
}

export function parseProvider(
  name: string,
  value: unknown,
  defaults: Partial<CacheOptions>,
): ProviderDefinition {
  if (!name.trim() || name !== name.trim() || hasControlCharacters(name)) {
    throw new Error(`invalid provider name ${JSON.stringify(name)}`);
  }
  const record = asRecord(value);
  if (!record) throw new Error(`provider ${name} must be an object`);
  const baseURL = record.baseURL ?? record.baseUrl;
  if (typeof baseURL !== "string" || !baseURL.trim()) {
    throw new Error(`provider ${name} is missing baseURL`);
  }
  const { v1BaseURL, rootBaseURL } = normalizeBaseUrls(baseURL);
  const api = parseApi(record.api);
  // Anthropic and Ollama live at the root URL (no /v1); OpenAI-compatible APIs use /v1.
  const requestBaseURL =
    api === "anthropic-messages" || api === "ollama-chat" ? rootBaseURL : v1BaseURL;
  const apiKeyValue = record.apiKey ?? record.api_key ?? record.token;
  if (apiKeyValue !== undefined && typeof apiKeyValue !== "string") {
    throw new Error(`provider ${name} apiKey must be a string`);
  }
  const headers: Record<string, string> = {};
  for (const [key, headerValue] of Object.entries(asRecord(record.headers) ?? {})) {
    if (typeof headerValue === "string") headers[key] = headerValue;
  }
  const modelsValue = firstNonBlankString(
    record.modelsURL,
    record.modelsUrl,
    record.models_url,
    record.modelsPath,
  );
  const modelsURL = modelsValue
    ? new URL(modelsValue, `${requestBaseURL}/`).toString()
    : api === "ollama-chat"
      ? `${rootBaseURL}/api/tags`
      : `${v1BaseURL}/models`;
  const useAuthorizationHeader = record.authHeader === "authorization";
  const authHeader =
    useAuthorizationHeader || (record.authHeader !== "x-api-key" && api !== "anthropic-messages")
      ? "authorization"
      : "x-api-key";
  const providerCompat = asRecord(record.compat);
  const modelDefaults = asRecord(record.modelDefaults ?? record.model_defaults);
  const rawFallbacks = record.fallbackModels ?? record.fallback_models;
  if (rawFallbacks !== undefined && !Array.isArray(rawFallbacks)) {
    throw new Error(`provider ${name} fallbackModels must be an array`);
  }
  return {
    name,
    baseURL,
    requestBaseURL,
    cacheKey: JSON.stringify({ api, baseURL, modelsURL }),
    api,
    apiKey: apiKeyValue,
    headers,
    modelsURL,
    authHeader,
    useAuthorizationHeader,
    modelsDevProvider: firstNonBlankString(record.modelsDevProvider)?.trim(),
    useModelsDev: record.modelsDev !== false,
    compat: providerCompat ? structuredClone(providerCompat) : undefined,
    modelOverrides: parseModelOverrides(record.modelOverrides ?? record.model_overrides),
    modelDefaults: modelDefaults ? structuredClone(modelDefaults) : undefined,
    fallbackModels: rawFallbacks ? parseModelList(rawFallbacks, api, 1000) : [],
    reasoningPattern: parseReasoningPattern(
      name,
      record.reasoningPattern ?? record.reasoning_pattern,
    ),
    sessionAffinityHeader: parseSessionAffinityHeader(
      name,
      record.sessionAffinityHeader ?? record.session_affinity_header,
    ),
    promptReplacements: parsePromptReplacements(
      name,
      record.promptReplacements !== undefined
        ? record.promptReplacements
        : record.prompt_replacements,
    ),
    cache: parseCacheOptions(record.cache, {
      ...defaults,
      enabled: record.cache !== false && defaults.enabled !== false,
      ttlSeconds:
        firstNonNegativeNumber(
          record.cacheTTLSeconds,
          record.cacheTtlSeconds,
          record.cache_ttl_seconds,
          defaults.ttlSeconds,
        ) ?? DEFAULT_CACHE_TTL_SECONDS,
    }),
  };
}

export function parseRootConfig(value: unknown): RootConfig {
  const record = asRecord(value);
  if (!record) throw new Error("top-level value must be an object");
  const defaultsRecord = asRecord(record.cache);
  const defaults: Partial<CacheOptions> = {
    enabled: defaultsRecord?.enabled !== false,
    ttlSeconds: firstNonNegativeNumber(
      record.cacheTTLSeconds,
      record.cacheTtlSeconds,
      defaultsRecord?.ttlSeconds,
      defaultsRecord?.ttl_seconds,
    ),
    file: firstString(record.cacheFile, defaultsRecord?.file),
  };
  const filtered: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(asRecord(record.providers) ?? record)) {
    if (!ROOT_CONFIG_KEYS.has(key)) filtered[key] = entry;
  }
  return {
    providers: filtered,
    cache: defaults,
    modelsDev: parseModelsDevOptions(record.modelsDev, defaults),
  };
}

export async function loadProviders(configPath: string) {
  let root: RootConfig;
  try {
    root = parseRootConfig(JSON.parse(await readFile(configPath, "utf8")) as unknown);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    root = { providers: {}, cache: {}, modelsDev: { ...MODELS_DEV_DEFAULTS } };
  }
  const providers = Object.entries(root.providers).map(([name, value]) =>
    parseProvider(name, value, root.cache),
  );
  return { root, providers };
}
