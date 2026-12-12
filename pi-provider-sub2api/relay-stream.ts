import { isDeepStrictEqual } from "node:util";

import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import type {
  AssistantMessageEventStream,
  Model,
  SimpleStreamOptions,
  TranscriptContext,
} from "@earendil-works/pi-ai";

import { CODEX_API } from "./model-metadata.ts";
import {
  DAYBREAK_WIRE,
  SERVICE_TIER_WIRE,
  supportsDaybreak,
  supportsRequestModes,
} from "./request-modes.ts";
import { isResponsesApi, relaysByProvider } from "./types.ts";
import type { DaybreakMode, RelayConfig, ServiceTierMode } from "./types.ts";
import { asRecord } from "./util.ts";

const STREAM_READ_ERROR = /\bstream_read_error\b/;

function matchingRequest(payload: unknown, model: Model<any>) {
  const request = asRecord(payload);
  return request && request.model === model.id ? request : undefined;
}

function createRelayFetch(
  relay: RelayConfig,
  upstreamFetch: typeof globalThis.fetch,
): typeof globalThis.fetch {
  const expectedAuth = `Bearer ${relay.codexAuthToken}`;
  const relayAuth = `Bearer ${relay.apiKey}`;
  return (input, init) => {
    const request = input instanceof Request ? input : undefined;
    if ((request?.url ?? String(input)) !== relay.codexResponsesUrl) {
      return upstreamFetch(input, init);
    }
    const headers = new Headers(init?.headers ?? request?.headers);
    if (
      headers.get("Authorization") !== expectedAuth ||
      headers.get("chatgpt-account-id") !== relay.accountId
    ) {
      return upstreamFetch(input, init);
    }
    // Sub2API relays do not expose ChatGPT's Codex passthrough route; rewrite
    // the request to the standard Responses endpoint, drop the fake account
    // identity, and replace only the fake JWT with the real relay credential.
    headers.set("Authorization", relayAuth);
    headers.delete("chatgpt-account-id");
    return upstreamFetch(relay.responsesUrl, { ...init, headers, redirect: "error" });
  };
}

// Relays report a dropped upstream stream as `stream_read_error`, a code Pi's retry
// classifier only recognizes under the `upstream_stream_read_error` spelling.
function normalizeRelayErrors(source: AssistantMessageEventStream) {
  const normalized = createAssistantMessageEventStream();
  void (async () => {
    for await (const event of source) {
      if (event.type === "error" && event.error.errorMessage) {
        event.error.errorMessage = event.error.errorMessage.replace(
          STREAM_READ_ERROR,
          "upstream_stream_read_error",
        );
      }
      normalized.push(event);
    }
    normalized.end();
  })();
  return normalized;
}

export function streamCodex(
  model: Model<any>,
  context: TranscriptContext,
  options: SimpleStreamOptions = {},
): AssistantMessageEventStream {
  const relay = relaysByProvider.get(model.provider);
  if (!CODEX_API) throw new Error("pi Codex adapter unavailable on this host");
  if (!relay) return CODEX_API.streamSimple(model, context, options);
  // Failed requests surface as ordinary stream errors so Pi's own retry handling can retry.
  return normalizeRelayErrors(
    CODEX_API.streamSimple(model, context, {
      ...options,
      apiKey: relay.codexAuthToken,
      transport: "sse",
      fetch: createRelayFetch(relay, options.fetch ?? globalThis.fetch),
    }),
  );
}

export function addServerTools(payload: unknown, model: Model<any> | undefined) {
  if (!model) return undefined;
  const serverTools = relaysByProvider.get(model.provider)?.serverTools;
  const configuredTools = serverTools
    ? isResponsesApi(model.api)
      ? serverTools.responses
      : model.api === "anthropic-messages"
        ? serverTools.anthropic
        : undefined
    : undefined;
  if (!configuredTools?.length) return undefined;

  const request = matchingRequest(payload, model);
  if (!request || (request.tools !== undefined && !Array.isArray(request.tools))) return undefined;

  const existing = (request.tools as unknown[] | undefined) ?? [];
  let tools: unknown[] | undefined;
  for (const configuredTool of configuredTools) {
    if ((tools ?? existing).some((tool) => isDeepStrictEqual(tool, configuredTool))) continue;
    tools ??= existing.slice();
    tools.push(structuredClone(configuredTool));
  }
  return tools ? { ...request, tools } : undefined;
}

export function addServiceTier(
  payload: unknown,
  model: Model<any> | undefined,
  tier: ServiceTierMode,
) {
  if (
    !supportsRequestModes(model) ||
    (tier !== "default" && model.api !== "openai-codex-responses")
  ) {
    return undefined;
  }
  const request = matchingRequest(payload, model);
  return request ? { ...request, service_tier: SERVICE_TIER_WIRE[tier] } : undefined;
}

export function addDaybreakProgram(
  payload: unknown,
  model: Model<any> | undefined,
  daybreak: DaybreakMode,
) {
  if (!supportsDaybreak(model)) return undefined;
  const request = matchingRequest(payload, model);
  if (!request) return undefined;
  const programs = asRecord(request.access_programs);
  if (request.access_programs !== undefined && !programs) return undefined;
  return { ...request, access_programs: { ...programs, cyber: DAYBREAK_WIRE[daybreak] } };
}
