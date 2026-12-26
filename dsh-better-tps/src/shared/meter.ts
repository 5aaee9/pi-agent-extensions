import type { StreamChunk, TokenUsage } from "@deepseek-ai/dsh-llm";

import type { Ratios } from "./average.ts";
import { NO_RATIOS } from "./average.ts";
import { FALLBACK_MIN_TOKENS, PHASE_MIN_MS, SustainedDelivery } from "./delivery.ts";
import { TokenEstimator } from "./estimate.ts";
import type { RequestRecord } from "./telemetry.ts";

const MIN_SAMPLE_TOKENS = 50;
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Live figures of a request in flight. */
export interface LiveFigures {
  readonly tps: number | null;
  readonly ttftMs: number;
  /** Whether the first token has arrived; until then TTFT is the waiting time. */
  readonly started: boolean;
  readonly visibleTokens: number;
  readonly thinkingTokens: number | null;
  readonly thinkingMs: number;
}

/** What a finished request yields. */
export interface Settled {
  readonly record: Omit<RequestRecord, "provider" | "model">;
  readonly sample: Ratios;
}

type Counts = Pick<RequestRecord, "inputTokens" | "cacheReadTokens" | "cacheWriteTokens"> & {
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
};

function countOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Read provider usage defensively: it comes from a stored log and any provider. */
function readUsage(usage: TokenUsage | undefined): Counts {
  const raw: Partial<Record<keyof TokenUsage, unknown>> =
    typeof usage === "object" && usage !== null ? usage : {};
  const output = countOf(raw.outputTokens);
  return {
    inputTokens: countOf(raw.inputTokens),
    cacheReadTokens: countOf(raw.cacheReadTokens),
    cacheWriteTokens: countOf(raw.cacheWriteTokens),
    outputTokens: output !== null && output > 0 ? output : null,
    reasoningTokens: countOf(raw.reasoningTokens),
  };
}

function rate(tokens: number, ms: number, minimumMs: number): number | null {
  return tokens > 0 && ms >= minimumMs && ms > 0 ? (tokens / ms) * 1000 : null;
}

/**
 * Measures one model request from its timed stream chunks. The Host feeds it
 * recorded streams and the browser live ones, so both apply the same rules.
 */
export class RequestMeter {
  readonly startedAt: number;
  #now: number;

  #firstTokenAt: number | null = null;
  #firstTextAt: number | null = null;
  #firstOutputAt: number | null = null;
  #block: number | null = null;
  #phase = 0;

  readonly #thinkingText = new TokenEstimator();
  #thinkingMs = 0;
  #thinkingSeen = false;
  #thinkingStreamed = false;
  #hadHidden = false;
  #openThinking: { at: number; block: number; streamed: boolean } | null = null;

  readonly #outputText = new TokenEstimator();
  readonly #delivery = new SustainedDelivery();
  #fragments = 0;

  constructor(startedAt: number) {
    this.startedAt = startedAt;
    this.#now = startedAt;
  }

  /** Time of the latest chunk. */
  get lastAt(): number {
    return this.#now;
  }

  /** Feed one chunk. A time before the previous one counts as no time passing. */
  push(time: number, chunk: StreamChunk): void {
    const now = Math.max(this.#now, time);
    this.#now = now;
    switch (chunk.type) {
      case "block-start":
        if (chunk.blockType === "reasoning") this.#startThinking(now, chunk.index);
        else this.#endThinking(now);
        return;
      case "block-end":
        if (this.#openThinking?.block === chunk.index) this.#endThinking(now);
        return;
      case "reasoning-delta":
        if (chunk.text !== "") this.#addThinking(now, chunk.index, chunk.text);
        return;
      case "text-delta":
        if (chunk.text !== "") this.#addOutput(now, chunk.index, chunk.text);
        return;
      case "tool-call-delta":
        if (chunk.argumentsDelta !== "") this.#addOutput(now, chunk.index, chunk.argumentsDelta);
        return;
    }
  }

  #startThinking(now: number, block: number): void {
    if (this.#openThinking?.block === block) return;
    this.#endThinking(now);
    this.#openThinking = { at: now, block, streamed: false };
    this.#thinkingSeen = true;
    this.#phase += 1;
  }

  #endThinking(now: number): void {
    const open = this.#openThinking;
    if (open === null) return;
    this.#thinkingMs += now - open.at;
    if (!open.streamed) this.#hadHidden = true;
    this.#openThinking = null;
    this.#phase += 1;
  }

  #enterBlock(block: number): void {
    if (this.#block === block) return;
    this.#thinkingText.flush();
    this.#outputText.flush();
    this.#block = block;
  }

  #addThinking(now: number, block: number, text: string): void {
    this.#fragments += 1;
    this.#enterBlock(block);
    this.#startThinking(now, block);
    const open = this.#openThinking;
    if (open === null) return;
    this.#firstTokenAt ??= open.at;
    open.streamed = true;
    this.#thinkingStreamed = true;
    const arrived = this.#thinkingText.add(text);
    this.#delivery.add(now, arrived, this.#phase, true, this.#firstTokenAt);
  }

  #addOutput(now: number, block: number, text: string): void {
    this.#fragments += 1;
    this.#endThinking(now);
    this.#enterBlock(block);
    this.#firstTokenAt ??= now;
    this.#firstTextAt ??= now;
    this.#firstOutputAt ??= now;
    const arrived = this.#outputText.add(text);
    this.#delivery.add(now, arrived, this.#phase, false, this.#firstTokenAt);
  }

  #thinkingKind(): RequestRecord["thinking"] {
    return this.#thinkingStreamed ? "streamed" : this.#thinkingSeen ? "hidden" : "none";
  }

  /**
   * Figures of the request so far.
   * @param now - Host time; the waiting and thinking times advance with it.
   */
  live(now: number, ratios: Ratios): LiveFigures {
    const time = Math.max(now, this.#now);
    const open = this.#openThinking;
    const thinkingMs = this.#thinkingMs + (open === null ? 0 : time - open.at);
    const thinkingTokens = this.#thinkingStreamed
      ? this.#thinkingText.total * (ratios.thinking ?? 1)
      : null;
    let tps: number | null = null;
    if (!(open !== null && !open.streamed)) {
      const inclusive = this.#delivery.inclusive;
      const outFactor = ratios.output ?? 1;
      const factor = this.#thinkingKind() === "none" || inclusive ? outFactor : 1;
      const leadingOpen = this.#phase === 1 && this.#firstOutputAt === null;
      tps = this.#delivery.live(time, factor, ratios.thinking ?? 1, leadingOpen);
    }
    return {
      tps,
      ttftMs: (this.#firstTokenAt ?? time) - this.startedAt,
      started: this.#firstTokenAt !== null,
      visibleTokens: this.#outputText.total * (ratios.output ?? 1),
      thinkingTokens,
      thinkingMs,
    };
  }

  /** Close the request at its last chunk and rate it. */
  settle(
    usage: TokenUsage | undefined,
    ratios: Ratios,
    outcome: RequestRecord["outcome"],
  ): Settled {
    this.#endThinking(this.#now);
    const reported = readUsage(usage);
    const rawOutput = this.#outputText.total;
    const rawThinking = this.#thinkingText.total;
    const outputRatio = ratios.output ?? 1;
    const thinkingRatio = ratios.thinking ?? 1;
    const estimatedOutput = rawOutput * outputRatio;
    const estimatedThinking = rawThinking * thinkingRatio;
    const reportedOutput = reported.outputTokens;
    const outputTokens = reportedOutput ?? Math.round(estimatedOutput + estimatedThinking);
    const reasoning =
      reported.reasoningTokens === null ? null : Math.min(reported.reasoningTokens, outputTokens);
    const breakdown = reasoning !== null && reasoning > 0 ? reasoning : undefined;
    const thinking = this.#thinkingKind();
    const phaseObserved = thinking !== "none";
    let thinkingTokens: number | null = breakdown ?? null;
    if (thinkingTokens === null && thinking === "streamed") {
      thinkingTokens = Math.min(Math.round(estimatedThinking), outputTokens);
    }
    const visibleOutput = Math.max(0, outputTokens - (thinkingTokens ?? 0));
    const visibleBasis =
      breakdown !== undefined
        ? outputTokens - breakdown
        : phaseObserved
          ? rawOutput
          : (reportedOutput ?? estimatedOutput);
    const estimateFactor = reportedOutput === null ? outputRatio : 1;
    const delivery = this.#delivery.settle(
      outputTokens,
      visibleBasis,
      breakdown,
      estimateFactor,
      outcome === "completed",
    );
    const elapsedMs = Math.max(0, this.#now - this.startedAt);
    const outputTps =
      delivery.burstReason === null
        ? rate(visibleOutput, this.#delivery.outputMs, PHASE_MIN_MS)
        : null;
    const thinkingTps =
      delivery.burstReason === null && phaseObserved
        ? rate(thinkingTokens ?? 0, this.#thinkingMs, PHASE_MIN_MS)
        : null;
    const endToEnd = elapsedMs > 0 && outputTokens > 0 ? (outputTokens * 1000) / elapsedMs : 0;
    const fallback =
      outcome === "completed" &&
      delivery.tps === null &&
      (delivery.burstReason !== null || visibleBasis >= FALLBACK_MIN_TOKENS);

    const record = {
      startedAt: this.startedAt,
      outcome,
      burst: delivery.burstReason !== null,
      burstReason: delivery.burstReason,
      rateBasis: "sustained",
      ttftMs: this.#firstTokenAt === null ? null : this.#firstTokenAt - this.startedAt,
      ttftTextMs: this.#firstTextAt === null ? null : this.#firstTextAt - this.startedAt,
      elapsedMs,
      thinkingMs: Math.floor(this.#thinkingMs),
      outputMs: Math.floor(this.#delivery.outputMs),
      generationMs: delivery.generationMs,
      generatedTokens: delivery.generatedTokens,
      tps: delivery.tps,
      activeTps: delivery.activeTps,
      outputTps: outputTps === null ? null : round2(outputTps),
      thinkingTps: thinkingTps === null ? null : round2(thinkingTps),
      endToEndTps: endToEnd > 0 ? endToEnd : null,
      stallRatio:
        delivery.generationMs > 0
          ? Math.min(1, this.#delivery.stallMs / delivery.generationMs)
          : null,
      throughputTps: fallback && endToEnd > 0 ? round2(endToEnd) : null,
      thinking,
      estimated: reportedOutput === null,
      inputTokens: reported.inputTokens,
      cacheReadTokens: reported.cacheReadTokens,
      cacheWriteTokens: reported.cacheWriteTokens,
      outputTokens,
      visibleTokens: visibleOutput,
      thinkingTokens,
      fragments: this.#fragments,
      stalls: this.#delivery.stallCount,
      stallMs: Math.round(this.#delivery.stallMs),
    } as const;

    const sample =
      outcome === "completed" &&
      delivery.burstReason === null &&
      reportedOutput !== null &&
      !(this.#hadHidden && breakdown === undefined)
        ? this.#calibrationSample(reportedOutput, rawOutput, rawThinking, breakdown)
        : NO_RATIOS;
    return { record, sample };
  }

  /** Provider tokens per estimated token, where the reported usage can tell. */
  #calibrationSample(
    reportedOutput: number,
    rawOutput: number,
    rawThinking: number,
    breakdown: number | undefined,
  ): Ratios {
    const sampleOf = (tokens: number, estimate: number): number | null =>
      tokens > 0 && estimate > MIN_SAMPLE_TOKENS ? tokens / estimate : null;
    if (breakdown !== undefined) {
      const output = sampleOf(reportedOutput - breakdown, rawOutput);
      const thinking = this.#thinkingStreamed ? sampleOf(breakdown, rawThinking) : null;
      return output === null && thinking === null ? NO_RATIOS : { output, thinking };
    }
    const output = sampleOf(reportedOutput, rawOutput + rawThinking);
    return output === null ? NO_RATIOS : { output, thinking: null };
  }
}
