import { z } from "zod";

const count = z.number().nonnegative();
const optional = count.nullable();
const added = optional.default(null);
const burstReasonSchema = z.enum(["few-batches", "rate"]);

/** Decode a request entry written before the sustained basis had boolean bursts. */
function normalizeLegacyBurst(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (typeof record.burst === "boolean") return record;
  const legacy = record.burst;
  if (legacy !== null && legacy !== "few-batches" && legacy !== "rate" && legacy !== "cluster") {
    return record;
  }
  const { burst: _burst, ...rest } = record;
  return {
    ...rest,
    burst: legacy !== null,
    burstReason: legacy === "few-batches" || legacy === "rate" ? legacy : null,
  };
}

/** One measured model request, as stored. Durations are milliseconds. */
export const requestRecordSchema = z.preprocess(
  normalizeLegacyBurst,
  z.object({
    provider: z.string(),
    model: z.string(),
    startedAt: count,
    outcome: z.enum(["completed", "aborted"]),
    /** Whether the reply counts as delivered in bursts rather than streamed. */
    burst: z.boolean(),
    /** Why the reply counts as a burst. */
    burstReason: burstReasonSchema.nullable().default(null),
    /** Marks records measured with sustained delivery timing. */
    rateBasis: z.literal("sustained").nullable().default(null),
    ttftMs: optional,
    /** Time to the first text or tool-argument fragment. */
    ttftTextMs: optional,
    elapsedMs: count,
    thinkingMs: count,
    outputMs: count,
    /** Sustained timing numerator and denominator; null on legacy records. */
    generationMs: added,
    generatedTokens: added,
    /** Settled speed, thinking included. */
    tps: optional,
    /** Filtered sustained diagnostic; the adaptive backlog filter affects only this. */
    activeTps: added,
    outputTps: optional,
    thinkingTps: optional,
    /** Total output over whole request time, for bursts and diagnostics. */
    endToEndTps: added,
    /** Stalled time divided by positive sustained time. */
    stallRatio: count.max(1).nullable().default(null),
    /** Output tokens over the whole request time; set for bursts and unrated replies. */
    throughputTps: optional,
    thinking: z.enum(["none", "hidden", "streamed"]),
    /** Whether token counts are estimates because the provider reported no usage. */
    estimated: z.boolean(),
    inputTokens: optional,
    cacheReadTokens: optional,
    cacheWriteTokens: optional,
    outputTokens: count,
    /** Output without thinking. */
    visibleTokens: count,
    thinkingTokens: optional,
    fragments: count,
    stalls: count,
    stallMs: count,
  }),
);
export type RequestRecord = z.infer<typeof requestRecordSchema>;
export type BurstReason = NonNullable<RequestRecord["burstReason"]>;

/** Everything measured in one turn, as stored. */
export const turnRecordSchema = z.object({
  turn: count,
  startedAt: count,
  elapsedMs: count,
  completed: z.boolean(),
  requests: z.array(requestRecordSchema),
});
export type TurnRecord = z.infer<typeof turnRecordSchema>;

const averageSchema = z.object({ count, value: count });
const ratiosSchema = z.object({ output: optional, thinking: optional });

export const modelFiguresSchema = z.object({
  provider: z.string(),
  model: z.string(),
  tps: averageSchema.nullable(),
  throughput: averageSchema.nullable(),
  ttftMs: averageSchema.nullable(),
  ratios: ratiosSchema,
});
/** Averages and calibration of one provider and model within a session. */
export type ModelFigures = z.infer<typeof modelFiguresSchema>;

export const totalsSchema = z.object({
  turns: count,
  elapsedMs: count,
  requests: count,
  inputTokens: count,
  cacheReadTokens: count,
  visibleTokens: count,
  thinkingTokens: count,
});
/** Sums over every measured turn of the session. */
export type Totals = z.infer<typeof totalsSchema>;

export const viewSchema = z.object({
  /** Figures of the model serving the latest request. */
  model: modelFiguresSchema.nullable(),
  /** The turn in progress. */
  turn: z.object({ startedAt: count, requests: count, visibleTokens: count }).nullable(),
  /** Whether the last measured turn completed. */
  completed: z.boolean().nullable(),
  totals: totalsSchema.nullable(),
});
/** What the browser half receives. */
export type BetterTpsView = z.infer<typeof viewSchema>;
