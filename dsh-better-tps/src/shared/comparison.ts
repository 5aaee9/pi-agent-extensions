/** What the model speed page asks of the host half, and what it gets back. */

/** Channel-relative endpoint on DSH's authenticated Connection API. */
export const COMPARE_ENDPOINT = "better-tps/compare";

/** A model is ranked by a figure only once this many requests have it. */
export const MIN_SAMPLES = 10;

export interface CompareRequest {
  /** Leave out requests that started before this time; 0 takes all of them. */
  readonly since: number;
  /** IANA time zone in which requests are grouped into days. */
  readonly timeZone: string;
}

/** The median of a figure and the range that holds the middle 80 % of requests. */
export interface Spread {
  readonly count: number;
  readonly low: number;
  readonly median: number;
  readonly high: number;
}

/** Medians of one calendar day; `null` where no request had the figure. */
export interface DayFigures {
  /** `YYYY-MM-DD` */
  readonly day: string;
  readonly tps: number | null;
  readonly ttftMs: number | null;
}

/** Completed requests of one provider and model, over every stored session. */
export interface ModelComparison {
  readonly provider: string;
  readonly model: string;
  readonly requests: number;
  /** Requests whose reply came in bursts, so that it has no speed. */
  readonly bursts: number;
  /** Pauses while a reply was being streamed, summed over all requests. */
  readonly stalls: number;
  readonly lastUsedAt: number;
  readonly tps: Spread | null;
  readonly ttftMs: Spread | null;
  readonly outputTps: number | null;
  readonly thinkingTps: number | null;
  /** Days with at least one request, oldest first. */
  readonly days: readonly DayFigures[];
}
