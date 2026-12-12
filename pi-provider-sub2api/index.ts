import type {
  ExtensionAPI,
  ExtensionContext,
  ProviderModelConfig,
} from "@earendil-works/pi-coding-agent";

import { registerCodexCompaction } from "./codex-compaction.ts";
import { preserveCodexDeveloperPrompt } from "./codex-developer-role.ts";
import { escapeConfigLiteral, getAgentDir, getConfigPath, loadRelayConfigs } from "./config.ts";
import { fetchModels } from "./discovery.ts";
import { createUsageFooter } from "./footer.ts";
import { loadDiscoveryCache } from "./model-cache.ts";
import {
  BUILTIN_MODEL_METADATA,
  getApiBaseUrl,
  getBuiltinModelMetadata,
  getDefaultMaxTokens,
  getModelApi,
  getModelCompat,
  getThinkingLevelMap,
  loadCachedModelMetadata,
  scaleModelCost,
  XAI_RESPONSES_API,
} from "./model-metadata.ts";
import { applyPromptReplacements } from "./prompt-replacements.ts";
import {
  attachRegistrationClaim,
  bindProviderClaim,
  claimProviders,
  modelRuntimeOf,
  releaseProviderClaim,
} from "./provider-ownership.ts";
import { refreshBilling, refreshQuota } from "./quota.ts";
import { addDaybreakProgram, addServerTools, addServiceTier, streamCodex } from "./relay-stream.ts";
import { createRequestModeStore } from "./request-mode-store.ts";
import {
  createRequestModeState,
  describeRequestModes,
  SERVICE_TIER_WIRE,
  supportsDaybreak,
  supportsRequestModes,
} from "./request-modes.ts";
import { addStringEnumTypes } from "./tool-schema.ts";
import {
  billingByProvider,
  billingRefreshes,
  EXCLUDED,
  isExtensionGeneration,
  nextExtensionGeneration,
  quotaByProvider,
  quotaRefreshes,
  REASONING,
  relaysByProvider,
} from "./types.ts";
import type {
  BillingRefreshResult,
  DiscoveredModel,
  RelayConfig,
  RequestModes,
  ServiceTierMode,
  SupportedApi,
} from "./types.ts";
import { createSerialQueue, errorMessage, firstMaxTokensWithinContext, isOffline } from "./util.ts";
import { resolveXaiMetadata, streamXai } from "./xai.ts";

function isXaiModel(model: { provider: string } | undefined): model is { provider: string } {
  return model !== undefined && relaysByProvider.get(model.provider)?.xai === true;
}

// A completed lookup is the effective rate, or 1 when the relay has no token-billing
// contract. Transport, auth, and invalid responses keep the previous rate.
function confirmedPriceMultiplier(result: BillingRefreshResult) {
  return result.kind === "ok" ? result.info : result.kind === "not-found" ? 1 : undefined;
}

function describeBillingFailure(provider: string, result: BillingRefreshResult) {
  if (result.kind === "ok" || result.kind === "not-found") return undefined;
  if (result.kind === "temporary") return `${provider} billing: ${result.detail}`;
  if (result.kind === "auth") return `${provider} billing: HTTP ${result.status}`;
  return `${provider} billing: invalid response`;
}

export default async function (pi: ExtensionAPI) {
  pi.registerFlag?.("fast", {
    type: "boolean",
    description: "Use Fast if advertised by the initial Sub2API Codex model",
  });
  pi.registerFlag?.("ultrafast", {
    type: "boolean",
    description: "Use Ultrafast if advertised by the initial Sub2API Codex model",
  });

  const configPath = getConfigPath();
  let relays: RelayConfig[];
  try {
    relays = await loadRelayConfigs(configPath);
  } catch (error) {
    console.error(`[sub2api] failed to load ${configPath}:`, error);
    return;
  }
  if (!XAI_RESPONSES_API) {
    relays = relays.filter((relay) => {
      if (!relay.xai) return true;
      console.error(
        `[sub2api:${relay.provider}] api "xai" requires Pi's OpenAI Responses adapter; this entry is disabled`,
      );
      return false;
    });
  }

  const generation = nextExtensionGeneration();
  const lifecycleController = new AbortController();
  let active = true;
  let ultraEnabled = false;
  const isCurrent = () =>
    active && isExtensionGeneration(generation) && !lifecycleController.signal.aborted;
  // Offline suppresses every automatic request. /sub2api-refresh and model requests still go out.
  const offline = isOffline();

  relaysByProvider.clear();
  quotaByProvider.clear();
  billingByProvider.clear();
  quotaRefreshes.clear();
  billingRefreshes.clear();
  for (const relay of relays) relaysByProvider.set(relay.provider, relay);

  const canCommitRelay = (relay: RelayConfig) => () =>
    isCurrent() && relaysByProvider.get(relay.provider) === relay;
  const refreshRelayQuota = (relay: RelayConfig) =>
    refreshQuota(relay, lifecycleController.signal, canCommitRelay(relay));
  const refreshRelayBilling = (relay: RelayConfig) =>
    refreshBilling(relay, lifecycleController.signal, canCommitRelay(relay));

  const discoveryCache = await loadDiscoveryCache(getAgentDir());
  const staleRelays: RelayConfig[] = [];
  const billingRelays: RelayConfig[] = [];

  const applyConfirmedMultiplier = (relay: RelayConfig, result: BillingRefreshResult) => {
    const priceMultiplier = confirmedPriceMultiplier(result);
    if (priceMultiplier === undefined) {
      const cached = discoveryCache.get(relay)?.priceMultiplier;
      if (cached !== undefined) billingByProvider.set(relay.provider, cached);
      return undefined;
    }
    if (result.kind === "not-found") billingByProvider.set(relay.provider, priceMultiplier);
    return priceMultiplier;
  };

  const [providers, cachedModelMetadata] = await Promise.all([
    Promise.all(
      relays.map(async (relay) => {
        const cached = discoveryCache.get(relay);
        if (cached) {
          if (cached.priceMultiplier !== undefined) {
            billingByProvider.set(relay.provider, cached.priceMultiplier);
          }
          if (!offline) {
            if (!cached.fresh) staleRelays.push(relay);
            else if (cached.priceMultiplier === undefined) billingRelays.push(relay);
          }
          return { relay, models: cached.models };
        }
        if (offline) return { relay, models: [] as readonly DiscoveredModel[] };
        const [discovery, billing] = await Promise.all([
          fetchModels(relay),
          refreshRelayBilling(relay),
        ]);
        if (discovery.ok) {
          const priceMultiplier = applyConfirmedMultiplier(relay, billing);
          try {
            await discoveryCache.store(relay, discovery.models, priceMultiplier);
          } catch (error) {
            console.error(
              `[sub2api:${relay.provider}] failed to write discovered model cache:`,
              error,
            );
          }
        }
        return {
          relay,
          models: discovery.ok ? discovery.models : ([] as readonly DiscoveredModel[]),
        };
      }),
    ),
    loadCachedModelMetadata(),
  ]);

  const discoveredModelsByProvider = new Map<string, readonly DiscoveredModel[]>(
    providers.map(({ relay, models }) => [relay.provider, models]),
  );
  const requestModes = createRequestModeState(discoveredModelsByProvider);
  const saveRequestModes = createRequestModeStore(configPath);

  registerCodexCompaction(
    pi,
    (provider) => relaysByProvider.get(provider),
    (model) => {
      const tier = requestModes.active(model).serviceTier;
      return tier && SERVICE_TIER_WIRE[tier];
    },
    providers.some(({ relay, models }) =>
      models.some(
        (model) =>
          !EXCLUDED.test(model.id) && getModelApi(model.id, relay.api) === "openai-codex-responses",
      ),
    ),
  );

  const registeredPriceMultipliers = new Map<string, number>();
  const providerClaim = claimProviders(relays.map((relay) => relay.provider));
  const registerRelayProvider = (relay: RelayConfig, models: readonly DiscoveredModel[]) => {
    const priceMultiplier = billingByProvider.get(relay.provider) ?? 1;
    const registeredModels: ProviderModelConfig[] = [];
    let usesCodex = false;
    const codexHeader = escapeConfigLiteral(`Bearer ${relay.apiKey}`);
    const cachedXai = relay.xai ? cachedModelMetadata?.get("xai") : undefined;
    const bundledXai = relay.xai ? BUILTIN_MODEL_METADATA.get("xai") : undefined;

    for (const model of models) {
      if (EXCLUDED.test(model.id)) continue;
      if (relay.xai) {
        const meta = resolveXaiMetadata(model, cachedXai?.get(model.id), bundledXai?.get(model.id));
        registeredModels.push({
          id: model.id,
          name: model.name,
          api: "openai-responses",
          baseUrl: relay.baseUrl,
          reasoning: meta.reasoning,
          thinkingLevelMap: meta.thinkingLevelMap,
          input: meta.input,
          cost: scaleModelCost(meta.cost, priceMultiplier),
          contextWindow: meta.contextWindow,
          maxTokens: meta.maxTokens,
          // Matches Pi's xAI Responses policy: no 24h prompt_cache_retention.
          compat: { supportsLongCacheRetention: false },
        });
        continue;
      }
      const api = getModelApi(model.id, relay.api);
      if (api === "openai-codex-responses") usesCodex = true;
      const reasoning = model.reasoning ?? REASONING.test(model.id);
      const builtin = getBuiltinModelMetadata(model.id, api, cachedModelMetadata);
      const contextWindow = model.contextWindow ?? builtin?.contextWindow ?? 200000;
      const maxTokens =
        firstMaxTokensWithinContext(contextWindow, model.maxTokens, builtin?.maxTokens) ??
        Math.min(getDefaultMaxTokens(model.id), contextWindow);
      registeredModels.push({
        id: model.id,
        name: model.name,
        api,
        baseUrl: getApiBaseUrl(relay, api),
        reasoning,
        thinkingLevelMap: getThinkingLevelMap(
          reasoning,
          api,
          model.supportedThinkingLevels,
          ultraEnabled,
          builtin?.thinkingLevelMap,
        ),
        input: model.input ?? ["text", "image"],
        cost: scaleModelCost(builtin?.cost, priceMultiplier),
        contextWindow,
        maxTokens,
        headers: api === "openai-codex-responses" ? { Authorization: codexHeader } : undefined,
        compat: getModelCompat(model.id, api, builtin?.compat),
      });
    }

    const defaultApi: SupportedApi = relay.xai
      ? "openai-responses"
      : (relay.api ??
        (usesCodex
          ? "openai-codex-responses"
          : ((registeredModels[0]?.api as SupportedApi | undefined) ?? "openai-responses")));

    // Pi merges a re-registration over the previous one, so leaving streamSimple out
    // would keep the Codex handler of a relay whose last Codex model just disappeared.
    if (!relay.xai && !usesCodex) pi.unregisterProvider(relay.provider);
    const streamSimple = relay.xai ? streamXai : usesCodex ? streamCodex : undefined;
    const registration = {
      name: relay.provider,
      baseUrl: relay.xai ? relay.baseUrl : getApiBaseUrl(relay, defaultApi),
      apiKey: escapeConfigLiteral(relay.apiKey),
      api: defaultApi,
      ...(streamSimple ? { streamSimple } : {}),
      models: registeredModels,
    };
    attachRegistrationClaim(registration, providerClaim);
    pi.registerProvider(relay.provider, registration);
    registeredPriceMultipliers.set(relay.provider, priceMultiplier);
  };

  for (const { relay, models } of providers) registerRelayProvider(relay, models);

  const syncRelayProviderPricing = (relay: RelayConfig) => {
    if (!isCurrent()) return;
    const models = discoveredModelsByProvider.get(relay.provider);
    const priceMultiplier = billingByProvider.get(relay.provider) ?? 1;
    if (models && registeredPriceMultipliers.get(relay.provider) !== priceMultiplier) {
      registerRelayProvider(relay, models);
    }
  };

  const fetchAndPersistBilling = async (relay: RelayConfig) => {
    const result = await refreshRelayBilling(relay);
    if (!isCurrent()) return result;
    const priceMultiplier = applyConfirmedMultiplier(relay, result);
    if (priceMultiplier !== undefined) {
      try {
        await discoveryCache.setPriceMultiplier(relay, priceMultiplier);
      } catch (error) {
        console.error(
          `[sub2api:${relay.provider}] failed to write the cached price multiplier:`,
          error,
        );
      }
    }
    syncRelayProviderPricing(relay);
    return result;
  };

  const footer = createUsageFooter({
    getActiveModes: (model) => requestModes.active(model),
    isUltraVisible: (model) => ultraEnabled && !isXaiModel(model),
    canRefreshUsage: () => !offline && isCurrent(),
    refreshQuota: refreshRelayQuota,
    refreshBilling: async (relay) => {
      const cached = discoveryCache.get(relay);
      if (cached?.fresh && cached.priceMultiplier !== undefined) {
        billingByProvider.set(relay.provider, cached.priceMultiplier);
        return { kind: "ok", info: cached.priceMultiplier };
      }
      return fetchAndPersistBilling(relay);
    },
  });

  // xAI entries do not take part in ultra reasoning or request modes.
  const rejectXaiSelection = (ctx: ExtensionContext, command: string) => {
    if (!isXaiModel(ctx.model)) return false;
    ctx.ui.notify(
      `/${command} is not supported for the selected xAI entry ${ctx.model.provider}.`,
      "warning",
    );
    return true;
  };

  pi.registerCommand("toggle-ultra", {
    description: "Toggle upstream ultra reasoning for max thinking requests",
    handler: async (_args, ctx) => {
      if (rejectXaiSelection(ctx, "toggle-ultra")) return;
      ultraEnabled = !ultraEnabled;
      for (const relay of relays) {
        const models = discoveredModelsByProvider.get(relay.provider);
        if (models) registerRelayProvider(relay, models);
      }
      pi.setThinkingLevel("max");
      footer.requestRender();
      ctx.ui.notify(ultraEnabled ? "Ultra reasoning enabled" : "Ultra reasoning disabled", "info");
    },
  });

  const toggleServiceTier = (
    ctx: ExtensionContext,
    tier: Exclude<ServiceTierMode, "default">,
    label: string,
  ) => {
    const model = ctx.model;
    const error = requestModes.tierError(model, tier);
    if (error) {
      ctx.ui.notify(error, "warning");
      return;
    }
    if (!model) return;
    const enabled = requestModes.resolve(model).serviceTier !== tier;
    requestModes.set(model, { serviceTier: enabled ? tier : "default" });
    footer.requestRender();
    ctx.ui.notify(`${label} mode ${enabled ? "enabled" : "disabled"} for ${model.id}`, "info");
  };

  pi.registerCommand("toggle-fast", {
    description: "Toggle Fast for a supported Sub2API Codex model (not saved)",
    handler: async (_args, ctx) => toggleServiceTier(ctx, "fast", "Fast"),
  });

  pi.registerCommand("toggle-ultrafast", {
    description: "Toggle Ultrafast for a supported Sub2API Codex model (not saved)",
    handler: async (_args, ctx) => toggleServiceTier(ctx, "ultrafast", "Ultrafast"),
  });

  pi.registerCommand("toggle-daybreak", {
    description: "Toggle Daybreak Blue access program for the selected model (not saved)",
    handler: async (_args, ctx) => {
      if (rejectXaiSelection(ctx, "toggle-daybreak")) return;
      const model = ctx.model;
      if (!supportsDaybreak(model)) {
        ctx.ui.notify("Daybreak is not supported for the selected model.", "warning");
        return;
      }
      const enabled = requestModes.resolve(model).daybreak !== "blue";
      requestModes.set(model, { daybreak: enabled ? "blue" : "standard" });
      footer.requestRender();
      ctx.ui.notify(
        enabled
          ? `Daybreak Blue enabled for ${model.id}`
          : `Daybreak disabled (standard) for ${model.id}`,
        "info",
      );
    },
  });

  pi.registerCommand("sub2api-save", {
    description: "Save the selected model's request modes: [provider] saves provider defaults",
    // Offer nothing once the argument is complete so Enter submits the command.
    getArgumentCompletions: (prefix) =>
      prefix.trim() !== "provider" && "provider".startsWith(prefix.trim())
        ? [{ value: "provider", label: "provider" }]
        : null,
    handler: async (args, ctx) => {
      if (rejectXaiSelection(ctx, "sub2api-save")) return;
      const scope = args.trim();
      if (scope !== "" && scope !== "provider") {
        ctx.ui.notify("Usage: /sub2api-save [provider]", "warning");
        return;
      }
      const model = ctx.model;
      const relay = model && relaysByProvider.get(model.provider);
      if (!relay || !supportsRequestModes(model)) {
        ctx.ui.notify(
          "/sub2api-save requires a selected Sub2API OpenAI model with request-mode support.",
          "warning",
        );
        return;
      }
      const modes = requestModes.resolve(model);
      const isProvider = scope === "provider";
      const target = isProvider ? `${relay.provider} defaults` : model.id;
      try {
        await saveRequestModes(
          isProvider
            ? { provider: relay.provider }
            : { provider: relay.provider, modelId: model.id },
          modes,
        );
      } catch (error) {
        ctx.ui.notify(
          `Failed to save request modes for ${target}: ${errorMessage(error)}`,
          "error",
        );
        return;
      }
      const saved: RequestModes = { ...modes };
      if (isProvider) relay.requestModes = saved;
      else relay.modelRequestModes.set(model.id, saved);
      footer.requestRender();
      ctx.ui.notify(
        isProvider
          ? `Saved ${describeRequestModes(saved)} as ${target}; model-specific overrides still take precedence.`
          : `Saved ${describeRequestModes(saved)} for ${relay.provider}/${model.id}.`,
        "info",
      );
    },
  });

  const enqueueModelRefresh = createSerialQueue();
  const refreshDiscoveredModels = async (targets: readonly RelayConfig[]) => {
    const failures: string[] = [];
    const billingFailures: string[] = [];
    const cacheWriteFailures: string[] = [];
    const refreshed: string[] = [];
    for (const relay of targets) {
      const [discovery, billing] = await Promise.all([
        fetchModels(relay),
        refreshRelayBilling(relay),
      ]);
      if (!isCurrent()) return undefined;
      const priceMultiplier = applyConfirmedMultiplier(relay, billing);
      const billingError = describeBillingFailure(relay.provider, billing);
      if (billingError) billingFailures.push(billingError);
      if (!discovery.ok) {
        if (priceMultiplier !== undefined) {
          try {
            await discoveryCache.setPriceMultiplier(relay, priceMultiplier);
          } catch (error) {
            cacheWriteFailures.push(`${relay.provider}: ${errorMessage(error)}`);
          }
        }
        failures.push(`${relay.provider}: ${discovery.error.message}`);
        continue;
      }
      try {
        await discoveryCache.store(relay, discovery.models, priceMultiplier);
      } catch (error) {
        cacheWriteFailures.push(`${relay.provider}: ${errorMessage(error)}`);
      }
      if (!isCurrent()) return undefined;
      discoveredModelsByProvider.set(relay.provider, discovery.models);
      registerRelayProvider(relay, discovery.models);
      footer.requestRender();
      refreshed.push(`${relay.provider} (${discovery.models.length})`);
    }
    const parts = [
      refreshed.length ? `Updated ${refreshed.join(", ")}.` : "",
      failures.length
        ? `Kept the last cached models for relays that failed. ${failures.join("; ")}`
        : "",
      billingFailures.length
        ? `Kept the last cached price multiplier. ${billingFailures.join("; ")}`
        : "",
      cacheWriteFailures.length
        ? `Could not write the model cache. ${cacheWriteFailures.join("; ")}`
        : "",
    ].filter(Boolean);
    return failures.length || billingFailures.length || cacheWriteFailures.length
      ? { message: parts.join(" "), level: "error" as const }
      : {
          message: `Refreshed discovered models for ${refreshed.join(", ")}.`,
          level: "info" as const,
        };
  };

  pi.registerCommand("sub2api-refresh", {
    description: "Force a refresh of discovered relay models, price multipliers, and registrations",
    handler: async (_args, ctx) => {
      await enqueueModelRefresh(async () => {
        if (!isCurrent()) return;
        if (relays.length === 0) {
          ctx.ui.notify("No Sub2API relays are configured.", "warning");
          return;
        }
        // The command always fetches, including when the cache is younger than 12 hours.
        const described = await refreshDiscoveredModels(relays);
        if (described && isCurrent()) ctx.ui.notify(described.message, described.level);
      });
    },
  });

  if (staleRelays.length > 0) {
    void enqueueModelRefresh(async () => {
      const described = await refreshDiscoveredModels(staleRelays);
      if (described?.level === "error" && isCurrent()) {
        console.error(
          `[sub2api] background model refresh kept the last cached models. ${described.message}`,
        );
      }
    });
  }
  if (billingRelays.length > 0) {
    void enqueueModelRefresh(async () => {
      for (const relay of billingRelays) {
        const result = await fetchAndPersistBilling(relay);
        if (!isCurrent()) return;
        const billingError = describeBillingFailure(relay.provider, result);
        if (billingError) {
          console.error(
            `[sub2api:${relay.provider}] background billing refresh kept the last cached price multiplier. ${billingError}`,
          );
        }
      }
    });
  }

  pi.on("before_provider_request", (event, ctx) => {
    const model = ctx.model;
    if (!model) return undefined;
    let payload = event.payload;
    if (relaysByProvider.has(model.provider)) {
      payload = addServerTools(payload, model) ?? payload;
      payload = addStringEnumTypes(payload, model) ?? payload;
      const { serviceTier, daybreak } = requestModes.active(model);
      if (serviceTier) payload = addServiceTier(payload, model, serviceTier) ?? payload;
      if (daybreak) payload = addDaybreakProgram(payload, model, daybreak) ?? payload;
      payload = applyPromptReplacements(payload, model) ?? payload;
    }
    // After replacements, so a rule still sees the original system role. This
    // renames that role on every Codex Responses model and does not write instructions.
    payload = preserveCodexDeveloperPrompt(payload, model) ?? payload;
    return payload === event.payload ? undefined : payload;
  });

  const warnTier = (ctx: ExtensionContext, message: string) => {
    if (ctx.hasUI) ctx.ui.notify(message, "warning");
    else console.warn(`[sub2api] ${message}`);
  };

  const checkSelectedTier = (ctx: ExtensionContext, model = ctx.model) => {
    if (!model) return;
    const tier = requestModes.resolve(model).serviceTier;
    if (!tier || tier === "default") return;
    const error = requestModes.tierError(model, tier);
    if (error) warnTier(ctx, error);
  };

  pi.on("session_start", (event, ctx) => {
    bindProviderClaim(providerClaim, modelRuntimeOf(ctx));
    if (event.reason === "startup") {
      const fast = pi.getFlag?.("fast") === true;
      const ultrafast = pi.getFlag?.("ultrafast") === true;
      if (fast && ultrafast) warnTier(ctx, "--fast and --ultrafast are mutually exclusive.");
      else if (fast || ultrafast) {
        const tier = fast ? "fast" : "ultrafast";
        const error = requestModes.tierError(ctx.model, tier);
        if (error) warnTier(ctx, error);
        else if (ctx.model) requestModes.set(ctx.model, { serviceTier: tier });
      } else checkSelectedTier(ctx);
    } else checkSelectedTier(ctx);
    footer.install(ctx);
    if (ctx.model) footer.refresh(ctx, ctx.model.provider);
    else footer.clear();
  });

  pi.on("model_select", (event, ctx) => {
    checkSelectedTier(ctx, event.model);
    footer.requestRender();
    footer.refresh(ctx, event.model.provider);
  });

  pi.on("turn_end", (_event, ctx) => {
    if (ctx.model) footer.refresh(ctx, ctx.model.provider);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    active = false;
    lifecycleController.abort();
    footer.clear();
    // Release only relays no other live instance still holds on this runtime.
    const runtime = modelRuntimeOf(ctx);
    for (const provider of releaseProviderClaim(providerClaim, runtime)) {
      pi.unregisterProvider(provider);
    }
  });
}
