import type { Model } from "@earendil-works/pi-ai";

import { FAST_MODE_APIS, OPENAI, relaysByProvider } from "./types.ts";
import type {
  DaybreakMode,
  DiscoveredModel,
  RequestModes,
  ServiceTierMode,
  SupportedApi,
} from "./types.ts";
import { isSafeModelId } from "./util.ts";

type ModeModel = Pick<Model<any>, "provider" | "id" | "api">;

export const SERVICE_TIER_WIRE = {
  default: "default",
  fast: "priority",
  ultrafast: "ultrafast",
} as const satisfies Record<ServiceTierMode, string>;

export const DAYBREAK_WIRE = {
  standard: "standard",
  blue: "daybreak_blue",
} as const satisfies Record<DaybreakMode, string>;

// Protocol guards only: they say where a field may be sent, not whether the
// upstream model or account is eligible for it.
export function supportsRequestModes(model: ModeModel | undefined): model is ModeModel {
  const relay = model && relaysByProvider.get(model.provider);
  return (
    model !== undefined &&
    relay !== undefined &&
    // xAI entries keep saved preferences inactive for every model ID, including aliases.
    !relay.xai &&
    // A saved ID must pass the same check configuration loading applies.
    isSafeModelId(model.id) &&
    (model.api === "openai-codex-responses" || OPENAI.test(model.id)) &&
    FAST_MODE_APIS.has(model.api as SupportedApi)
  );
}

export function supportsDaybreak(model: ModeModel | undefined): model is ModeModel {
  return supportsRequestModes(model) && OPENAI.test(model.id) && model.api !== "openai-completions";
}

export function describeRequestModes(modes: RequestModes) {
  const parts = [
    modes.serviceTier && `serviceTier ${modes.serviceTier}`,
    modes.daybreak && `daybreak ${modes.daybreak}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "no modes";
}

// Temporary per-model preferences live only as long as the loaded extension
// instance; resolution layers them over the saved model and provider fields.
export function createRequestModeState(
  discovered: ReadonlyMap<string, readonly DiscoveredModel[]>,
) {
  const temporary = new Map<string, Map<string, RequestModes>>();

  const tierError = (model: ModeModel | undefined, tier: Exclude<ServiceTierMode, "default">) => {
    const selected = model ? `${model.provider}/${model.id}` : "no selected model";
    const label = tier === "fast" ? "Fast" : "Ultrafast";
    const prefix = `${label} mode is not supported for ${selected}`;
    const entry = model && discovered.get(model.provider)?.find(({ id }) => id === model.id);
    if (!supportsRequestModes(model) || model.api !== "openai-codex-responses" || !entry) {
      return `${prefix}: select a Sub2API Codex model.`;
    }
    const id = SERVICE_TIER_WIRE[tier];
    if (entry.serviceTiers?.includes(id)) return undefined;
    return (
      `${prefix}: the Codex manifest does not advertise service_tier "${id}".` +
      (entry.serviceTiers ? "" : " Run /sub2api-refresh to update model metadata.")
    );
  };

  const resolve = (model: Pick<ModeModel, "provider" | "id">): RequestModes => {
    const relay = relaysByProvider.get(model.provider);
    if (!relay) return {};
    const layers = [
      temporary.get(model.provider)?.get(model.id),
      relay.modelRequestModes.get(model.id),
      relay.requestModes,
    ];
    const serviceTier = layers.find((layer) => layer?.serviceTier)?.serviceTier;
    const daybreak = layers.find((layer) => layer?.daybreak)?.daybreak;
    return {
      ...(serviceTier ? { serviceTier } : {}),
      ...(daybreak ? { daybreak } : {}),
    };
  };

  return {
    tierError,
    resolve,
    active(model: ModeModel | undefined): RequestModes {
      if (!supportsRequestModes(model)) return {};
      const { serviceTier, daybreak } = resolve(model);
      return {
        ...(serviceTier && (serviceTier === "default" || !tierError(model, serviceTier))
          ? { serviceTier }
          : {}),
        ...(daybreak && supportsDaybreak(model) ? { daybreak } : {}),
      };
    },
    set(model: Pick<ModeModel, "provider" | "id">, modes: RequestModes) {
      let models = temporary.get(model.provider);
      if (!models) temporary.set(model.provider, (models = new Map()));
      models.set(model.id, { ...models.get(model.id), ...modes });
    },
  };
}
