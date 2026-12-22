import { z } from "zod";

const count = z.number().nonnegative();
const optional = count.nullable();

/** One measured model request, as stored. Durations are milliseconds. */
export const requestRecordSchema = z.object({
  provider: z.string(),
  model: z.string(),
  startedAt: count,
  outcome: z.enum(["completed", "aborted"]),
  /** Why the reply counts as delivered in bursts rather than streamed. */
  burst: z.enum(["few-batches", "cluster", "rate"]).nullable(),
  ttftMs: optional,
  /** Time to the first text or tool-argument fragment. */
  ttftTextMs: optional,
  elapsedMs: count,
  thinkingMs: count,
  outputMs: count,
  /** Settled speed, thinking included. */
  tps: optional,
  outputTps: optional,
  thinkingTps: optional,
  /** Output tokens over the whole request time; set for bursts only. */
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
});
export type RequestRecord = z.infer<typeof requestRecordSchema>;
export type BurstReason = NonNullable<RequestRecord["burst"]>;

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
