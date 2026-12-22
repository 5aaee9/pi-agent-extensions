import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  getAgentDir,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";

type Settings = Record<string, unknown>;

const STATUS_KEY = "idle-compression";
const SETTINGS_KEY = "piIdleCompression";
const DEFAULT_IDLE_MINUTES = 50;
/** Pi's default `keepRecentTokens`: a smaller context has nothing to summarize. */
const DEFAULT_MIN_CONTEXT_TOKENS = 20_000;
const MS_PER_MINUTE = 60_000;
/** setTimeout clamps delays above 2^31 - 1 ms to 1 ms; keep every idle time below it. */
export const MAX_IDLE_MINUTES = Math.floor((2 ** 31 - 1) / MS_PER_MINUTE);

/** Minutes without input, or `"cache"` for the model's own prompt cache lifetime. */
type IdleMinutes = number | "cache";
type Model = NonNullable<ExtensionContext["model"]>;

interface IdleSettings {
  readonly enabled: boolean;
  readonly idleMinutes: IdleMinutes;
  readonly minContextTokens: number;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function object(value: unknown, label: string): Settings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Settings;
}

/** Resolve each field from the model entry, then the provider entry, then the
 * top level, then the defaults. Every layer present is validated, even when a
 * more specific one wins, so a typo never hides until the model changes. */
export function resolveIdleSettings(
  settings: Settings,
  provider: string,
  modelId: string,
): IdleSettings {
  const rawTop = settings[SETTINGS_KEY];
  const top = rawTop === undefined ? {} : object(rawTop, SETTINGS_KEY);
  let enabled: boolean | undefined;
  let idleMinutes: IdleMinutes | undefined;
  let minContextTokens: number | undefined;
  const applyLayer = (raw: unknown, label: string): void => {
    const layer = object(raw, label);
    if (layer.enabled !== undefined) {
      if (typeof layer.enabled !== "boolean") {
        throw new Error(`${label}.enabled must be true or false`);
      }
      enabled ??= layer.enabled;
    }
    if (layer.idleMinutes === "cache") {
      idleMinutes ??= "cache";
    } else if (layer.idleMinutes !== undefined) {
      if (
        typeof layer.idleMinutes !== "number" ||
        !Number.isFinite(layer.idleMinutes) ||
        layer.idleMinutes <= 0 ||
        layer.idleMinutes > MAX_IDLE_MINUTES
      ) {
        throw new Error(
          `${label}.idleMinutes must be "cache" or a number of minutes greater than 0 and at most ${MAX_IDLE_MINUTES}`,
        );
      }
      idleMinutes ??= layer.idleMinutes;
    }
    if (layer.minContextTokens !== undefined) {
      const tokens = layer.minContextTokens;
      if (typeof tokens !== "number" || !Number.isSafeInteger(tokens) || tokens < 0) {
        throw new Error(`${label}.minContextTokens must be a whole number of tokens, 0 or more`);
      }
      minContextTokens ??= tokens;
    }
  };
  const applyChild = (field: "models" | "providers", key: string): void => {
    const map = object(top[field], `${SETTINGS_KEY}.${field}`);
    if (Object.hasOwn(map, key) && map[key] !== undefined) {
      applyLayer(map[key], `${SETTINGS_KEY}.${field}["${key}"]`);
    }
  };
  if (top.models !== undefined) applyChild("models", `${provider}/${modelId}`);
  if (top.providers !== undefined) applyChild("providers", provider);
  applyLayer(top, SETTINGS_KEY);
  return {
    enabled: enabled ?? true,
    idleMinutes: idleMinutes ?? DEFAULT_IDLE_MINUTES,
    minContextTokens: minContextTokens ?? DEFAULT_MIN_CONTEXT_TOKENS,
  };
}

/** How long the model keeps a prompt cached at the retention Pi requests, if declared. */
function cacheLifetimeMs(model: Model): number | undefined {
  const tier = process.env.PI_CACHE_RETENTION === "long" ? "long" : "short";
  const seconds = model.promptCache?.[tier];
  if (!seconds || seconds <= 0) return undefined;
  return Math.min(seconds * 1000, MAX_IDLE_MINUTES * MS_PER_MINUTE);
}

function idleMsFor(settings: IdleSettings, model: Model): number {
  return settings.idleMinutes === "cache"
    ? (cacheLifetimeMs(model) ?? DEFAULT_IDLE_MINUTES * MS_PER_MINUTE)
    : settings.idleMinutes * MS_PER_MINUTE;
}

/** When the cache was last used: the idle start, or Pi's latest cache refresh since then. */
function cacheUsedAt(sm: ExtensionContext["sessionManager"], since: number): number {
  let entry = sm.getLeafEntry();
  while (entry) {
    const at = Date.parse(entry.timestamp);
    if (at <= since) break;
    if (entry.type === "usage" && entry.kind === "cache_warm") return at;
    entry = entry.parentId ? sm.getEntry(entry.parentId) : undefined;
  }
  return since;
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  if (total >= 3600) return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
  if (total >= 60) {
    const sec = total % 60;
    return sec > 0 ? `${Math.floor(total / 60)}m ${sec}s` : `${Math.floor(total / 60)}m`;
  }
  return `${total}s`;
}

async function readIdleSettings(model: Model): Promise<IdleSettings> {
  const path = join(getAgentDir(), "settings.json");
  let settings: Settings;
  try {
    settings = object(JSON.parse(await readFile(path, "utf8")), path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") settings = {};
    else throw error;
  }
  return resolveIdleSettings(settings, model.provider, model.id);
}

/** True when the active branch has an assistant reply and does not already end in a compaction. */
function hasRepliedUncompacted(sm: ExtensionContext["sessionManager"]): boolean {
  let entry = sm.getLeafEntry();
  if (!entry || entry.type === "compaction") return false;
  for (; entry; entry = entry.parentId ? sm.getEntry(entry.parentId) : undefined) {
    if (entry.type === "message" && entry.message.role === "assistant") return true;
  }
  return false;
}

export default function piIdleCompression(pi: ExtensionAPI): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** When the current idle period began; undefined while Pi is working or the
   * period already ended (input, a run, a compaction, or our own expiry). */
  let idleSince: number | undefined;
  let deadline: number | undefined;
  /** The settings the current countdown was armed with. */
  let armedWith: { readonly settings: IdleSettings; readonly idleMs: number } | undefined;
  // Bumped by every arm and cancel so a settings read that finishes late
  // never arms a timer for a period that has already ended.
  let generation = 0;
  let shutdown = false;

  const clearTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    deadline = undefined;
    armedWith = undefined;
  };

  const cancel = (): void => {
    generation++;
    clearTimer();
    idleSince = undefined;
  };

  const loadSettings = async (ctx: ExtensionContext, model: Model, armed?: number) => {
    try {
      return await readIdleSettings(model);
    } catch (error) {
      if (!shutdown && (armed === undefined || armed === generation)) {
        ctx.ui.notify(`Idle compression settings: ${message(error)}`, "error");
      }
      return undefined;
    }
  };

  /** When the countdown ends, counting cache refreshes Pi made since it was armed. */
  const dueAt = (
    ctx: ExtensionContext,
    since: number,
    { settings, idleMs }: NonNullable<typeof armedWith>,
  ): number =>
    (settings.idleMinutes === "cache" ? cacheUsedAt(ctx.sessionManager, since) : since) + idleMs;

  const fire = (ctx: ExtensionContext, armed: number): void => {
    if (armed !== generation || shutdown || idleSince === undefined || !armedWith) return;
    const { minContextTokens } = armedWith.settings;
    const due = dueAt(ctx, idleSince, armedWith);
    // Pi kept the cache warm meanwhile, so wait for the refreshed lifetime too.
    if (deadline !== undefined && due > deadline) return schedule(ctx, armed, due);
    const idle = formatDuration(due - idleSince);
    clearTimer();
    // One compaction per idle period: the next one starts at the next settle.
    idleSince = undefined;
    // ctx.compact() aborts a running agent first; idle compaction must never
    // interrupt work or race a queued prompt.
    if (!ctx.isIdle() || ctx.hasPendingMessages()) return;
    if (ctx.sessionManager.getLeafEntry()?.type === "compaction") return;
    // Pi reports a compacted context as unmeasured until the next reply.
    const usage = ctx.getContextUsage();
    if (usage && (usage.tokens === null || usage.tokens < minContextTokens)) return;
    ctx.ui.notify(`Idle for ${idle}: compacting context…`, "info");
    ctx.ui.setStatus(STATUS_KEY, "Idle compaction…");
    const finish = (text: string, type: "info" | "warning"): void => {
      if (shutdown) return;
      try {
        ctx.ui.setStatus(STATUS_KEY, undefined);
        ctx.ui.notify(text, type);
      } catch (error) {
        console.warn(`[idle-compression] ${text} (not shown: ${message(error)})`);
      }
    };
    ctx.compact({
      onComplete: () => finish(`Idle compaction completed after ${idle} without input.`, "info"),
      onError: (error) => finish(`Idle compaction failed: ${error.message}`, "warning"),
    });
  };

  const schedule = (ctx: ExtensionContext, armed: number, at: number): void => {
    deadline = at;
    timer = setTimeout(
      () => {
        try {
          fire(ctx, armed);
        } catch (error) {
          // A timer callback has no caller to report to; a throw here would be an
          // uncaught exception. The usual cause is a context made stale by a
          // runtime torn down without session_shutdown.
          console.warn(`[idle-compression] Idle compaction skipped: ${message(error)}`);
        }
      },
      Math.max(0, at - Date.now()),
    );
    // A pending idle timer must never keep print or RPC mode from exiting.
    timer.unref();
  };

  const arm = async (ctx: ExtensionContext, since: number): Promise<void> => {
    const armed = ++generation;
    clearTimer();
    idleSince = since;
    if (!ctx.model) return;
    const { model } = ctx;
    const settings = await loadSettings(ctx, model, armed);
    if (!settings || armed !== generation || shutdown || !settings.enabled) return;
    armedWith = { settings, idleMs: idleMsFor(settings, model) };
    schedule(ctx, armed, dueAt(ctx, since, armedWith));
  };

  pi.on("session_start", (_event, ctx) => {
    shutdown = false;
    cancel();
    // A resumed or reloaded conversation is idle too; its idle time starts now,
    // so opening an old session never compacts before the user can type.
    if (hasRepliedUncompacted(ctx.sessionManager)) return arm(ctx, Date.now());
  });

  pi.on("session_shutdown", () => {
    shutdown = true;
    cancel();
  });

  pi.on("agent_settled", (_event, ctx) => arm(ctx, Date.now()));
  pi.on("agent_start", cancel);
  pi.on("input", cancel);
  pi.on("session_before_compact", cancel);
  pi.on("session_compact", cancel);
  // An earlier hook can cancel before ours runs; preparation can also fail
  // before session_before_compact. Either outcome ends the old idle period.
  pi.on("session_compact_failed", cancel);
  pi.on("model_select", (_event, ctx) => {
    // Keep the original idle start; only the effective idle time changes.
    if (idleSince !== undefined) return arm(ctx, idleSince);
  });

  pi.registerCommand("idle-compression", {
    description: "Show idle compaction settings and the time left before it runs",
    handler: async (_args, ctx) => {
      const model = ctx.model;
      if (!model) {
        ctx.ui.notify("Idle compression: no model selected.", "warning");
        return;
      }
      const settings = await loadSettings(ctx, model);
      if (!settings) return;
      const key = `${model.provider}/${model.id}`;
      const describe = (from: IdleSettings, idleMs: number): string => {
        if (!from.enabled) return "idle compression disabled.";
        const wait = `compact after ${formatDuration(idleMs)} idle`;
        if (from.idleMinutes !== "cache") return `${wait}.`;
        return cacheLifetimeMs(model) === undefined
          ? `${wait} (the model declares no prompt cache lifetime).`
          : `${wait}, counted from the last use of the prompt cache.`;
      };
      const configured = describe(settings, idleMsFor(settings, model));
      if (idleSince === undefined || !armedWith) {
        ctx.ui.notify(
          `${key}: ${configured}${settings.enabled ? " No idle period armed." : ""}`,
          "info",
        );
        return;
      }
      const current = describe(armedWith.settings, armedWith.idleMs);
      const next = current === configured ? "" : ` Next idle period: ${configured}`;
      const left = formatDuration(dueAt(ctx, idleSince, armedWith) - Date.now());
      const { minContextTokens } = armedWith.settings;
      const tokens = ctx.getContextUsage()?.tokens;
      const outcome =
        tokens != null && tokens < minContextTokens
          ? `Will not compact: the context has ${tokens} tokens, under minContextTokens (${minContextTokens}).`
          : `Compacts in ${left} without input.`;
      ctx.ui.notify(`${key}: ${current} ${outcome}${next}`, "info");
    },
  });
}
