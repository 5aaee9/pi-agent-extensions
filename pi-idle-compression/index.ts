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
const MS_PER_MINUTE = 60_000;
/** setTimeout clamps delays above 2^31 - 1 ms to 1 ms; keep every idle time below it. */
export const MAX_IDLE_MINUTES = Math.floor((2 ** 31 - 1) / MS_PER_MINUTE);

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
export function resolveIdleSettings(settings: Settings, provider: string, modelId: string) {
  const rawTop = settings[SETTINGS_KEY];
  if (rawTop === undefined) return { enabled: true, idleMinutes: DEFAULT_IDLE_MINUTES };
  const top = object(rawTop, SETTINGS_KEY);
  let enabled: boolean | undefined;
  let idleMinutes: number | undefined;
  const applyLayer = (raw: unknown, label: string): void => {
    const layer = object(raw, label);
    if (layer.enabled !== undefined) {
      if (typeof layer.enabled !== "boolean") {
        throw new Error(`${label}.enabled must be true or false`);
      }
      enabled ??= layer.enabled;
    }
    if (layer.idleMinutes !== undefined) {
      if (
        typeof layer.idleMinutes !== "number" ||
        !Number.isFinite(layer.idleMinutes) ||
        layer.idleMinutes <= 0 ||
        layer.idleMinutes > MAX_IDLE_MINUTES
      ) {
        throw new Error(
          `${label}.idleMinutes must be a number of minutes greater than 0 and at most ${MAX_IDLE_MINUTES}`,
        );
      }
      idleMinutes ??= layer.idleMinutes;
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
  return { enabled: enabled ?? true, idleMinutes: idleMinutes ?? DEFAULT_IDLE_MINUTES };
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

async function readIdleSettings(model: NonNullable<ExtensionContext["model"]>) {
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
  // Bumped by every arm and cancel so a settings read that finishes late
  // never arms a timer for a period that has already ended.
  let generation = 0;
  let shutdown = false;

  const clearTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    deadline = undefined;
  };

  const cancel = (): void => {
    generation++;
    clearTimer();
    idleSince = undefined;
  };

  const loadSettings = async (
    ctx: ExtensionContext,
    model: NonNullable<ExtensionContext["model"]>,
    armed?: number,
  ) => {
    try {
      return await readIdleSettings(model);
    } catch (error) {
      if (!shutdown && (armed === undefined || armed === generation)) {
        ctx.ui.notify(`Idle compression settings: ${message(error)}`, "error");
      }
      return undefined;
    }
  };

  const fire = (ctx: ExtensionContext, armed: number, idleMs: number): void => {
    timer = undefined;
    deadline = undefined;
    if (armed !== generation || shutdown) return;
    // One compaction per idle period: the next one starts at the next settle.
    idleSince = undefined;
    // ctx.compact() aborts a running agent first; idle compaction must never
    // interrupt work or race a queued prompt.
    if (!ctx.isIdle() || ctx.hasPendingMessages()) return;
    if (ctx.sessionManager.getLeafEntry()?.type === "compaction") return;
    // Pi reports a compacted context as unmeasured until the next reply.
    if (ctx.getContextUsage()?.tokens === null) return;
    const idle = formatDuration(idleMs);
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

  const arm = async (ctx: ExtensionContext, since: number): Promise<void> => {
    const armed = ++generation;
    clearTimer();
    idleSince = since;
    if (!ctx.model) return;
    const settings = await loadSettings(ctx, ctx.model, armed);
    if (!settings || armed !== generation || shutdown || !settings.enabled) return;
    const idleMs = settings.idleMinutes * MS_PER_MINUTE;
    const at = since + idleMs;
    deadline = at;
    timer = setTimeout(
      () => {
        try {
          fire(ctx, armed, idleMs);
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
      const configuredMs = settings.idleMinutes * MS_PER_MINUTE;
      const configured = settings.enabled
        ? `compact after ${formatDuration(configuredMs)} idle.`
        : "idle compression disabled.";
      if (deadline === undefined || idleSince === undefined) {
        ctx.ui.notify(
          `${key}: ${configured}${settings.enabled ? " No idle period armed." : ""}`,
          "info",
        );
        return;
      }
      const next =
        settings.enabled && deadline === idleSince + configuredMs
          ? ""
          : ` Next idle period: ${configured}`;
      ctx.ui.notify(
        `${key}: compact after ${formatDuration(deadline - idleSince)} idle. Compacts in ${formatDuration(deadline - Date.now())} without input.${next}`,
        "info",
      );
    },
  });
}
