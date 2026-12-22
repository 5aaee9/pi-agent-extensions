import type { Context } from "@deepseek-ai/cordis";
import type {} from "@deepseek-ai/dsh-session-store";

import { betterTpsProjection } from "./src/host/projection.ts";
import { RecordStore, recordsDomain } from "./src/host/records.ts";

export type { BetterTpsView, RequestRecord, TurnRecord } from "./src/shared/telemetry.ts";
export type {} from "./src/shared/projection-key.ts";
export { recordsDomain } from "./src/host/records.ts";

export const name = "better-tps";
export const inject = ["sessionProjections"] as const;

/** Serve each session's speed figures and, where DSH has storage, keep one record per turn. */
export async function apply(ctx: Context): Promise<void> {
  const projection = await ctx.sessionProjections.register(betterTpsProjection);
  ctx.inject(["storageDomain"], (storage) => {
    const records = new RecordStore(storage.storageDomain.open(recordsDomain), (error) => {
      storage.logger.warn(`turn records are not stored: ${String(error)}`);
    });
    storage.effect(() => () => records.close());
    storage.on("session/event", (session, event) => {
      if (event.type !== "turn/end") return;
      const { finished } = projection.stateOf(session);
      if (finished?.turn === event.data.turn) records.append(session.id, finished);
    });
  });
}
