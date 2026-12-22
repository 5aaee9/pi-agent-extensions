/**
 * Session-only per-model automatic compaction thresholds for dsh.
 *
 * The dsh port of `@indexyz/pi-autocompact`. A `/autocompact 300k` threshold is
 * kept in memory for the current session and model only; when the measured
 * request pressure crosses it, the plugin compacts an explicit balanced surface
 * range through the session's mounted compaction backend before the next
 * request. Nothing is written to configuration, the session log carries only
 * the backend's ordinary compaction records, and the model's real context-window
 * metadata is never modified.
 *
 * `compaction` is not a Host-plane service: the shipped Web bundle disables the
 * root row and lets each Agent preset mount its own isolated instance. This
 * plugin therefore mounts on the Host plane (so one row serves every preset) and
 * addresses the backend of the exact Agent at event time through
 * `agentPresets.serviceFor`, falling back to the Host plane for compositions (the
 * headless, ACP, and SDK bundles) that do mount it there.
 *
 * @module @indexyz/dsh-autocompact
 */
import z from "@deepseek-ai/schemastery";
import {
  CommandDefinitionId,
  type CommandInvocation,
  type CommandResult,
} from "@deepseek-ai/dsh-commands";
import type { Context } from "@deepseek-ai/cordis";
import type { Agent } from "@deepseek-ai/dsh-agent";
import type { AgentPresetRegistry } from "@deepseek-ai/dsh-agent-preset-registry";
import type { CompactionEngine } from "@deepseek-ai/dsh-compaction";
import type { Session, SessionSeq } from "@deepseek-ai/dsh-session";
import { needsCompaction, selectCompactableRange } from "./compaction.ts";
import {
  defaultLimits,
  modelKey,
  nativeAutoEnabled,
  nativePolicy,
  nativeRetainTokens,
  parseLimit,
  resolveLimit,
  supportsRegions,
  type Threshold,
  thresholdTokens,
  validateDefaultLimit,
  validateLimit,
} from "./settings.ts";

/** Plugin identity used by the Loader and by diagnostics. */
export const name = "autocompact";

/** Host-plane services this plugin needs before it can register its command and hook. */
export const inject = ["commands", "tokenMeter", "llm"];

/** A `.volatile()` Config field: the Loader parses it into a stable reference read with `get()`. */
export interface VolatileField<T> {
  get(): T | undefined;
}

/**
 * Row configuration as `apply` receives it.
 *
 * The two fields the Settings page writes are declared `.volatile()`, so the
 * Loader hands `apply` live references rather than plain values; a direct call
 * (tests, embedding) may still pass plain values.
 */
export interface AutocompactConfig {
  /** Optional global default thresholds keyed by exact `provider/model`. Never written by the command. */
  modelLimits?: Record<string, Threshold> | VolatileField<Record<string, Threshold>>;
  /**
   * Optional deployment-wide threshold applied to every model without its own
   * entry. Absent means those models keep the backend's automatic compaction.
   */
  defaultLimit?: Threshold | VolatileField<Threshold | undefined>;
  /** Recent-tail fallback budget used only when the backend publishes no retention policy. */
  retainTokens?: number;
  /** Master switch for the automatic pressure check. */
  enabled?: boolean | VolatileField<boolean>;
}

/** A token count or a percentage string; `settings.ts` holds the exact rules. */
const ThresholdSchema = z.union([z.natural(), z.string().pattern(/^\d+(\.\d+)?%$/)]);

/**
 * Validated row configuration; misconfiguration fails plugin load.
 *
 * `modelLimits`, `defaultLimit` and `enabled` are volatile because the Settings
 * page edits them through the Host settings service: that service only exposes
 * an entry whose schema declares a volatile field (`volatileForm`), and only
 * accepts writes to volatile paths. A volatile field is also what makes an edit
 * visible to the running plugin without a restart. `retainTokens` stays ordinary
 * configuration, editable from `cordis.patch.yml` only.
 */
export const Config = z.object({
  modelLimits: z.dict(ThresholdSchema).default({}).volatile(),
  defaultLimit: ThresholdSchema.volatile(),
  retainTokens: z.natural().default(20000),
  enabled: z.boolean().default(true).volatile(),
});

interface Target {
  readonly provider: string;
  readonly model: string;
}

/**
 * Read one Config field, whether the Loader handed over a volatile reference or
 * a plain value, and re-read it on every call so a live Settings write is
 * visible to the running plugin.
 *
 * @param field - the parsed field, a volatile reference, or `undefined`.
 * @param fallback - value used when the field is absent or its reference is empty.
 * @returns the current plain value.
 */
function liveValue<T>(field: T | VolatileField<T> | undefined, fallback: T): T {
  if (field === undefined) return fallback;
  if (typeof field === "object" && field !== null) {
    const reference = field as VolatileField<T>;
    if (typeof reference.get === "function") return reference.get() ?? fallback;
  }
  return field as T;
}

interface BlockedPressure {
  readonly key: string;
  readonly limit: number;
  readonly nodes: readonly SessionSeq[];
}

interface SessionState {
  readonly overrides: Map<string, Threshold | null>;
  readonly warned: Set<string>;
  blocked?: BlockedPressure;
}

interface RouteInfo {
  readonly target: Target;
  readonly key: string;
  readonly contextWindow: number | undefined;
  readonly retainTokens: number;
}

/** Resolve the exact routed route for one agent, mirroring the backend's own lookup. */
export function targetOf(agent: Agent): Target | undefined {
  const header = agent.session.requestHeader()?.config;
  if (header !== undefined && header.provider.length > 0 && header.model.length > 0) {
    return { provider: header.provider, model: header.model };
  }
  const options = agent.options;
  if (
    typeof options?.provider === "string" &&
    options.provider.length > 0 &&
    typeof options.model === "string" &&
    options.model.length > 0
  ) {
    return { provider: options.provider, model: options.model };
  }
  return undefined;
}

/**
 * Resolve the compaction backend serving one Agent.
 *
 * A preset-mounted backend is isolated to that Agent's preset realm, so the
 * Agent's own identity is the key for {@link AgentPresetRegistry.serviceFor}.
 * Compositions that mount a backend on the Host plane use the direct lookup.
 *
 * @param ctx - this plugin's Host-plane context.
 * @param agent - the Agent whose backend is requested.
 * @returns the backend, or `undefined` when this composition mounts none.
 */
export function backendFor(ctx: Context, agent: Agent): CompactionEngine | undefined {
  try {
    // No service, or a registry object without the method: there is no preset
    // backend. A throw from a torn-down scope is the same outcome, below.
    const presets: AgentPresetRegistry | undefined = ctx.get("agentPresets");
    const mounted = presets?.serviceFor?.(agent, "compaction");
    if (mounted !== undefined) return mounted;
  } catch {
    // A torn-down scope or an absent preset runtime leaves only the Host plane.
  }
  return ctx.get("compaction");
}

/**
 * Register the session-only `/autocompact` command and the automatic pressure
 * check for every Agent.
 *
 * @param ctx - Host-plane context carrying the command registry, the token meter, and the LLM registry.
 * @param config - validated row configuration; the Settings-editable fields arrive as live references.
 */
export function apply(ctx: Context, config: AutocompactConfig = {}): void {
  /** Current global defaults, re-read so a Settings write applies to the running plugin. */
  const limitsNow = (): Map<string, Threshold> =>
    defaultLimits({ modelLimits: liveValue(config.modelLimits, {}) });
  /**
   * Current deployment-wide threshold, re-read like the defaults above.
   * `undefined` means no default: uncovered models keep the backend's behavior.
   */
  const defaultLimitNow = (): Threshold | undefined =>
    validateDefaultLimit(liveValue<Threshold | undefined>(config.defaultLimit, undefined));
  const fallbackRetainTokens = liveValue(config.retainTokens, 20000);
  // Validate the configured defaults at load, where a bad row fails loudly,
  // instead of at the first measured step.
  limitsNow();
  defaultLimitNow();
  // Session-only state, keyed by the live Session object so a new, resumed, or
  // forked session starts clean and a detached session is collected.
  const sessions = new WeakMap<Session, SessionState>();

  const stateOf = (session: Session): SessionState => {
    let state = sessions.get(session);
    if (state === undefined) {
      state = { overrides: new Map(), warned: new Set() };
      sessions.set(session, state);
    }
    return state;
  };

  const sameSurface = (left: readonly SessionSeq[], right: readonly SessionSeq[]): boolean =>
    left.length === right.length && left.every((seq, index) => seq === right[index]);

  const pressureBlocked = (session: Session, key: string, limit: number): boolean => {
    const blocked = stateOf(session).blocked;
    return (
      blocked !== undefined &&
      blocked.key === key &&
      blocked.limit === limit &&
      sameSurface(blocked.nodes, session.surface.nodes)
    );
  };

  const blockPressure = (session: Session, key: string, limit: number): void => {
    stateOf(session).blocked = { key, limit, nodes: [...session.surface.nodes] };
  };

  const warnOnce = (session: Session, message: string): void => {
    const { warned } = stateOf(session);
    if (warned.has(message)) return;
    warned.add(message);
    ctx.logger.warn(`autocompact: ${message}`);
  };

  /** Resolve the exact route, its real window, and the backend's retained-tail budget. */
  const routeInfo = async (
    agent: Agent,
    backend: CompactionEngine,
    signal?: AbortSignal,
  ): Promise<RouteInfo | undefined> => {
    const target = targetOf(agent);
    if (target === undefined) return undefined;
    const info = await ctx.llm.resolveModelInfo(target.provider, target.model, signal);
    const contextWindow = info.context?.contextWindow;
    const reserved = agent.session.requestHeader()?.config.maxTokens ?? info.defaultMaxTokens ?? 0;
    return {
      target,
      key: modelKey(target.provider, target.model),
      contextWindow,
      retainTokens:
        contextWindow === undefined
          ? fallbackRetainTokens
          : nativeRetainTokens(
              nativePolicy(backend),
              target.provider,
              target.model,
              contextWindow,
              reserved,
              fallbackRetainTokens,
            ),
    };
  };

  /**
   * Compact an explicit balanced range once the session crosses its effective
   * threshold. Failures are contained: the turn continues untouched, exactly
   * like the backend's own automatic pressure path.
   */
  const checkPressure = async (agent: Agent, signal: AbortSignal): Promise<void> => {
    if (!liveValue(config.enabled, true) || signal.aborted) return;
    const target = targetOf(agent);
    if (target === undefined) return;
    const key = modelKey(target.provider, target.model);
    const threshold = resolveLimit(
      stateOf(agent.session).overrides,
      limitsNow(),
      key,
      defaultLimitNow(),
    );
    if (threshold === undefined) return;
    const backend = backendFor(ctx, agent);
    if (backend === undefined || !nativeAutoEnabled(backend)) return;
    let measurement = ctx.tokenMeter.measure(agent.session);
    // A token count needs no model lookup while the pressure is below it.
    if (typeof threshold === "number" && !needsCompaction(measurement, threshold)) return;
    if (!supportsRegions(backend)) {
      warnOnce(
        agent.session,
        "the mounted compaction backend does not support compactRegion; thresholds have no effect",
      );
      return;
    }
    const route = await routeInfo(agent, backend, signal);
    if (route === undefined || route.contextWindow === undefined) {
      warnOnce(
        agent.session,
        `no context capacity for ${key}; configure contextWindow on that adapter model`,
      );
      return;
    }
    if (signal.aborted) return;
    const limit = thresholdTokens(threshold, route.contextWindow);
    if (!needsCompaction(measurement, limit) || pressureBlocked(agent.session, key, limit)) return;
    validateLimit(limit, route.contextWindow, route.retainTokens);
    for (let attempt = 0; attempt < 2 && needsCompaction(measurement, limit); attempt += 1) {
      const before = [...agent.session.surface.nodes];
      const range = selectCompactableRange(agent.session, measurement, route.retainTokens);
      if (range === undefined) {
        blockPressure(agent.session, key, limit);
        return;
      }
      ctx.logger.info(
        `autocompact: compacting ${key} above ${limit.toLocaleString("en-US")} tokens (${measurement.totalTokens.toLocaleString("en-US")} measured)`,
      );
      try {
        await backend.compactRegion(range.start, range.end, agent, signal);
      } catch (error) {
        if (!signal.aborted) blockPressure(agent.session, key, limit);
        throw error;
      }
      const after = agent.session.surface.nodes;
      if (sameSurface(before, after)) {
        blockPressure(agent.session, key, limit);
        return;
      }
      measurement = ctx.tokenMeter.measure(agent.session);
    }
  };

  ctx.on("agent/pre-step", async ({ agent, signal }, next) => {
    try {
      await checkPressure(agent, signal);
    } catch (error) {
      if (!signal.aborted) {
        warnOnce(
          agent.session,
          `compaction failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return next();
  });

  const handler = async (invocation: CommandInvocation): Promise<CommandResult> => {
    const { agent, rawInput, signal } = invocation;
    try {
      const target = targetOf(agent);
      if (target === undefined) return { kind: "error", text: "No model selected" };
      const key = modelKey(target.provider, target.model);
      const backend = backendFor(ctx, agent);
      if (backend === undefined) {
        return { kind: "error", text: `No compaction backend is mounted for ${key}` };
      }
      if (!supportsRegions(backend)) {
        return {
          kind: "error",
          text: "Autocompact requires a compaction backend that supports compactRegion",
        };
      }
      const nativeOff = !nativeAutoEnabled(backend);
      const route = await routeInfo(agent, backend, signal);
      if (route === undefined || route.contextWindow === undefined) {
        return {
          kind: "error",
          text: `No context capacity for ${key}; configure contextWindow on that adapter model`,
        };
      }
      const input = rawInput.trim().toLowerCase();
      const state = stateOf(agent.session).overrides;
      if (input === "off") state.set(key, null);
      else if (input === "default") state.delete(key);
      else if (input) {
        const limit = parseLimit(input);
        validateLimit(
          thresholdTokens(limit, route.contextWindow),
          route.contextWindow,
          route.retainTokens,
        );
        if (nativeOff) {
          return {
            kind: "error",
            text: "Automatic compaction is disabled by the compaction backend. Enable it before setting a threshold.",
          };
        }
        state.set(key, limit);
      }
      const defaults = limitsNow();
      const limit = resolveLimit(state, defaults, key, defaultLimitNow());
      // Name the layer the effective threshold came from: the session, an exact
      // `provider/model` default, or the deployment-wide fallback.
      const source = state.has(key)
        ? "session"
        : defaults.has(key)
          ? "global default"
          : "deployment default";
      const share = typeof limit === "string" ? `, ${limit} of the context window` : "";
      const threshold =
        limit === undefined
          ? "backend default compaction (no plugin threshold)"
          : `autocompact above ${thresholdTokens(limit, route.contextWindow).toLocaleString("en-US")} tokens${share} (${source})`;
      return {
        kind: "success",
        text: `${key}: ${threshold}. Native automatic compaction: ${nativeOff ? "disabled" : "enabled"}. No configuration written.`,
      };
    } catch (error) {
      return { kind: "error", text: error instanceof Error ? error.message : String(error) };
    }
  };

  ctx.effect(
    () =>
      ctx.commands.register({
        definitionId: CommandDefinitionId("@indexyz/dsh-autocompact"),
        name: "autocompact",
        description:
          "Session-only per-model compaction threshold: /autocompact [300k | 80% | off | default]",
        input: { hint: "300k | 80% | off | default" },
        handler,
      }),
    "dsh-autocompact command",
  );
}
