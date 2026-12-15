import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";

import type { ExtensionContext, ReadonlyFooterDataProvider } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

import type { createPersistentMode } from "./persistent.ts";
import { quotaByProvider, relaysByProvider } from "./types.ts";
import type {
  BillingRefreshResult,
  QuotaInfo,
  QuotaRefreshResult,
  RateLimit,
  RelayConfig,
  RequestModes,
} from "./types.ts";
import { asRecord, sanitizeDisplayString, toNonNegativeNumber } from "./util.ts";

const USAGE_FOOTER_KEY = "sub2api-usage";
const FOOTER_WS = /[\r\n\t ]+/g;
const PREFERRED_WINDOWS = ["5h", "daily", "weekly"] as const;
const WINDOW_NORMALIZE: Record<string, string> = {
  "1d": "daily",
  day: "daily",
  daily: "daily",
  "7d": "weekly",
  week: "weekly",
  weekly: "weekly",
  "30d": "monthly",
  month: "monthly",
  monthly: "monthly",
};
const WINDOW_SHORT: Record<string, string> = { daily: "d", weekly: "w", monthly: "m" };

type FooterTheme = ExtensionContext["ui"]["theme"];
type UsageFooterColor = "accent" | "dim";

interface UsageFooterLine {
  text: string;
  color: UsageFooterColor;
}

let cachedCwdInput: string | undefined;
let cachedHomeInput: string | undefined;
let cachedFormattedCwd = "";

function normalizeWindowLabel(window: string) {
  const value = window.toLowerCase();
  return WINDOW_NORMALIZE[value] ?? (value || "default");
}

function formatCompactTokens(value: number) {
  if (value < 1_000) return value.toLocaleString();
  const [scaled, suffix] = value < 1_000_000 ? [value / 1_000, "k"] : [value / 1_000_000, "m"];
  const text = scaled.toFixed(1);
  return `${text.endsWith(".0") ? text.slice(0, -2) : text}${suffix}`;
}

function formatQuotaStatus(provider: string, info: QuotaInfo) {
  let source = info.subscriptionLimits;
  if (!source.length) {
    const byLabel = new Map<string, RateLimit>();
    for (const rateLimit of info.rateLimits) {
      byLabel.set(normalizeWindowLabel(rateLimit.window), rateLimit);
    }
    const preferred: RateLimit[] = [];
    for (const label of PREFERRED_WINDOWS) {
      const match = byLabel.get(label);
      if (match) preferred.push(match);
    }
    source = preferred.length ? preferred : info.rateLimits;
  }
  const percentages: string[] = [];
  for (const rateLimit of source) {
    if (rateLimit.limit <= 0) continue;
    const label = normalizeWindowLabel(rateLimit.window);
    percentages.push(
      `${WINDOW_SHORT[label] ?? label} ${Math.round((rateLimit.used / rateLimit.limit) * 100)}%`,
    );
  }
  if (percentages.length) return `${provider} · ${percentages.join(" · ")}`;
  const costPart = `d $${info.todayCost.toFixed(2)}`;
  return info.todayTokens
    ? `${provider} · ${costPart} · ${formatCompactTokens(info.todayTokens)} tok`
    : `${provider} · ${costPart}`;
}

function formatFooterTokens(value: number) {
  if (value < 1_000) return value.toString();
  if (value < 10_000) return `${(value / 1_000).toFixed(1)}k`;
  if (value < 1_000_000) return `${Math.round(value / 1_000)}k`;
  if (value < 10_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  return `${Math.round(value / 1_000_000)}M`;
}

function collectFooterUsage(ctx: ExtensionContext) {
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost = 0;
  let latestCacheHitRate: number | undefined;

  const add = (value: unknown, trackCacheHit: boolean) => {
    const usage = asRecord(value);
    if (!usage) {
      if (trackCacheHit) latestCacheHitRate = undefined;
      return;
    }
    const uInput = toNonNegativeNumber(usage.input) ?? 0;
    const uCacheRead = toNonNegativeNumber(usage.cacheRead) ?? 0;
    const uCacheWrite = toNonNegativeNumber(usage.cacheWrite) ?? 0;
    input += uInput;
    output += toNonNegativeNumber(usage.output) ?? 0;
    cacheRead += uCacheRead;
    cacheWrite += uCacheWrite;
    cost += toNonNegativeNumber(asRecord(usage.cost)?.total) ?? 0;
    if (trackCacheHit) {
      const promptTokens = uInput + uCacheRead + uCacheWrite;
      latestCacheHitRate = promptTokens > 0 ? (uCacheRead / promptTokens) * 100 : undefined;
    }
  };

  for (const entry of ctx.sessionManager.getEntries()) {
    const record = asRecord(entry);
    if (record?.type === "message") {
      const message = asRecord(record.message);
      if (message?.role === "assistant") add(message.usage, true);
      else if (message?.role === "toolResult") add(message.usage, false);
    } else if (
      record?.type === "usage" ||
      record?.type === "branch_summary" ||
      record?.type === "compaction"
    ) {
      add(record.usage, false);
    }
  }
  return { input, output, cacheRead, cacheWrite, cost, latestCacheHitRate };
}

function formatFooterCwd(cwd: string, home: string) {
  if (cwd === cachedCwdInput && home === cachedHomeInput) return cachedFormattedCwd;
  cachedCwdInput = cwd;
  cachedHomeInput = home;
  const rel = relative(resolve(home), resolve(cwd));
  const inside = rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
  cachedFormattedCwd = !inside ? cwd : rel === "" ? "~" : `~${sep}${rel}`;
  return cachedFormattedCwd;
}

function renderFooterStats(
  ctx: ExtensionContext,
  footerData: ReadonlyFooterDataProvider,
  width: number,
  theme: FooterTheme,
  persistent: boolean,
) {
  const totals = collectFooterUsage(ctx);
  const parts: string[] = [];
  if (totals.input) parts.push(`↑${formatFooterTokens(totals.input)}`);
  if (totals.output) parts.push(`↓${formatFooterTokens(totals.output)}`);
  if (totals.cacheRead) parts.push(`R${formatFooterTokens(totals.cacheRead)}`);
  if (totals.cacheWrite) parts.push(`W${formatFooterTokens(totals.cacheWrite)}`);
  if ((totals.cacheRead > 0 || totals.cacheWrite > 0) && totals.latestCacheHitRate !== undefined) {
    parts.push(`CH${totals.latestCacheHitRate.toFixed(1)}%`);
  }
  const usingSubscription = ctx.model
    ? ctx.model.provider === "kimi-coding" || Boolean(ctx.modelRegistry?.isUsingOAuth?.(ctx.model))
    : false;
  if (totals.cost || usingSubscription) {
    parts.push(`$${totals.cost.toFixed(3)}${usingSubscription ? " (sub)" : ""}`);
  }

  const contextUsage = ctx.getContextUsage();
  const contextWindow = contextUsage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
  const contextPercent = contextUsage?.percent;
  const contextDisplay =
    contextPercent == null
      ? `?/${formatFooterTokens(contextWindow)}`
      : `${contextPercent.toFixed(1)}%/${formatFooterTokens(contextWindow)}`;
  const contextColor =
    contextPercent != null && contextPercent > 90
      ? "error"
      : contextPercent != null && contextPercent > 70
        ? "warning"
        : "dim";
  const contextStr = theme.fg(contextColor, contextDisplay);
  const left = parts.length > 0 ? `${theme.fg("dim", parts.join(" "))} ${contextStr}` : contextStr;
  const leftWidth = visibleWidth(left);

  const modelName = ctx.model?.id ?? "no-model";
  const level = persistent
    ? "[PERSISTENT]"
    : ctx.thinkingLevel === "off"
      ? "thinking off"
      : ctx.thinkingLevel;
  const modelWithThinking =
    persistent || ctx.model?.reasoning ? `${modelName} • ${level}` : modelName;
  let right = theme.fg("dim", modelWithThinking);
  if (footerData.getAvailableProviderCount() > 1 && ctx.model) {
    const withProvider = theme.fg("dim", `(${ctx.model.provider}) ${modelWithThinking}`);
    if (leftWidth + 2 + visibleWidth(withProvider) <= width) right = withProvider;
  }

  const rightWidth = visibleWidth(right);
  if (leftWidth + 2 + rightWidth <= width) {
    return `${left}${" ".repeat(width - leftWidth - rightWidth)}${right}`;
  }
  const availableForRight = width - leftWidth - 2;
  if (availableForRight <= 0) return truncateToWidth(left, width, theme.fg("dim", "..."));
  const truncatedRight = truncateToWidth(right, availableForRight, "");
  return `${left}${" ".repeat(Math.max(1, width - leftWidth - visibleWidth(truncatedRight)))}${truncatedRight}`;
}

export function renderUsageFooter(
  ctx: ExtensionContext,
  footerData: ReadonlyFooterDataProvider,
  theme: FooterTheme,
  usageLine: UsageFooterLine | undefined,
  persistent: boolean,
  fastEnabled: boolean,
  width: number,
  ultrafastEnabled = false,
  daybreakEnabled = false,
) {
  let cwd = formatFooterCwd(ctx.cwd, homedir());
  const branch = footerData.getGitBranch();
  if (branch) cwd += ` (${branch})`;
  const sessionName = ctx.sessionManager.getSessionName();
  if (sessionName) cwd += ` • ${sessionName}`;

  const lines = [
    theme.fg("dim", truncateToWidth(cwd, width, "...")),
    renderFooterStats(ctx, footerData, width, theme, persistent),
  ];
  const statuses = footerData.getExtensionStatuses();
  if (statuses.size > 0) {
    const otherStatuses = [...statuses.entries()]
      .filter(([key]) => key !== USAGE_FOOTER_KEY)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, text]) => text.replace(FOOTER_WS, " ").trim());
    if (otherStatuses.length) {
      lines.push(truncateToWidth(otherStatuses.join(" "), width, theme.fg("dim", "...")));
    }
  }
  if (usageLine) {
    let text = usageLine.text;
    if (ultrafastEnabled) text += " [ULTRAFAST]";
    else if (fastEnabled) text += " [FAST]";
    if (daybreakEnabled) text += " [DAYBREAK]";
    lines.push(theme.fg(usageLine.color, truncateToWidth(text, width, "...")));
  }
  return lines;
}

export function createUsageFooter(deps: {
  getActiveModes: (model: ExtensionContext["model"]) => RequestModes;
  persistent: ReturnType<typeof createPersistentMode>;
  canRefreshUsage: () => boolean;
  refreshQuota: (relay: RelayConfig) => Promise<QuotaRefreshResult>;
  refreshBilling: (relay: RelayConfig) => Promise<BillingRefreshResult>;
}) {
  let usageLine: UsageFooterLine | undefined;
  let requestRender: (() => void) | undefined;

  const setLine = (
    ctx: ExtensionContext,
    provider: string,
    text: string,
    color: UsageFooterColor = "accent",
  ) => {
    if (!ctx.hasUI || ctx.model?.provider !== provider) return;
    usageLine = { text: sanitizeDisplayString(text, 200), color };
    requestRender?.();
  };
  const clear = () => {
    usageLine = undefined;
    requestRender?.();
  };

  return {
    requestRender: () => requestRender?.(),
    clear,
    install(ctx: ExtensionContext) {
      // OMP's UI context may lack pi's footer API; skip the quota footer there.
      if (!ctx.hasUI || typeof ctx.ui.setFooter !== "function") return;
      ctx.ui.setFooter((tui, theme, footerData) => {
        if (
          typeof footerData.onBranchChange !== "function" ||
          typeof footerData.getGitBranch !== "function" ||
          typeof footerData.getExtensionStatuses !== "function"
        ) {
          return { dispose() {}, invalidate() {}, render: (_width: number) => [] };
        }
        const render = () => tui.requestRender();
        requestRender = render;
        const unsubscribe = footerData.onBranchChange(render);
        const stopListening = deps.persistent.listen(ctx, tui);
        return {
          dispose() {
            stopListening?.();
            unsubscribe();
            if (requestRender === render) requestRender = undefined;
          },
          invalidate() {},
          render: (width: number) => {
            const modes = deps.getActiveModes(ctx.model);
            return renderUsageFooter(
              ctx,
              footerData,
              theme,
              usageLine,
              deps.persistent.active(ctx.model),
              modes.serviceTier === "fast",
              width,
              modes.serviceTier === "ultrafast",
              modes.daybreak === "blue",
            );
          },
        };
      });
    },
    refresh(ctx: ExtensionContext, provider: string) {
      if (!ctx.hasUI || !deps.canRefreshUsage()) return;
      const relay = relaysByProvider.get(provider);
      if (!relay) {
        clear();
        return;
      }
      const cached = quotaByProvider.get(provider);
      if (cached) setLine(ctx, provider, formatQuotaStatus(provider, cached));
      else setLine(ctx, provider, `${provider} · loading…`, "dim");
      void deps.refreshBilling(relay).then(() => {
        const latest = quotaByProvider.get(provider);
        if (deps.canRefreshUsage() && latest) {
          setLine(ctx, provider, formatQuotaStatus(provider, latest));
        }
      });
      void deps.refreshQuota(relay).then((result) => {
        if (!deps.canRefreshUsage()) return;
        if (result.kind === "ok") setLine(ctx, provider, formatQuotaStatus(provider, result.info));
        else if (!quotaByProvider.has(provider)) {
          setLine(ctx, provider, `${provider} · usage unavailable`, "dim");
        }
      });
    },
  };
}
