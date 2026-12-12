import {
  billingByProvider,
  billingRefreshes,
  quotaByProvider,
  quotaRefreshes,
  REQUEST_TIMEOUT_MS,
} from "./types.ts";
import type {
  QuotaInfo,
  QuotaRefreshResult,
  RateLimit,
  RefreshResult,
  RelayConfig,
} from "./types.ts";
import {
  asRecord,
  discardResponse,
  fetchText,
  firstNumber,
  firstStrictNonNegativeNumber,
  firstString,
  isRetryableError,
  toPositiveInteger,
} from "./util.ts";

const USAGE_REQUEST_TIMEOUT_MS = 30_000;
const HTML_PATTERN = /<!doctype|<html/i;
const QUOTA_FIELDS = [
  "mode",
  "quota",
  "subscription",
  "planName",
  "plan_name",
  "rate_limits",
  "rateLimits",
  "daily_usage",
  "dailyUsage",
  "usage",
] as const;
const SUBSCRIPTION_WINDOWS = [
  ["daily", "daily_limit_usd", "dailyLimitUsd", "daily_usage_usd", "dailyUsageUsd"],
  ["weekly", "weekly_limit_usd", "weeklyLimitUsd", "weekly_usage_usd", "weeklyUsageUsd"],
  ["monthly", "monthly_limit_usd", "monthlyLimitUsd", "monthly_usage_usd", "monthlyUsageUsd"],
] as const;

function hasQuotaFields(value: Record<string, unknown>) {
  return QUOTA_FIELDS.some((key) => key in value);
}

function pickPayloadArray(
  payload: Record<string, unknown>,
  usage: Record<string, unknown> | undefined,
  snake: string,
  camel: string,
) {
  const raw = payload[snake] ?? payload[camel] ?? usage?.[snake] ?? usage?.[camel];
  return Array.isArray(raw) ? raw : undefined;
}

function parseUsageTotals(entry: Record<string, unknown>) {
  const input = firstNumber(entry.input_tokens, entry.inputTokens) ?? 0;
  const output = firstNumber(entry.output_tokens, entry.outputTokens) ?? 0;
  const cacheRead = firstNumber(entry.cache_read_tokens, entry.cacheReadTokens) ?? 0;
  const cacheWrite =
    firstNumber(
      entry.cache_write_tokens,
      entry.cacheWriteTokens,
      entry.cache_creation_tokens,
      entry.cacheCreationTokens,
    ) ?? 0;
  return {
    totalTokens:
      firstNumber(entry.total_tokens, entry.totalTokens) ?? input + output + cacheRead + cacheWrite,
    cost: firstNumber(entry.cost) ?? 0,
    actualCost: firstNumber(entry.actual_cost, entry.actualCost, entry.cost) ?? 0,
  };
}

function parseQuotaInfo(value: unknown, usageUrl: string): QuotaInfo | undefined {
  const root = asRecord(value);
  const data = root ? asRecord(root.data) : undefined;
  const payload =
    root && hasQuotaFields(root) ? root : data && hasQuotaFields(data) ? data : undefined;
  if (!payload) return undefined;

  const usage = asRecord(payload.usage);
  const rateLimits: RateLimit[] = [];
  const rawLimits = pickPayloadArray(payload, usage, "rate_limits", "rateLimits");
  if (rawLimits) {
    for (let i = 0; i < Math.min(rawLimits.length, 100); i += 1) {
      const entry = asRecord(rawLimits[i]);
      if (!entry) continue;
      const limit = firstNumber(entry.limit, entry.total) ?? 0;
      const remaining = firstNumber(entry.remaining, entry.left);
      const used =
        firstNumber(entry.used, entry.consumed) ?? Math.max(0, limit - (remaining ?? limit));
      rateLimits.push({
        limit,
        used,
        window: firstString(entry.window, entry.period, entry.name) ?? "default",
      });
    }
  }

  const subscriptionLimits: RateLimit[] = [];
  const subscription = asRecord(payload.subscription);
  if (subscription) {
    for (const [window, lSnake, lCamel, uSnake, uCamel] of SUBSCRIPTION_WINDOWS) {
      const limit = firstNumber(subscription[lSnake], subscription[lCamel]) ?? 0;
      if (limit > 0) {
        subscriptionLimits.push({
          window,
          limit,
          used: firstNumber(subscription[uSnake], subscription[uCamel]) ?? 0,
        });
      }
    }
  }

  let latestEntry: Record<string, unknown> | undefined;
  let latestDate = "";
  const rawDaily = pickPayloadArray(payload, usage, "daily_usage", "dailyUsage");
  if (rawDaily) {
    for (let i = 0; i < Math.min(rawDaily.length, 400); i += 1) {
      const entry = asRecord(rawDaily[i]);
      if (!entry) continue;
      const date = firstString(entry.date, entry.day) ?? "";
      if (!latestEntry || date > latestDate) {
        latestEntry = entry;
        latestDate = date;
      }
    }
  }

  const today = asRecord(usage?.today);
  const todayUsage = today ? parseUsageTotals(today) : undefined;
  const latestDay = latestEntry ? parseUsageTotals(latestEntry) : undefined;
  return {
    usageUrl,
    rateLimits,
    subscriptionLimits,
    todayCost:
      firstNumber(
        today?.actual_cost,
        today?.actualCost,
        today?.cost,
        payload.today_cost,
        payload.todayCost,
        todayUsage?.actualCost,
        latestDay?.actualCost,
        latestDay?.cost,
      ) ?? 0,
    todayTokens: todayUsage ? todayUsage.totalTokens : latestDay?.totalTokens,
  };
}

function parseBillingMultiplier(value: unknown): number | undefined {
  const payload = asRecord(value);
  if (!payload || firstString(payload.object) !== "sub2api.key_billing") return undefined;
  const effective = firstStrictNonNegativeNumber(
    payload.effective_rate_multiplier,
    payload.effectiveRateMultiplier,
  );
  if (
    toPositiveInteger(payload.schema_version ?? payload.schemaVersion) !== 1 ||
    firstString(payload.billing_scope, payload.billingScope) !== "token" ||
    firstStrictNonNegativeNumber(payload.group_rate_multiplier, payload.groupRateMultiplier) ===
      undefined ||
    firstStrictNonNegativeNumber(
      payload.resolved_rate_multiplier,
      payload.resolvedRateMultiplier,
    ) === undefined ||
    effective === undefined ||
    typeof (payload.peak_rate_enabled ?? payload.peakRateEnabled) !== "boolean"
  ) {
    return undefined;
  }
  return effective;
}

async function fetchJsonContract<T>(
  url: string,
  apiKey: string,
  signal: AbortSignal,
  timeoutMs: number,
  parse: (payload: unknown) => T | undefined,
): Promise<RefreshResult<T>> {
  const result = await fetchText(
    url,
    { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" }, signal },
    timeoutMs,
  );
  if (!result) return { kind: "temporary", detail: "network request failed" };
  const { response } = result;
  if (response.status === 404 || response.status === 405) {
    discardResponse(response);
    return { kind: "not-found" };
  }
  if (response.status === 401 || response.status === 403) {
    discardResponse(response);
    return { kind: "auth", status: response.status };
  }
  if (!response.ok) {
    discardResponse(response);
    return { kind: "temporary", detail: `HTTP ${response.status}` };
  }
  if ("bodyError" in result) {
    return isRetryableError(result.bodyError)
      ? { kind: "temporary", detail: "response body failed" }
      : { kind: "invalid" };
  }
  if (!("text" in result) || HTML_PATTERN.test(result.text)) return { kind: "invalid" };

  try {
    const info = parse(JSON.parse(result.text) as unknown);
    return info !== undefined ? { kind: "ok", info } : { kind: "invalid" };
  } catch {
    return { kind: "invalid" };
  }
}

function deduplicatedRefresh<T>(
  pending: Map<string, Promise<RefreshResult<T>>>,
  provider: string,
  run: () => Promise<RefreshResult<T>>,
) {
  const existing = pending.get(provider);
  if (existing) return existing;
  const promise = run()
    .catch((): RefreshResult<T> => ({ kind: "temporary", detail: "network request failed" }))
    .finally(() => {
      if (pending.get(provider) === promise) pending.delete(provider);
    });
  pending.set(provider, promise);
  return promise;
}

export function refreshBilling(relay: RelayConfig, signal: AbortSignal, canCommit: () => boolean) {
  return deduplicatedRefresh(billingRefreshes, relay.provider, async () => {
    const result = await fetchJsonContract(
      `${relay.baseUrl}/sub2api/billing`,
      relay.apiKey,
      signal,
      REQUEST_TIMEOUT_MS,
      parseBillingMultiplier,
    );
    if (!canCommit()) {
      return result.kind === "ok" ? { kind: "temporary", detail: "request cancelled" } : result;
    }
    if (result.kind === "ok") billingByProvider.set(relay.provider, result.info);
    else if (result.kind !== "temporary") billingByProvider.delete(relay.provider);
    return result;
  });
}

export function refreshQuota(relay: RelayConfig, signal: AbortSignal, canCommit: () => boolean) {
  return deduplicatedRefresh(quotaRefreshes, relay.provider, async () => {
    const candidates = new Set<string>();
    const knownUrl = quotaByProvider.get(relay.provider)?.usageUrl;
    if (knownUrl) candidates.add(knownUrl);
    candidates.add(`${relay.anthropicBaseUrl}/usage`);
    candidates.add(`${relay.baseUrl}/usage`);

    const failures: QuotaRefreshResult[] = [];
    for (const usageUrl of candidates) {
      const result = await fetchJsonContract(
        usageUrl,
        relay.apiKey,
        signal,
        USAGE_REQUEST_TIMEOUT_MS,
        (payload) => parseQuotaInfo(payload, usageUrl),
      );
      if (result.kind !== "ok") {
        failures.push(result);
        continue;
      }
      if (!canCommit()) return { kind: "temporary", detail: "request cancelled" };
      quotaByProvider.set(relay.provider, result.info);
      return result;
    }
    return (
      failures.find((result) => result.kind === "auth") ??
      failures.find((result) => result.kind === "temporary") ??
      failures.find((result) => result.kind === "invalid") ?? { kind: "not-found" }
    );
  });
}
