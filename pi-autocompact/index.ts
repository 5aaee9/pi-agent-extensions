import { join } from "node:path";
import {
  CONFIG_DIR_NAME,
  compact,
  estimateTokens,
  generateSummaryWithUsage,
  getAgentDir,
  VERSION,
  type BoundaryState,
  type ExtensionAPI,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import {
  defaultLimits,
  effectiveCompaction,
  effectiveLimit,
  formatCount,
  parseAutocompactCommand,
  readSettings,
  resolveLimit,
  saveLimit,
  summaryChoice,
  unusableReason,
  validateLimit,
  type LimitValue,
  type SummaryChoice,
} from "./settings.ts";

const [major = 0, minor = 0, patch = 0] = /^\d+\.\d+\.\d+$/.test(VERSION)
  ? VERSION.split(".").map(Number)
  : [];
const SUPPORTED = major > 0 || minor > 87 || (minor === 87 && patch >= 1);

const errMsg = (error: unknown) => (error instanceof Error ? error.message : String(error));
const userSettings = () => join(getAgentDir(), "settings.json");

/** Work on the boundary's projected context, not raw history: context edits,
 * earlier summaries and other extensions' proposed entries must be respected.
 * Never leave tool results without their assistant tool call. */
export function planCompaction(context: BoundaryState["context"], keepRecentTokens: number) {
  const entries = context.contextEntries;
  let recentTokens = 0;
  let cut = -1;
  for (let i = entries.length - 1; i >= 0; i--) {
    const { messages } = entries[i];
    if (messages.length === 0) continue;
    for (const message of messages) recentTokens += estimateTokens(message);
    if (messages[0].role === "user" || messages[0].role === "assistant") cut = i;
    if (recentTokens >= keepRecentTokens && cut >= 0) break;
  }
  // A small session or one indivisible oversized message cannot safely retain
  // recent content and shrink. Leave it to native overflow/manual compaction.
  if (cut <= 0) return undefined;
  const messages: BoundaryState["context"]["contextMessages"] = [];
  for (let i = 0; i < cut; i++) {
    for (const message of entries[i].messages) messages.push(message);
  }
  return messages.length > 0
    ? { firstKeptEntryId: entries[cut].sourceEntry.id, messages }
    : undefined;
}

export default function piAutocompact(pi: ExtensionAPI) {
  // Session overrides are not stored in the transcript. null explicitly
  // suppresses a global plugin default for this model until the session ends.
  // Only `/autocompact <threshold> --save*` writes user settings.
  const overrides = new Map<string, LimitValue | null>();
  let defaults = defaultLimits({});
  let summaryBy: SummaryChoice = {};
  let active: AbortController | undefined;
  let shutdown = false;
  let generation = 0;
  let attemptedThisTurn = false;

  const isStale = (gen: number, ...signals: Array<AbortSignal | undefined>): boolean =>
    shutdown || gen !== generation || signals.some((signal) => signal?.aborted);

  const clearState = () => {
    overrides.clear();
    defaults.models.clear();
    defaults.providers.clear();
    defaults.global = undefined;
    summaryBy = {};
  };

  const summaryLabel = (): string =>
    [
      summaryBy.model && `${summaryBy.model.provider}/${summaryBy.model.id}`,
      summaryBy.thinkingLevel && `thinking ${summaryBy.thinkingLevel}`,
    ]
      .filter(Boolean)
      .join(", ");

  type Model = NonNullable<ExtensionContext["model"]>;
  type Summarize<T> = (model: Model, level: ExtensionContext["thinkingLevel"]) => Promise<T>;

  /** Summarize as configured. Undefined, after a warning if it failed, means the
   * session's own model and thinking level should write the summary. */
  const summarizeAsConfigured = async <T>(
    ctx: ExtensionContext,
    signal: AbortSignal,
    summarize: Summarize<T>,
  ): Promise<T | undefined> => {
    if (shutdown || signal.aborted) return undefined;
    const { model: ref, thinkingLevel } = summaryBy;
    if (!ref && !thinkingLevel) return undefined;
    const gen = generation;
    const label = summaryLabel();
    try {
      const model = ref ? ctx.modelRegistry.find(ref.provider, ref.id) : ctx.model;
      if (!model) throw new Error("model not found");
      return await summarize(model, thinkingLevel ?? ctx.thinkingLevel);
    } catch (error) {
      if (!isStale(gen, signal)) {
        ctx.ui.notify(
          `Compaction summary with ${label} failed: ${errMsg(error)}. Using the session model.`,
          "warning",
        );
      }
      return undefined;
    }
  };

  const streamFor =
    (ctx: ExtensionContext): NonNullable<Parameters<typeof generateSummaryWithUsage>[9]> =>
    (model, transcript, options) =>
      ctx.modelRegistry.streamSimple(model, transcript, options);

  const limitOf = (model: NonNullable<ExtensionContext["model"]>, key: string) =>
    overrides.size === 0 &&
    defaults.models.size === 0 &&
    defaults.providers.size === 0 &&
    defaults.global === undefined
      ? undefined
      : effectiveLimit(
          {
            session: overrides.get(key),
            model: defaults.models.get(key),
            provider: defaults.providers.get(model.provider),
            global: defaults.global,
          },
          model.contextWindow,
        );

  const sourceLabel = (provider: string, key: string, source: string): string => {
    const level = (v: LimitValue | undefined) =>
      !v
        ? ""
        : v.kind === "tokens"
          ? ` ${formatCount(v.tokens)} tokens`
          : ` ${v.percent}% of the context window`;
    if (source === "session") return "session override";
    if (source === "model") return `saved model limit${level(defaults.models.get(key))}`;
    if (source === "provider") {
      return `provider cap${level(defaults.providers.get(provider))} for ${provider}`;
    }
    return source === "global" ? `global cap${level(defaults.global)}` : "context window";
  };

  const nativeSettings = async (ctx: ExtensionContext, key: string) => {
    const [global, project] = await Promise.all([
      readSettings(userSettings()),
      ctx.isProjectTrusted()
        ? readSettings(join(ctx.cwd, CONFIG_DIR_NAME, "settings.json"))
        : undefined,
    ]);
    return effectiveCompaction(global, project ?? {}, key);
  };

  pi.registerCommand("autocompact", {
    description:
      "Compaction threshold: /autocompact [300k | 80% | off | default] [--save | --save-provider | --save-global]",
    handler: async (args, ctx) => {
      const gen = generation;
      try {
        if (!SUPPORTED) throw new Error("pi-autocompact requires Pi 0.87.1 or newer");
        await ctx.waitForIdle();
        if (isStale(gen)) return;
        const model = ctx.model;
        if (!model) throw new Error("No model selected");
        const key = `${model.provider}/${model.id}`;
        const parsed = parseAutocompactCommand(args);
        const settings = await nativeSettings(ctx, key);
        if (isStale(gen)) return;
        let persistence = "No settings written.";
        if (parsed.kind === "off") overrides.set(key, null);
        else if (parsed.kind === "default") overrides.delete(key);
        else if (parsed.kind === "limit") {
          const capOnly = parsed.save === "provider" || parsed.save === "global";
          // A threshold for this model must be usable as given; a provider or
          // global cap also serves models with other windows.
          if (!capOnly) {
            validateLimit(
              resolveLimit(parsed.value, model.contextWindow),
              model.contextWindow,
              settings.keepRecentTokens,
            );
          }
          if (!settings.enabled) {
            throw new Error("Automatic compaction is disabled. Enable it via /settings first.");
          }
          if (parsed.save === "model") {
            await saveLimit(userSettings(), { target: "model", key }, parsed.value);
            if (isStale(gen)) return;
            defaults.models.set(key, parsed.value);
            persistence = "Saved as the default for this model.";
          } else if (parsed.save === "provider") {
            await saveLimit(
              userSettings(),
              { target: "provider", provider: model.provider },
              parsed.value,
            );
            if (isStale(gen)) return;
            defaults.providers.set(model.provider, parsed.value);
            persistence = `Saved as the cap for provider ${model.provider}.`;
          } else if (parsed.save === "global") {
            await saveLimit(userSettings(), { target: "global" }, parsed.value);
            if (isStale(gen)) return;
            defaults.global = parsed.value;
            persistence = "Saved as the global cap.";
          }
          if (!capOnly) overrides.set(key, parsed.value);
        }
        const limit = limitOf(model, key);
        const reason =
          limit && unusableReason(limit.tokens, model.contextWindow, settings.keepRecentTokens);
        const threshold = limit
          ? `autocompact above ${formatCount(limit.tokens)} tokens (${sourceLabel(model.provider, key, limit.source)})${reason ? `; not used: ${reason}` : ""}`
          : overrides.get(key) === null
            ? "Pi default compaction (plugin thresholds off in this session)"
            : "Pi default compaction (no plugin threshold)";
        ctx.ui.notify(
          `${key}: ${threshold}. Native automatic compaction: ${settings.enabled ? "enabled" : "disabled"}. ${summaryLabel() && `Summaries: ${summaryLabel()}. `}${persistence}`,
          "info",
        );
      } catch (error) {
        if (!isStale(gen)) {
          ctx.ui.notify(errMsg(error), "error");
        }
      }
    },
  });

  if (!SUPPORTED) return;

  const overLimit = (ctx: ExtensionContext) => {
    const model = ctx.model;
    if (!model) return undefined;
    const key = `${model.provider}/${model.id}`;
    const limit = limitOf(model, key)?.tokens;
    if (limit === undefined) return undefined;
    const tokens = ctx.getContextUsage()?.tokens;
    return tokens != null && tokens > limit ? { model, key, limit } : undefined;
  };

  // A cap can be unusable for this model (for example a small percentage of
  // a small window). Leave it to native compaction without a warning.
  const loadUsable = async (ctx: ExtensionContext, key: string, limit: number, window: number) => {
    const s = await nativeSettings(ctx, key);
    return s.enabled && limit > s.keepRecentTokens && limit < window ? s : undefined;
  };

  pi.on("session_start", async (_event, ctx) => {
    const gen = ++generation;
    shutdown = false;
    attemptedThisTurn = false;
    active?.abort();
    active = undefined;
    clearState();
    try {
      const settings = await readSettings(userSettings());
      if (isStale(gen)) return;
      defaults = defaultLimits(settings);
      summaryBy = summaryChoice(settings);
    } catch (error) {
      if (!isStale(gen)) {
        ctx.ui.notify(`Autocompact settings: ${errMsg(error)}`, "error");
      }
    }
  });

  pi.on("session_shutdown", () => {
    generation++;
    shutdown = true;
    active?.abort();
    active = undefined;
    clearState();
  });

  // Metadata committed after turn_end can move the leaf before agent_before_settle.
  pi.on("turn_start", () => {
    attemptedThisTurn = false;
  });

  // Use Pi's actionable boundaries, rather than ctx.compact() inside turn_end
  // (manual compaction aborts the run). Returning a compaction draft preserves
  // the ordinary tool/follow-up continuation without injecting a user prompt.
  const checkBoundary = async (event: BoundaryState, ctx: ExtensionContext) => {
    // A failed or aborted turn would pay for a summary, possibly from a failing
    // provider. Skipping consumes no attempt, so the next completed turn compacts.
    if (event.outcome !== "completed" || attemptedThisTurn) return;
    if (shutdown || active || ctx.signal?.aborted) return;
    const target = overLimit(ctx);
    if (!target) return;
    attemptedThisTurn = true;
    const gen = generation;
    const controller = new AbortController();
    active = controller;
    let statusSet = false;
    try {
      const settings = await loadUsable(ctx, target.key, target.limit, target.model.contextWindow);
      if (isStale(gen, controller.signal, ctx.signal)) return;
      const plan = settings && planCompaction(event.context, settings.keepRecentTokens);
      if (!settings || !plan) return;
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(180_000),
        ...(ctx.signal ? [ctx.signal] : []),
      ]);
      ctx.ui.setStatus("autocompact", `Compacting above ${formatCount(target.limit)} tokens…`);
      statusSet = true;
      const summarize: Summarize<Awaited<ReturnType<typeof generateSummaryWithUsage>>> = (
        model,
        level,
      ) =>
        generateSummaryWithUsage(
          plan.messages,
          model,
          settings.reserveTokens,
          undefined,
          undefined,
          signal,
          undefined,
          undefined,
          level,
          streamFor(ctx),
        );
      let summary = await summarizeAsConfigured(ctx, signal, summarize);
      signal.throwIfAborted();
      if (isStale(gen, signal)) return;
      summary ??= await summarize(target.model, ctx.thinkingLevel);
      if (isStale(gen, signal)) return;
      return {
        entries: [
          ...event.entries,
          {
            type: "compaction" as const,
            summary: summary.text,
            firstKeptEntryId: plan.firstKeptEntryId,
            usage: summary.usage,
            details: { source: "pi-autocompact" },
          },
        ],
      };
    } catch (error) {
      if (!isStale(gen, controller.signal, ctx.signal)) {
        ctx.ui.notify(`Autocompact failed: ${errMsg(error)}`, "warning");
      }
    } finally {
      if (active === controller) active = undefined;
      if (statusSet && !isStale(gen)) ctx.ui.setStatus("autocompact", undefined);
    }
  };
  pi.on("turn_end", checkBoundary);
  pi.on("agent_before_settle", checkBoundary);

  // Every compaction Pi runs itself: /compact, its own threshold, overflow
  // recovery, other extensions' ctx.compact(), and the idle input path below.
  pi.on("session_before_compact", async ({ preparation, customInstructions, signal }, ctx) => {
    if (shutdown || signal.aborted) return;
    const gen = generation;
    const compaction = await summarizeAsConfigured(ctx, signal, (model, level) =>
      compact(
        preparation,
        model,
        undefined,
        undefined,
        customInstructions,
        signal,
        level,
        streamFor(ctx),
      ),
    );
    if (isStale(gen, signal)) return;
    return compaction && { compaction };
  });

  // Idle input can also compact before a large existing session's next prompt.
  // This path uses native compaction, including session_before_compact hooks.
  pi.on("input", async (_event, ctx) => {
    if (shutdown || !ctx.isIdle() || active) return;
    const target = overLimit(ctx);
    if (!target) return;
    const gen = generation;
    const controller = new AbortController();
    active = controller;
    try {
      const settings = await loadUsable(ctx, target.key, target.limit, target.model.contextWindow);
      if (!settings || isStale(gen, controller.signal, ctx.signal) || !ctx.isIdle()) return;
      const current = overLimit(ctx);
      if (!current || current.key !== target.key || current.limit !== target.limit) return;
      await new Promise<void>((resolve, reject) =>
        ctx.compact({ onComplete: () => resolve(), onError: reject }),
      );
    } catch (error) {
      if (!isStale(gen, controller.signal, ctx.signal)) {
        ctx.ui.notify(`Autocompact failed: ${errMsg(error)}`, "warning");
      }
    } finally {
      if (active === controller) active = undefined;
    }
  });
}
