import type { ExtensionAPI, ProviderConfig } from "@earendil-works/pi-coding-agent";

import { CacheStore, resolveCachePath } from "./cache.ts";
import { getConfigPath, loadProviders } from "./config.ts";
import {
  applyProviderHeuristics,
  cachedProviderModels,
  credentialApiKey,
  discoverProvider,
  modelConfigForProvider,
  providerConfig,
} from "./discovery.ts";
import {
  cachedModelsDevCatalog,
  emptyModelsDevCatalog,
  enrichWithModelsDev,
  loadModelsDevCatalog,
} from "./models-dev.ts";
import { applyPromptReplacements } from "./prompt-replacements.ts";
import type {
  DiscoveredModel,
  ModelsDevCatalog,
  PromptReplacement,
  ProviderDefinition,
} from "./types.ts";

export { parseDiscoveredModel } from "./model-metadata.ts";

type RefreshContext = Parameters<NonNullable<ProviderConfig["refreshModels"]>>[0];

// The extension API has no offline accessor; `refreshModels` only learns it per
// call. Pi turns `--offline` into `PI_OFFLINE=1` before loading extensions, so the
// variable covers both forms, read with the same truthy values Pi accepts.
function isOffline(): boolean {
  const value = process.env.PI_OFFLINE?.toLowerCase();
  return value === "1" || value === "true" || value === "yes";
}

export default async function customProviderExtension(pi: ExtensionAPI) {
  const configPath = getConfigPath();
  let loaded: Awaited<ReturnType<typeof loadProviders>>;
  try {
    loaded = await loadProviders(configPath);
  } catch (error) {
    console.error(`[custom-provider] failed to load ${configPath}:`, error);
    return;
  }
  if (loaded.providers.length === 0) return;
  const { root, providers } = loaded;

  const offline = isOffline();
  const controller = new AbortController();
  const store = new CacheStore();
  const modelsDevPath = resolveCachePath(root.modelsDev.file, root.cache);
  const providerPath = (provider: ProviderDefinition) =>
    resolveCachePath(provider.cache.file, root.cache);

  // Upstream models before enrichment, so a new models.dev catalog can be applied again.
  const upstreamModels = new Map<string, DiscoveredModel[]>();
  const discoveredModels = new Map<string, DiscoveredModel[]>();
  let modelsDev: ModelsDevCatalog = emptyModelsDevCatalog();

  const modelConfigsFor = (provider: ProviderDefinition) =>
    (discoveredModels.get(provider.name) ?? []).map((model) =>
      modelConfigForProvider(provider, model),
    );
  const setModels = (provider: ProviderDefinition, models: DiscoveredModel[]) => {
    upstreamModels.set(provider.name, models);
    discoveredModels.set(
      provider.name,
      models.map((model) =>
        applyProviderHeuristics(provider, enrichWithModelsDev(provider, model, modelsDev)),
      ),
    );
  };
  const fetchProvider = async (
    provider: ProviderDefinition,
    signal: AbortSignal,
    forceRefresh: boolean,
  ) => {
    const path = providerPath(provider);
    return discoverProvider(
      provider,
      await store.read(path),
      () => store.write(path),
      signal,
      forceRefresh,
    );
  };
  const fetchModelsDev = async (signal: AbortSignal, forceRefresh: boolean) =>
    loadModelsDevCatalog(
      root.modelsDev,
      await store.read(modelsDevPath),
      () => store.write(modelsDevPath),
      signal,
      forceRefresh,
    );
  const refreshProviderModels = async (provider: ProviderDefinition, context: RefreshContext) => {
    // Pi's own offline refresh (run while it sets up every session) gets the
    // models already registered instead of a second enrichment pass.
    if (!context.allowNetwork) return modelConfigsFor(provider);
    const credentialKey = credentialApiKey(context.credential);
    const effective = credentialKey ? { ...provider, apiKey: credentialKey } : provider;
    const force = context.force === true;
    const [models, catalogUpdate] = await Promise.all([
      fetchProvider(effective, context.signal, force),
      provider.useModelsDev ? fetchModelsDev(context.signal, force) : undefined,
    ]);
    if (catalogUpdate) modelsDev = catalogUpdate;
    setModels(provider, models);
    return modelConfigsFor(provider);
  };
  const updateAndRegister = (provider: ProviderDefinition, models: DiscoveredModel[]) => {
    setModels(provider, models);
    pi.registerProvider(
      provider.name,
      providerConfig(provider, discoveredModels.get(provider.name) ?? [], (context) =>
        refreshProviderModels(provider, context),
      ),
    );
  };

  // Startup registers every matching cache, however old, and waits only for
  // sources that have nothing cached. Expired sources refresh after
  // session_start (refreshExpired), so a slow upstream never delays startup.
  // Offline, nothing automatic touches the network: an uncached provider gets its
  // fallbackModels and an uncached catalog stays empty until an explicit refresh.
  const expiredProviders: ProviderDefinition[] = [];
  let modelsDevExpired = false;
  const [catalog, startupModels] = await Promise.all([
    (async () => {
      const cached = cachedModelsDevCatalog(root.modelsDev, await store.read(modelsDevPath));
      if (!cached) {
        return offline ? emptyModelsDevCatalog() : fetchModelsDev(controller.signal, false);
      }
      modelsDevExpired = cached.expired;
      return cached.catalog;
    })(),
    Promise.all(
      providers.map(async (provider) => {
        const cached = cachedProviderModels(provider, await store.read(providerPath(provider)));
        if (!cached) {
          return offline
            ? provider.fallbackModels
            : fetchProvider(provider, controller.signal, false);
        }
        if (cached.expired) expiredProviders.push(provider);
        return cached.models;
      }),
    ),
  ]);
  modelsDev = catalog;
  providers.forEach((provider, index) => updateAndRegister(provider, startupModels[index] ?? []));

  const refreshExpired = async () => {
    const { signal } = controller;
    const [catalogUpdate, refreshed] = await Promise.all([
      modelsDevExpired ? fetchModelsDev(signal, false) : undefined,
      Promise.all(
        expiredProviders.map(
          async (provider) =>
            [provider.name, await fetchProvider(provider, signal, false)] as const,
        ),
      ),
    ]);
    if (signal.aborted) return;
    const refreshedByName = new Map(refreshed);
    if (catalogUpdate) modelsDev = catalogUpdate;
    for (const provider of providers) {
      const updated = refreshedByName.get(provider.name);
      if (updated === undefined && !(catalogUpdate && provider.useModelsDev)) continue;
      updateAndRegister(provider, updated ?? upstreamModels.get(provider.name) ?? []);
    }
  };

  // Pi may load extensions without starting a session, so background network
  // work waits for the first session_start of this extension instance.
  let refreshStarted = false;
  pi.on("session_start", () => {
    if (refreshStarted) return;
    refreshStarted = true;
    if (offline || (!modelsDevExpired && expiredProviders.length === 0)) return;
    void refreshExpired().catch((error: unknown) => {
      if (!controller.signal.aborted) {
        console.error("[custom-provider] background model refresh failed:", error);
      }
    });
  });

  const affinityHeaders = new Map<string, string>();
  const promptReplacements = new Map<string, readonly PromptReplacement[]>();
  for (const provider of providers) {
    if (provider.sessionAffinityHeader) {
      affinityHeaders.set(provider.name, provider.sessionAffinityHeader);
    }
    if (provider.promptReplacements.length > 0) {
      promptReplacements.set(provider.name, provider.promptReplacements);
    }
  }
  if (affinityHeaders.size > 0) {
    pi.on("before_provider_headers", (event, ctx) => {
      const headerName = ctx.model?.provider ? affinityHeaders.get(ctx.model.provider) : undefined;
      if (!headerName) return;
      const sessionId = ctx.sessionManager?.getSessionId?.();
      if (sessionId) event.headers[headerName] = sessionId;
    });
  }
  if (promptReplacements.size > 0) {
    pi.on("before_provider_request", (event, ctx) =>
      applyPromptReplacements(event.payload, ctx.model, promptReplacements),
    );
  }

  pi.registerCommand("refresh-custom-provider-models", {
    description: "Refresh model catalogs for custom providers",
    handler: async (_args, ctx) => {
      const { signal } = controller;
      const [catalogUpdate, refreshed] = await Promise.all([
        fetchModelsDev(signal, true),
        Promise.all(providers.map((provider) => fetchProvider(provider, signal, true))),
      ]);
      modelsDev = catalogUpdate;
      providers.forEach((provider, index) => updateAndRegister(provider, refreshed[index] ?? []));
      ctx.ui.notify("Custom provider models refreshed", "info");
    },
  });

  pi.on("session_shutdown", () => {
    controller.abort();
  });
}
