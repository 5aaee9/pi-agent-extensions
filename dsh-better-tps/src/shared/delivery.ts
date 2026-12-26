import type { BurstReason } from "./telemetry.ts";

const WINDOW_MS = 5000;
const BATCH_ANCHOR_MS = 1;
const SEPARATED_GAP_MS = 0.25;
const MIN_EVIDENCE_SPAN_MS = 50;
const MIN_EVIDENCE_BATCHES = 5;
const MIN_EVIDENCE_GAPS = 4;
const MIN_EVIDENCE_TOKENS = 32;
const MIN_THINKING_SPAN_MS = 1000;
const MAX_TPS = 10_000;
export const FALLBACK_MIN_TOKENS = 50;
export const PHASE_MIN_MS = 1000;

const STALL_MS = 500;
const FILTER_WINDOW_MS = 300;
const FILTER_STEP_MS = 100;
const FILTER_MIN_STEPS = FILTER_WINDOW_MS / FILTER_STEP_MS;
const FILTER_MAX_STEPS = 15;
const FILTER_FOLLOW_STEPS = 15;
const FILTER_BINS = FILTER_MAX_STEPS + FILTER_FOLLOW_STEPS;
const FILTER_BINS_MS = FILTER_BINS * FILTER_STEP_MS;
const FILTER_DRAIN_FACTOR = 2.5;
const FILTER_REFERENCE_MS = 1000;
const FILTER_FOLLOW_MIN_MS = 600;

interface Batch {
  readonly phase: number;
  readonly thinking: boolean;
  readonly start: number;
  readonly from: number;
  to: number;
  tokens: number;
  readonly opening: boolean;
  readonly recovery: boolean;
}

class Evidence {
  batches = 0;
  gaps = 0;
  separatedMs = 0;
  tokens = 0;

  gap(ms: number, explicitStart = false): void {
    if (ms < SEPARATED_GAP_MS) return;
    this.separatedMs += ms;
    if (!explicitStart) this.gaps += 1;
  }

  meets(spanMs: number, timedTokens: number, thinking: boolean): boolean {
    if (spanMs < MIN_EVIDENCE_SPAN_MS || this.separatedMs * 2 < spanMs) return false;
    if (thinking && spanMs >= MIN_THINKING_SPAN_MS) return true;
    return (
      this.batches >= MIN_EVIDENCE_BATCHES &&
      this.gaps >= MIN_EVIDENCE_GAPS &&
      (timedTokens >= MIN_EVIDENCE_TOKENS || spanMs >= MIN_THINKING_SPAN_MS)
    );
  }
}

interface FilterWindow {
  readonly at: number;
  readonly reference: number | null;
  readonly tokens: Float64Array;
  readonly ms: Float64Array;
  readonly afterStall: boolean;
  laterTokens: number;
  laterMs: number;
}

function addToFilter(window: FilterWindow, batch: Batch): boolean {
  const from = batch.from - window.at;
  const to = batch.to - window.at;
  if (to > FILTER_BINS_MS) return false;
  if (to <= from) return true;
  for (let i = Math.max(0, Math.floor(from / FILTER_STEP_MS)); i < FILTER_BINS; i += 1) {
    const sliceStart = i * FILTER_STEP_MS;
    if (sliceStart >= to) break;
    const inside = Math.min(to, sliceStart + FILTER_STEP_MS) - Math.max(from, sliceStart);
    if (inside <= 0) continue;
    window.tokens[i] = (window.tokens[i] ?? 0) + (batch.tokens * inside) / (to - from);
    window.ms[i] = (window.ms[i] ?? 0) + inside;
  }
  return true;
}

function sumRange(values: Float64Array, from: number, to: number): number {
  let total = 0;
  for (let i = Math.max(0, from); i < Math.min(FILTER_BINS, to); i += 1) total += values[i] ?? 0;
  return total;
}

function filterSteps(window: FilterWindow): number {
  let steps = FILTER_MIN_STEPS;
  if (window.reference !== null) {
    const limit = FILTER_DRAIN_FACTOR * window.reference * FILTER_WINDOW_MS;
    for (let end = FILTER_MIN_STEPS; end <= FILTER_MAX_STEPS; end += 1) {
      if (sumRange(window.tokens, end - FILTER_MIN_STEPS, end) > limit) steps = end;
    }
    return steps;
  }
  let largestDrop = FILTER_DRAIN_FACTOR;
  for (let end = FILTER_MIN_STEPS + 1; end <= FILTER_MAX_STEPS; end += 1) {
    const followMs = sumRange(window.ms, end, end + FILTER_FOLLOW_STEPS);
    if (followMs < FILTER_FOLLOW_MIN_MS) break;
    const beforeMs = sumRange(window.ms, FILTER_MIN_STEPS, end);
    if (beforeMs <= 0) continue;
    const before = sumRange(window.tokens, FILTER_MIN_STEPS, end) / beforeMs;
    const after = sumRange(window.tokens, end, end + FILTER_FOLLOW_STEPS) / followMs;
    if (before > largestDrop * after) {
      largestDrop = after > 0 ? before / after : Number.POSITIVE_INFINITY;
      steps = end;
    }
  }
  return steps;
}

/** Settlement-only adaptive backlog filter for the active TPS diagnostic. */
class ActiveFilter {
  #window: FilterWindow | null = null;
  tokens = 0;
  ms = 0;
  recoveryTokens = 0;
  recoveryMs = 0;

  add(batch: Batch): void {
    if (batch.opening || batch.recovery) {
      this.finish();
      this.#window = {
        at: batch.to,
        reference: this.ms >= FILTER_REFERENCE_MS ? this.tokens / this.ms : null,
        tokens: new Float64Array(FILTER_BINS),
        ms: new Float64Array(FILTER_BINS),
        afterStall: batch.recovery,
        laterTokens: 0,
        laterMs: 0,
      };
      if (batch.recovery) {
        this.recoveryTokens += batch.tokens;
        this.recoveryMs += batch.to - batch.start;
      }
      return;
    }
    const window = this.#window;
    if (window !== null && !addToFilter(window, batch)) {
      window.laterTokens += batch.tokens;
      window.laterMs += batch.to - batch.from;
    }
  }

  finish(): void {
    const window = this.#window;
    if (window === null) return;
    this.#window = null;
    const steps = filterSteps(window);
    this.tokens += sumRange(window.tokens, steps, FILTER_BINS) + window.laterTokens;
    this.ms += sumRange(window.ms, steps, FILTER_BINS) + window.laterMs;
    if (window.afterStall) {
      this.recoveryTokens += sumRange(window.tokens, 0, steps);
      this.recoveryMs += sumRange(window.ms, 0, steps);
    }
  }
}

export interface DeliverySample {
  readonly generationMs: number;
  readonly generatedTokens: number;
  readonly tps: number | null;
  readonly activeTps: number | null;
  readonly burstReason: BurstReason | null;
}

/**
 * Arrival-timed delivery state for one request. Batches are anchored at their
 * first fragment, so DSH's whole-millisecond timestamps merge same-millisecond
 * fragments and separate distinct milliseconds.
 */
export class SustainedDelivery {
  readonly #visible = new Evidence();
  readonly #leading = new Evidence();
  readonly #active = new ActiveFilter();
  #intervals: Batch[] = [];
  #head = 0;
  #tail: Batch | null = null;
  #firstVisible: Batch | null = null;
  #lastVisible = 0;
  #inStall = false;
  #arrivedThinking = 0;
  #firstThought = 0;
  #lastThought = 0;

  stallCount = 0;
  stallMs = 0;
  outputMs = 0;

  get inclusive(): boolean {
    return this.#leading.meets(this.#lastThought - this.#firstThought, this.#leading.tokens, true);
  }

  add(now: number, tokens: number, phase: number, thinking: boolean, origin: number): void {
    const previous = this.#tail;
    const samePhase = previous?.phase === phase;
    const gap = previous === null ? 0 : now - previous.to;
    const merged = previous !== null && samePhase && now - previous.start < BATCH_ANCHOR_MS;
    const recovery = !thinking && samePhase && gap >= STALL_MS;
    if (recovery) {
      this.stallMs += gap;
      if (!this.#inStall) this.stallCount += 1;
    } else if (!thinking && samePhase) {
      this.outputMs += gap;
    }
    this.#inStall = recovery;

    if (thinking && phase === 1 && this.#visible.batches === 0) {
      if (!samePhase) {
        this.#firstThought = origin;
        this.#leading.gap(now - origin, true);
      } else {
        this.#leading.gap(gap);
      }
      if (!merged) this.#leading.batches += 1;
      this.#leading.tokens += tokens;
      this.#lastThought = now;
    }

    if (!merged) {
      if (previous !== null && !previous.thinking) this.#active.add(previous);
      const inclusive = this.inclusive;
      const from =
        !thinking && !inclusive
          ? this.#visible.batches > 0
            ? this.#lastVisible
            : origin
          : (previous?.to ?? origin);
      const batch: Batch = {
        phase,
        thinking,
        start: now,
        from,
        to: now,
        tokens,
        opening: !samePhase,
        recovery,
      };
      this.#tail = batch;
      this.#intervals.push(batch);
      if (!thinking) {
        this.#firstVisible ??= batch;
        this.#visible.batches += 1;
      }
      const cutoff = now - WINDOW_MS;
      while (
        this.#head < this.#intervals.length &&
        (this.#intervals[this.#head]?.to ?? now) <= cutoff
      ) {
        this.#head += 1;
      }
      if (this.#head >= 64) {
        this.#intervals.splice(0, this.#head);
        this.#head = 0;
      }
    } else if (previous !== null) {
      previous.tokens += tokens;
      previous.to = now;
    }

    if (thinking) {
      this.#arrivedThinking += tokens;
      return;
    }
    this.#visible.tokens += tokens;
    if (this.#visible.batches > 1) this.#visible.gap(now - this.#lastVisible);
    this.#lastVisible = now;
  }

  #sample(
    totalOutput: number,
    visibleBasis: number,
    guard: boolean,
  ): {
    generationMs: number;
    generatedTokens: number;
    tps: number | null;
    burstReason: BurstReason | null;
  } {
    const inclusive = this.inclusive;
    const firstVisible = this.#firstVisible;
    const visible = this.#visible;
    const tail = this.#tail;
    const visibleSpan = firstVisible === null ? 0 : this.#lastVisible - firstVisible.to;
    const generationMs =
      inclusive && tail !== null
        ? tail.to - this.#firstThought
        : visible.tokens > 0
          ? visibleSpan
          : 0;
    const generatedTokens = inclusive
      ? totalOutput
      : firstVisible !== null && visible.tokens > 0
        ? (visibleBasis * (visible.tokens - firstVisible.tokens)) / visible.tokens
        : 0;
    const rate = generationMs > 0 ? (generatedTokens * 1000) / generationMs : 0;
    let burstReason: BurstReason | null = null;
    if (guard && (inclusive || visibleBasis >= FALLBACK_MIN_TOKENS)) {
      if (!inclusive && (visible.gaps === 0 || (visible.batches < 5 && visibleSpan < 50))) {
        burstReason = "few-batches";
      } else if (rate > MAX_TPS) {
        burstReason = "rate";
      }
    }
    const eligible = inclusive || visible.meets(generationMs, generatedTokens, false);
    const tps = burstReason === null && eligible && rate > 0 && Number.isFinite(rate) ? rate : null;
    return { generationMs, generatedTokens, tps, burstReason };
  }

  live(now: number, outFactor: number, thinkFactor: number, leadingOpen: boolean): number | null {
    const thinkingTokens = this.#arrivedThinking * thinkFactor;
    const visibleTokens = this.#visible.tokens * outFactor;
    const sample = this.#sample(visibleTokens + thinkingTokens, visibleTokens, true);
    if (sample.tps === null) return null;
    if (leadingOpen) {
      const span = now - this.#firstThought;
      return span > 0 ? (thinkingTokens * 1000) / span : null;
    }
    const inclusive = this.inclusive;
    const start = Math.max(
      now - WINDOW_MS,
      inclusive ? this.#firstThought : (this.#firstVisible?.to ?? now),
    );
    let tokens = 0;
    for (let i = this.#head; i < this.#intervals.length; i += 1) {
      const batch = this.#intervals[i];
      if (batch === undefined) continue;
      if (batch.to <= start && batch.from < batch.to) continue;
      if (!inclusive && (batch.thinking || batch === this.#firstVisible)) continue;
      if (batch.to <= now - WINDOW_MS) continue;
      const share = batch.from >= start ? 1 : (batch.to - start) / (batch.to - batch.from);
      tokens += share * batch.tokens * (batch.thinking ? thinkFactor : outFactor);
    }
    const span = now - start;
    return span > 0 ? (tokens * 1000) / span : null;
  }

  settle(
    totalOutput: number,
    visibleBasis: number,
    breakdown: number | undefined,
    estimateFactor: number,
    settled: boolean,
  ): DeliverySample {
    const tail = this.#tail;
    if (tail !== null && !tail.thinking) this.#active.add(tail);
    this.#active.finish();
    const inclusive = this.inclusive;
    const sample = this.#sample(totalOutput, visibleBasis, settled);
    let ms = this.#active.ms;
    let tokens =
      this.#visible.tokens > 0 ? (visibleBasis * this.#active.tokens) / this.#visible.tokens : 0;
    if (inclusive) {
      ms = sample.generationMs - this.stallMs - this.#active.recoveryMs;
      const share =
        this.#visible.tokens > 0 ? this.#active.recoveryTokens / this.#visible.tokens : 0;
      const removed =
        breakdown !== undefined
          ? (totalOutput - breakdown) * share
          : Math.min(this.#active.recoveryTokens * estimateFactor, totalOutput * share);
      tokens = totalOutput - removed > 1e-9 ? totalOutput - removed : 0;
    }
    const filtered = ms >= 1000 ? (tokens * 1000) / ms : 0;
    const activeTps =
      sample.tps !== null && filtered > 0 && Number.isFinite(filtered) ? filtered : null;
    return { ...sample, activeTps };
  }
}
