import type { StreamChunk, TokenUsage } from "@deepseek-ai/dsh-llm";

import type { Ratios } from "./average.ts";
import { NO_RATIOS } from "./average.ts";
import { TokenEstimator } from "./estimate.ts";
import type { BurstReason, RequestRecord } from "./telemetry.ts";

/** A gap this long is a stall, not generation. */
const STALL_MS = 500;
/** Text buffered before a phase starts or a stall ends arrives within this time. */
const BACKLOG_MS = 300;
const WINDOW_MS = 5000;
const MIN_LIVE_MS = 1500;
const MIN_SETTLED_MS = 1000;

/** DSH timestamps are whole milliseconds, so one network read can span two of them. */
const BATCH_GAP_MS = 1;
const MIN_BATCHES = 5;
const MIN_BURST_TOKENS = 50;
const CLUSTER_MS = 100;
const MAX_TPS = 10_000;

const MIN_SAMPLE_TOKENS = 50;
const MAX_UNITEMISED_RATIO = 2;

/** Counted output time and the estimated tokens that arrived in it. */
interface Interval {
  ms: number;
  tokens: number;
}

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

type Counts = Pick<
  RequestRecord,
  "inputTokens" | "cacheReadTokens" | "cacheWriteTokens" | "thinkingTokens"
> & { readonly outputTokens: number | null };

function countOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Read provider usage defensively: it comes from a stored log and any provider. */
function readUsage(usage: TokenUsage | undefined): Counts {
  const raw: Partial<Record<keyof TokenUsage, unknown>> =
    typeof usage === "object" && usage !== null ? usage : {};
  const outputTokens = countOf(raw.outputTokens) || null;
  const reasoning = countOf(raw.reasoningTokens);
  return {
    inputTokens: countOf(raw.inputTokens),
    cacheReadTokens: countOf(raw.cacheReadTokens),
    cacheWriteTokens: countOf(raw.cacheWriteTokens),
    outputTokens,
    thinkingTokens:
      reasoning === null || outputTokens === null ? null : Math.min(reasoning, outputTokens),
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
  #block: number | null = null;

  readonly #thinkingText = new TokenEstimator();
  #thinkingMs = 0;
  #thinkingSeen = false;
  #thinkingStreamed = false;
  #openThinking: { at: number; block: number; streamed: boolean } | null = null;

  readonly #outputText = new TokenEstimator();
  #outputMs = 0;
  #arrived = 0;
  #lastOutputAt: number | null = null;
  #backlogUntil = 0;
  /** Counted share of the gap before the latest output, reused by fragments of the same instant. */
  #share = 0;
  #counted: Interval = { ms: 0, tokens: 0 };
  #window: Interval[] = [];
  #windowMs = 0;

  #fragments = 0;
  #stalls = 0;
  #stallMs = 0;

  #firstOutputAt: number | null = null;
  #latestOutputAt = 0;
  #openingUntil = 0;
  #batches = 0;
  #cluster: { at: number; tokens: number }[] = [];
  #clusterTokens = 0;
  #largestCluster = 0;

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
    this.#lastOutputAt = null;
  }

  #endThinking(now: number): void {
    if (this.#openThinking === null) return;
    this.#thinkingMs += now - this.#openThinking.at;
    this.#openThinking = null;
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
    if (this.#openThinking !== null) {
      this.#firstTokenAt ??= this.#openThinking.at;
      this.#openThinking.streamed = true;
    }
    this.#thinkingStreamed = true;
    this.#thinkingText.add(text);
  }

  #addOutput(now: number, block: number, text: string): void {
    this.#fragments += 1;
    this.#endThinking(now);
    this.#enterBlock(block);
    this.#firstTokenAt ??= now;
    this.#firstTextAt ??= now;
    const tokens = this.#outputText.add(text);
    this.#arrived += tokens;

    const last = this.#lastOutputAt;
    const gap = last === null ? 0 : now - last;
    if (last === null) {
      this.#backlogUntil = this.#openingUntil = now + BACKLOG_MS;
      this.#share = 0;
      this.#window = [];
      this.#windowMs = 0;
    } else if (gap >= STALL_MS) {
      this.#stalls += 1;
      this.#stallMs += gap;
      this.#backlogUntil = now + BACKLOG_MS;
      this.#share = 0;
    } else if (gap > 0) {
      this.#outputMs += gap;
      const counted = Math.max(0, now - Math.max(last, this.#backlogUntil));
      this.#share = counted / gap;
      if (counted > 0) {
        this.#counted.ms += counted;
        this.#window.push({ ms: counted, tokens: 0 });
        this.#windowMs += counted;
      }
    }
    this.#lastOutputAt = now;
    this.#count(tokens * this.#share);
    this.#trackBurst(now, tokens);
  }

  #count(tokens: number): void {
    this.#counted.tokens += tokens;
    const latest = this.#window.at(-1);
    if (tokens > 0 && latest !== undefined) latest.tokens += tokens;
    for (let first = this.#window[0]; first !== undefined; first = this.#window[0]) {
      if (this.#windowMs - first.ms < WINDOW_MS) break;
      this.#windowMs -= first.ms;
      this.#window.shift();
    }
  }

  #trackBurst(now: number, tokens: number): void {
    if (this.#firstOutputAt === null || now - this.#latestOutputAt > BATCH_GAP_MS) {
      this.#batches += 1;
    }
    this.#firstOutputAt ??= now;
    this.#latestOutputAt = now;
    if (now < this.#openingUntil) return;
    this.#cluster.push({ at: now, tokens });
    this.#clusterTokens += tokens;
    for (let first = this.#cluster[0]; first !== undefined; first = this.#cluster[0]) {
      if (now - first.at <= CLUSTER_MS) break;
      this.#clusterTokens -= first.tokens;
      this.#cluster.shift();
    }
    this.#largestCluster = Math.max(this.#largestCluster, this.#clusterTokens);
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
    if (open !== null) {
      if (open.streamed) tps = rate(thinkingTokens ?? 0, thinkingMs, MIN_LIVE_MS);
    } else if (this.#lastOutputAt !== null) {
      tps = this.#windowRate(ratios.output ?? 1);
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

  #windowRate(ratio: number): number | null {
    let ms = 0;
    let tokens = 0;
    for (const interval of this.#window.toReversed()) {
      const used = Math.min(interval.ms, WINDOW_MS - ms);
      ms += used;
      tokens += interval.tokens * (used / interval.ms);
      if (ms >= WINDOW_MS) break;
    }
    return rate(tokens * ratio, ms, MIN_LIVE_MS);
  }

  /** Close the request at its last chunk and rate it. */
  settle(
    usage: TokenUsage | undefined,
    ratios: Ratios,
    outcome: RequestRecord["outcome"],
  ): Settled {
    this.#endThinking(this.#now);
    const reported = readUsage(usage);
    const estimatedOutput = this.#outputText.total;
    const estimatedThinking = this.#thinkingText.total;
    const visibleEstimate = estimatedOutput * (ratios.output ?? 1);
    const thinkingEstimate = estimatedThinking * (ratios.thinking ?? 1);

    const outputTokens = reported.outputTokens ?? visibleEstimate + thinkingEstimate;
    const thinkingTokens =
      reported.thinkingTokens ||
      (this.#thinkingStreamed ? Math.min(thinkingEstimate, outputTokens) : null);
    const visibleTokens = outputTokens - (thinkingTokens ?? 0);

    const generated = this.#thinkingSeen
      ? rate(outputTokens, this.#thinkingMs + this.#outputMs, MIN_SETTLED_MS)
      : rate(
          this.#arrived > 0 ? (visibleTokens * this.#counted.tokens) / this.#arrived : 0,
          this.#counted.ms,
          MIN_SETTLED_MS,
        );
    const burst = this.#burst(visibleEstimate, generated);
    const elapsedMs = this.#now - this.startedAt;

    const record = {
      startedAt: this.startedAt,
      outcome,
      burst,
      ttftMs: this.#firstTokenAt === null ? null : this.#firstTokenAt - this.startedAt,
      ttftTextMs: this.#firstTextAt === null ? null : this.#firstTextAt - this.startedAt,
      elapsedMs,
      thinkingMs: this.#thinkingMs,
      outputMs: this.#outputMs,
      tps: burst === null ? generated : null,
      outputTps: burst === null ? rate(visibleTokens, this.#outputMs, MIN_SETTLED_MS) : null,
      thinkingTps: rate(thinkingTokens ?? 0, this.#thinkingMs, MIN_SETTLED_MS),
      throughputTps: burst === null ? null : rate(outputTokens, elapsedMs, 0),
      thinking: this.#thinkingStreamed ? "streamed" : this.#thinkingSeen ? "hidden" : "none",
      estimated: reported.outputTokens === null,
      inputTokens: reported.inputTokens,
      cacheReadTokens: reported.cacheReadTokens,
      cacheWriteTokens: reported.cacheWriteTokens,
      outputTokens,
      visibleTokens,
      thinkingTokens,
      fragments: this.#fragments,
      stalls: this.#stalls,
      stallMs: this.#stallMs,
    } as const;
    return {
      record,
      sample:
        outcome === "completed" && burst === null
          ? this.#sample(reported, estimatedOutput, estimatedThinking)
          : NO_RATIOS,
    };
  }

  #burst(visibleTokens: number, tps: number | null): BurstReason | null {
    if (visibleTokens >= MIN_BURST_TOKENS) {
      if (this.#batches < MIN_BATCHES) return "few-batches";
      const span = this.#latestOutputAt - (this.#firstOutputAt ?? this.#latestOutputAt);
      if (span > 1000 && this.#largestCluster >= this.#arrived / 2) return "cluster";
    }
    return tps !== null && tps > MAX_TPS ? "rate" : null;
  }

  /** How many provider tokens one estimated token stood for, where the usage can tell. */
  #sample(reported: Counts, output: number, thinking: number): Ratios {
    if (reported.outputTokens === null) return NO_RATIOS;
    const sampleOf = (tokens: number, estimate: number): number | null =>
      estimate > MIN_SAMPLE_TOKENS ? tokens / estimate : null;
    if (reported.thinkingTokens !== null) {
      return {
        output: sampleOf(reported.outputTokens - reported.thinkingTokens, output),
        thinking: sampleOf(reported.thinkingTokens, thinking),
      };
    }
    // Without a reasoning count, tokens that were never streamed would pass as
    // estimation error and inflate every later live figure.
    if (this.#thinkingSeen && !this.#thinkingStreamed) return NO_RATIOS;
    const ratio = sampleOf(reported.outputTokens, output + thinking);
    if (ratio === null || ratio > MAX_UNITEMISED_RATIO) return NO_RATIOS;
    return {
      output: output > MIN_SAMPLE_TOKENS ? ratio : null,
      thinking: thinking > MIN_SAMPLE_TOKENS ? ratio : null,
    };
  }
}
