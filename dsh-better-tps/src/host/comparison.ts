import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-client-connection";
import { z } from "zod";

import {
  COMPARE_ENDPOINT,
  type CompareRequest,
  type ModelComparison,
  type Spread,
} from "../shared/comparison.ts";
import type { RequestRecord, TurnRecord } from "../shared/telemetry.ts";

const MAX_REQUEST_BYTES = 4096;

function isTimeZone(value: string): boolean {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: value }));
  } catch {
    return false;
  }
}

/** The envelope DSH's browser half of the Connection wraps every call in. */
const envelopeSchema = z.object({
  type: z.literal("client-request"),
  rpcId: z.string(),
  method: z.literal(COMPARE_ENDPOINT),
  payload: z.object({
    since: z.number().nonnegative(),
    timeZone: z.string().max(64).refine(isTimeZone),
  }),
});

function parseEnvelope(raw: string): z.infer<typeof envelopeSchema> | undefined {
  try {
    return envelopeSchema.safeParse(JSON.parse(raw)).data;
  } catch {
    return undefined;
  }
}

type Figure = "tps" | "ttftMs" | "outputTps" | "thinkingTps";

function spreadOf(requests: readonly RequestRecord[], figure: Figure): Spread | null {
  const values = requests
    .map((request) => request[figure])
    .filter((value) => value !== null)
    .toSorted((a, b) => a - b);
  if (values.length === 0) return null;
  const quantile = (share: number): number => {
    const position = share * (values.length - 1);
    const below = values[Math.floor(position)] ?? 0;
    const above = values[Math.ceil(position)] ?? below;
    return below + (above - below) * (position % 1);
  };
  return {
    count: values.length,
    low: quantile(0.1),
    median: quantile(0.5),
    high: quantile(0.9),
  };
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}

/** Summarise stored requests per provider and model. Interrupted ones are left out. */
function compareModels(
  turns: readonly TurnRecord[],
  { since, timeZone }: CompareRequest,
): ModelComparison[] {
  const completed = turns
    .flatMap((turn) => turn.requests)
    .filter(({ outcome, startedAt }) => outcome === "completed" && startedAt >= since);
  // Swedish dates are written YYYY-MM-DD, which also sorts by time.
  const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" });
  const models = groupBy(completed, ({ provider, model }) => JSON.stringify([provider, model]));
  return [...models.values()].flatMap((requests) => {
    const [first] = requests;
    if (first === undefined) return [];
    const sustained = requests.filter(({ rateBasis }) => rateBasis === "sustained");
    const days = groupBy(requests, ({ startedAt }) => dayFormat.format(startedAt));
    return {
      provider: first.provider,
      model: first.model,
      requests: requests.length,
      bursts: requests.filter(({ burst }) => burst).length,
      stalls: requests.reduce((total, { stalls }) => total + stalls, 0),
      lastUsedAt: requests.reduce((latest, { startedAt }) => Math.max(latest, startedAt), 0),
      tps: spreadOf(sustained, "tps"),
      ttftMs: spreadOf(requests, "ttftMs"),
      outputTps: spreadOf(sustained, "outputTps")?.median ?? null,
      thinkingTps: spreadOf(sustained, "thinkingTps")?.median ?? null,
      days: [...days]
        .map(([day, ofDay]) => ({
          day,
          tps:
            spreadOf(
              ofDay.filter(({ rateBasis }) => rateBasis === "sustained"),
              "tps",
            )?.median ?? null,
          ttftMs: spreadOf(ofDay, "ttftMs")?.median ?? null,
        }))
        .toSorted((a, b) => a.day.localeCompare(b.day)),
    };
  });
}

/** Serve the comparison to the authenticated browser half. */
export function serveComparison(ctx: Context, readTurns: () => Promise<TurnRecord[]>): void {
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: `/api/${COMPARE_ENDPOINT}`,
        methods: ["POST"],
        requestBody: "buffered",
        fetch: async (request) => {
          const raw = await request.text();
          if (Buffer.byteLength(raw, "utf8") > MAX_REQUEST_BYTES) {
            return new Response("request too large", { status: 413 });
          }
          const call = parseEnvelope(raw);
          if (call === undefined) return new Response("bad request", { status: 400 });
          const result = await readTurns().then(
            (turns) => ({ ok: true, value: compareModels(turns, call.payload) }),
            (error: unknown) => ({
              ok: false,
              error: { code: "better-tps/failed", message: String(error), details: {} },
            }),
          );
          return Response.json(
            { type: "server-response", rpcId: call.rpcId, result },
            { headers: { "cache-control": "no-store" } },
          );
        },
      }),
    "dsh-better-tps: model comparison",
  );
}
