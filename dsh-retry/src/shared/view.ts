/**
 * The retry view a session's durable log folds into. Declared in one place so
 * the Host projection, its wire schema, and the browser half agree on the shape.
 *
 * @module @indexyz/dsh-retry/src/shared/view
 */
import { z } from "zod";

/** One retried model attempt, as the session log records it. */
export interface RetryEntry {
  readonly retryId: string;
  readonly turn: number;
  readonly step: number;
  readonly provider: string;
  /** 1-based retry number within its chain. */
  readonly retry: number;
  readonly maxRetries: number;
  /** Local delay chosen when the retry was scheduled. */
  readonly delayMs: number;
  /** Epoch milliseconds when the retry was scheduled. */
  readonly time: number;
  /** Failure code that caused the retry (e.g. `PI_AI_ERROR`). */
  readonly code: string;
  /** Human-readable failure message. */
  readonly message: string;
  /** Where the retry is in its life. */
  readonly state: RetryOutcome;
}

/** Lifecycle of one retry entry. */
export type RetryOutcome = "scheduled" | "started" | "succeeded" | "failed" | "cancelled";

/** The retry currently being waited on or re-sent, if any. */
export interface ActiveRetry {
  readonly retry: number;
  readonly maxRetries: number;
  readonly turn: number;
  readonly step: number;
  readonly retryId: string;
}

/** Per-session retry overview for the dock pill, dialog, and Settings page. */
export interface RetryView {
  /** The retry scheduled or in flight now, or `null` between retries. */
  readonly active: ActiveRetry | null;
  /** Every recorded retry, oldest first. */
  readonly entries: readonly RetryEntry[];
  /** Aggregates over the whole log. */
  readonly totals: {
    readonly retries: number;
    /** Distinct turn numbers that had at least one retry. */
    readonly turns: number;
    /** Retry count per local calendar day (`YYYY-MM-DD`), for the chart. */
    readonly byDay: Readonly<Record<string, number>>;
  };
  /** The newest failure that caused a retry, or `null` when none. */
  readonly lastFailure: {
    readonly code: string;
    readonly message: string;
    readonly time: number;
  } | null;
}

/** Initial view for a session with no retry history. */
export const EMPTY_RETRY_VIEW: RetryView = Object.freeze({
  active: null,
  entries: Object.freeze([]),
  totals: Object.freeze({ retries: 0, turns: 0, byDay: Object.freeze({}) }),
  lastFailure: null,
});

const retryOutcomeSchema = z.enum(["scheduled", "started", "succeeded", "failed", "cancelled"]);

/** Validates the wire payload before it leaves the Host and after it reaches the client. */
export const retryEntrySchema: z.ZodType<RetryEntry> = z.object({
  retryId: z.string(),
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  provider: z.string(),
  retry: z.number().int().positive(),
  maxRetries: z.number().int().nonnegative(),
  delayMs: z.number().finite().nonnegative(),
  time: z.number(),
  code: z.string(),
  message: z.string(),
  state: retryOutcomeSchema,
});

export const activeRetrySchema: z.ZodType<ActiveRetry> = z.object({
  retry: z.number().int().positive(),
  maxRetries: z.number().int().nonnegative(),
  turn: z.number().int().nonnegative(),
  step: z.number().int().nonnegative(),
  retryId: z.string(),
});

export const retryViewSchema: z.ZodType<RetryView> = z.object({
  active: activeRetrySchema.nullable(),
  entries: z.array(retryEntrySchema),
  totals: z.object({
    retries: z.number().int().nonnegative(),
    turns: z.number().int().nonnegative(),
    byDay: z.record(z.string(), z.number().int().nonnegative()),
  }),
  lastFailure: z.object({ code: z.string(), message: z.string(), time: z.number() }).nullable(),
});
