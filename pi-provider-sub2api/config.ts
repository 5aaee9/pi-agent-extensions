import { exec } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { parsePromptReplacements } from "./prompt-replacements.ts";
import { parseServerTools, validateServerToolsForApi } from "./server-tools.ts";
import { DAYBREAK_MODES, SERVICE_TIER_MODES, SUPPORTED_APIS } from "./types.ts";
import type {
  DaybreakMode,
  RelayConfig,
  RequestModes,
  ServiceTierMode,
  SupportedApi,
} from "./types.ts";
import { asRecord, errorMessage, hasControlCharacters, isSafeModelId } from "./util.ts";

const CONFIG_FILENAME = "sub2api.json";
const XAI_API_SELECTOR = "xai";
const CONFIGURED_APIS = [...SUPPORTED_APIS, XAI_API_SELECTOR] as const;
const CONFIGURED_API_SET = new Set<string>(CONFIGURED_APIS);
const ENV_REFERENCE_PATTERN = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/;
const CODEX_JWT_HEADER = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" }), "utf8").toString(
  "base64",
);
const execAsync = promisify(exec);

// Do not attach the child-process error: it can contain the command and secrets.
export async function resolveCredentialCommand(value: string, signal?: AbortSignal) {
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

export function getAgentDir() {
  const configured = process.env.PI_CODING_AGENT_DIR?.trim();
  if (!configured) return join(homedir(), ".pi", "agent");
  if (configured === "~") return homedir();
  if (configured.startsWith("~/") || configured.startsWith("~\\")) {
    return join(homedir(), configured.slice(2));
  }
  return resolve(configured);
}

export const getConfigPath = () => join(getAgentDir(), CONFIG_FILENAME);

function normalizeBaseUrls(value: string) {
  const configured = value.trim();
  // Errors never echo the value: a malformed URL can still carry credentials or keys.
  if (hasControlCharacters(value)) throw new Error("baseURL must not include control characters");
  if (configured.includes("?") || configured.includes("#")) {
    throw new Error("baseURL must not include a query or fragment");
  }
  let parsed: URL;
  try {
    parsed = new URL(configured);
  } catch {
    throw new Error("baseURL is not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("baseURL must use http or https");
  }
  if (parsed.username || parsed.password) throw new Error("baseURL must not include credentials");

  const pathname = parsed.pathname.replace(/\/+$/, "");
  const hasV1 = pathname.endsWith("/v1");
  const format = (nextPath: string) => {
    parsed.pathname = nextPath || "/";
    return parsed.toString().replace(/\/$/, "");
  };
  return {
    baseUrl: format(hasV1 ? pathname : `${pathname}/v1`),
    // anthropicMessagesApi appends /v1/messages itself.
    anthropicBaseUrl: format(hasV1 ? pathname.slice(0, -3) : pathname),
  };
}

function parseRequestModes(provider: string, field: string, value: unknown): RequestModes {
  const entry = asRecord(value);
  if (!entry) throw new Error(`provider ${provider} ${field} must be an object`);
  const { serviceTier, daybreak } = entry;
  if (serviceTier !== undefined && !SERVICE_TIER_MODES.includes(serviceTier as ServiceTierMode)) {
    throw new Error(
      `provider ${provider} ${field}.serviceTier must be ${SERVICE_TIER_MODES.join(", ")}`,
    );
  }
  if (daybreak !== undefined && !DAYBREAK_MODES.includes(daybreak as DaybreakMode)) {
    throw new Error(`provider ${provider} ${field}.daybreak must be ${DAYBREAK_MODES.join(", ")}`);
  }
  return {
    ...(serviceTier === undefined ? {} : { serviceTier: serviceTier as ServiceTierMode }),
    ...(daybreak === undefined ? {} : { daybreak: daybreak as DaybreakMode }),
  };
}

function resolveToken(provider: string, configured: string): string {
  if (configured.startsWith("$!")) return configured.slice(1);
  const match = ENV_REFERENCE_PATTERN.exec(configured);
  if (!match) return configured;
  const name = match[1]!;
  const resolved = process.env[name];
  if (resolved === undefined || !resolved.trim()) {
    throw new Error(
      `provider ${provider} token references environment variable ${JSON.stringify(name)} which is not set`,
    );
  }
  if (hasControlCharacters(resolved)) {
    throw new Error(
      `provider ${provider} token from environment variable ${JSON.stringify(name)} must not include control characters`,
    );
  }
  return resolved;
}

export function parseRelayConfig(provider: string, value: unknown): RelayConfig {
  if (!isSafeModelId(provider, 128)) {
    throw new Error(`invalid provider name: ${JSON.stringify(provider)}`);
  }
  const fail: (message: string) => never = (message) => {
    throw new Error(`provider ${provider} ${message}`);
  };
  const entry = asRecord(value) ?? fail("must be an object");

  if (typeof entry.baseURL !== "string" || !entry.baseURL.trim()) fail("is missing baseURL");
  if (typeof entry.token !== "string" || !entry.token.trim()) fail("is missing token");
  if (hasControlCharacters(entry.token)) fail("token must not include control characters");
  if (
    entry.api !== undefined &&
    (typeof entry.api !== "string" || !CONFIGURED_API_SET.has(entry.api))
  ) {
    fail(
      `has unsupported api ${JSON.stringify(entry.api)}; expected one of ${CONFIGURED_APIS.join(", ")}`,
    );
  }

  const xai = entry.api === XAI_API_SELECTOR;
  if (xai) {
    // xAI entries support neither native Codex compaction settings nor hosted tools.
    for (const field of ["compress_service_tier", "compress_model", "native_compaction"] as const) {
      if (entry[field] !== undefined && entry[field] !== null) {
        fail(`${field} is not supported with api xai; omit it or set it to null`);
      }
    }
    const groups = asRecord(entry.serverTools);
    if (groups && Object.values(groups).some((tools) => Array.isArray(tools) && tools.length > 0)) {
      fail(
        "serverTools are not supported with api xai; hosted tools are outside this entry's contract",
      );
    }
  }

  const compressServiceTier = entry.compress_service_tier;
  if (
    compressServiceTier !== undefined &&
    compressServiceTier !== null &&
    compressServiceTier !== "fast" &&
    compressServiceTier !== "ultrafast"
  ) {
    fail("compress_service_tier must be fast, ultrafast, or null");
  }
  const compressModel = entry.compress_model;
  if (compressModel !== undefined && compressModel !== null && !isSafeModelId(compressModel)) {
    fail("compress_model must be a valid model ID or null");
  }
  const nativeCompaction = entry.native_compaction ?? true;
  if (typeof nativeCompaction !== "boolean") {
    fail("native_compaction must be true, false, or null");
  }

  const configuredApi = xai ? "openai-responses" : (entry.api as SupportedApi | undefined);
  const serverTools = parseServerTools(provider, entry.serverTools);
  validateServerToolsForApi(provider, configuredApi, serverTools);
  const requestModes =
    entry.requestModes === undefined
      ? {}
      : parseRequestModes(provider, "requestModes", entry.requestModes);

  const modelRequestModes = new Map<string, RequestModes>();
  if (entry.modelRequestModes !== undefined) {
    const entries =
      asRecord(entry.modelRequestModes) ?? fail("modelRequestModes must be an object");
    for (const [modelId, modelModes] of Object.entries(entries)) {
      if (!isSafeModelId(modelId)) {
        fail(`modelRequestModes has invalid model ID ${JSON.stringify(modelId)}`);
      }
      modelRequestModes.set(
        modelId,
        parseRequestModes(provider, `modelRequestModes[${JSON.stringify(modelId)}]`, modelModes),
      );
    }
  }

  const promptReplacements = parsePromptReplacements(provider, entry.promptReplacements);
  const apiKey = resolveToken(provider, entry.token);
  let urls: ReturnType<typeof normalizeBaseUrls>;
  try {
    urls = normalizeBaseUrls(entry.baseURL);
  } catch (error) {
    fail(errorMessage(error));
  }

  const { baseUrl, anthropicBaseUrl } = urls;
  const accountId = `sub2api-${Buffer.from(provider, "utf8").toString("base64url")}`;
  const codexPayload = Buffer.from(
    JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: accountId } }),
    "utf8",
  ).toString("base64");
  return {
    provider,
    accountId,
    baseUrl,
    anthropicBaseUrl,
    apiKey,
    api: configuredApi,
    xai,
    compressServiceTier,
    compressModel,
    nativeCompaction,
    serverTools,
    requestModes,
    modelRequestModes,
    promptReplacements,
    responsesUrl: `${baseUrl}/responses`,
    codexResponsesUrl: `${baseUrl}/codex/responses`,
    codexAuthToken: `${CODEX_JWT_HEADER}.${codexPayload}.signature`,
  };
}

export async function loadRelayConfigs(configPath: string) {
  const root = asRecord(JSON.parse(await readFile(configPath, "utf8")) as unknown);
  if (!root) throw new Error("top-level value must be an object keyed by provider name");
  const relays: RelayConfig[] = [];
  for (const [provider, value] of Object.entries(root)) {
    const relay = parseRelayConfig(provider, value);
    // Only configuration expressions execute; environment values and command
    // output are literal secrets, even when they begin with ! or contain $.
    const configuredToken = (value as { token: string }).token;
    if (configuredToken.startsWith("!")) {
      try {
        relay.apiKey = await resolveCredentialCommand(configuredToken);
      } catch (error) {
        throw new Error(`provider ${provider} token: ${errorMessage(error)}`);
      }
    }
    relays.push(relay);
  }
  return relays;
}

export function escapeConfigLiteral(value: string) {
  const escapedDollars = value.replace(/\$/g, "$$$$");
  return escapedDollars.startsWith("!") ? `$!${escapedDollars.slice(1)}` : escapedDollars;
}
