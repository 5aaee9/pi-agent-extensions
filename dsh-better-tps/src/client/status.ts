import type { Average } from "../shared/average.ts";
import type { BetterTpsView, ModelFigures } from "../shared/telemetry.ts";
import type { Translate } from "./contracts.ts";
import { formatDuration, formatTokens } from "./format.ts";
import type { IconName } from "./icons.tsx";
import type { LiveReading } from "./use-live.ts";

export type Tone = "good" | "warning" | "bad";

/** A live figure beside the average it is compared with; either may be missing. */
export interface Comparison {
  readonly live: { readonly value: number | null; readonly tone: Tone | null } | null;
  readonly average: Average | null;
  /** Whether the average is burst throughput, which no live speed compares with. */
  readonly burst: boolean;
}

const GOOD_FROM = 0.75;
const WARNING_FROM = 0.4;

function toneOf(share: number): Tone {
  return share >= GOOD_FROM ? "good" : share >= WARNING_FROM ? "warning" : "bad";
}

export function speedOf(model: ModelFigures | null, live: LiveReading["request"]): Comparison {
  const average = model?.tps ?? null;
  const tone = average !== null && live?.tps != null ? toneOf(live.tps / average.value) : null;
  return {
    live: live && { value: live.tps, tone },
    average: average ?? model?.throughput ?? null,
    burst: average === null && model?.throughput != null,
  };
}

export function ttftOf(model: ModelFigures | null, live: LiveReading["request"]): Comparison {
  const average = model?.ttftMs ?? null;
  // Inverted, because a shorter wait is better. A wait still running is not rated.
  const tone =
    live?.started === true && average !== null
      ? toneOf(average.value / Math.max(1, live.ttftMs))
      : null;
  return { live: live && { value: live.ttftMs, tone }, average, burst: false };
}

/** One plain figure of the status line. */
export interface Metric {
  readonly id: string;
  /** What the figure is: its icon's label and tooltip. */
  readonly label: string;
  readonly icon: IconName;
  readonly text: string;
}

function requestMetrics(
  view: BetterTpsView,
  live: NonNullable<LiveReading["request"]>,
  t: Translate,
): Metric[] {
  const metrics: Metric[] = [];
  if (live.visibleTokens > 0) metrics.push(outputMetric(live.visibleTokens, t));
  const thinking = [
    live.thinkingTokens === null ? "" : formatTokens(live.thinkingTokens),
    live.thinkingMs < 50 ? "" : formatDuration(live.thinkingMs),
  ].filter((part) => part !== "");
  if (thinking.length > 0) {
    metrics.push({
      id: "thinking",
      label: t(live.thinkingTokens === null ? "thinkingTime" : "thinking"),
      icon: "thinking",
      text: thinking.join(" · "),
    });
  }
  const number = (view.turn?.requests ?? 0) + 1;
  if (number > 1) {
    metrics.push({
      id: "requests",
      label: t("requestNumber"),
      icon: "requests",
      text: String(number),
    });
  }
  return metrics;
}

function outputMetric(tokens: number, t: Translate): Metric {
  return { id: "output", label: t("output"), icon: "output", text: formatTokens(tokens) };
}

function requestsMetric(count: number, t: Translate): Metric {
  return { id: "requests", label: t("requests"), icon: "requests", text: String(count) };
}

function turnMetrics(
  turn: NonNullable<BetterTpsView["turn"]>,
  now: number,
  t: Translate,
): Metric[] {
  return [
    {
      id: "elapsed",
      label: t("elapsed"),
      icon: "clock",
      text: formatDuration(Math.max(0, now - turn.startedAt)),
    },
    requestsMetric(turn.requests, t),
    outputMetric(turn.visibleTokens, t),
  ];
}

function totalMetrics(totals: NonNullable<BetterTpsView["totals"]>, t: Translate): Metric[] {
  const turns = totals.turns === 1 ? t("oneTurn") : t("turns", { count: totals.turns });
  const metrics: Metric[] = [
    {
      id: "turns",
      label: t("totalTime"),
      icon: "clock",
      text: `${turns} · ${formatDuration(totals.elapsedMs)}`,
    },
    requestsMetric(totals.requests, t),
    outputMetric(totals.visibleTokens, t),
  ];
  if (totals.thinkingTokens > 0) {
    metrics.push({
      id: "thinking",
      label: t("thinking"),
      icon: "thinking",
      text: formatTokens(totals.thinkingTokens),
    });
  }
  return metrics;
}

/** The figures after speed and TTFT, most important first, for the session's current state. */
export function metricsOf(view: BetterTpsView, live: LiveReading, t: Translate): Metric[] {
  if (live.request !== null) return requestMetrics(view, live.request, t);
  if (view.turn !== null) return turnMetrics(view.turn, live.now, t);
  return view.totals === null ? [] : totalMetrics(view.totals, t);
}
