import type { SessionId } from "@deepseek-ai/dsh-session/types";
import { defineDomain, domainTable, type Domain } from "@deepseek-ai/dsh-storage-domain";
import { z } from "zod";

import { turnRecordSchema, type TurnRecord } from "../shared/telemetry.ts";

const sessionRecordsSchema = z.object({ turns: z.array(turnRecordSchema) });

/** Stored turn records, one document per session. */
export const recordsDomain = defineDomain({
  name: "better_tps",
  version: 1,
  layout: "per-record",
  invalidRecords: "backup-and-skip",
  tables: {
    sessions: domainTable<SessionId, z.infer<typeof sessionRecordsSchema>>(sessionRecordsSchema),
  },
});

type RecordsDomain = Domain<typeof recordsDomain>;

/** Appends turn records one write at a time, so each write sees the one before it. */
export class RecordStore {
  readonly #domain: Promise<RecordsDomain>;
  readonly #onError: (error: unknown) => void;
  #tail: Promise<void> = Promise.resolve();

  /** @param domain - may still be opening; records wait for it. */
  constructor(domain: Promise<RecordsDomain>, onError: (error: unknown) => void) {
    this.#domain = domain;
    this.#onError = onError;
    this.#enqueue(async () => {
      await domain;
    });
  }

  append(id: SessionId, record: TurnRecord): void {
    this.#enqueue(async () => {
      const table = (await this.#domain).table("sessions");
      await table.put(id, { turns: [...(table.get(id)?.turns ?? []), record] });
    });
  }

  /** Every stored turn of every session, including the writes accepted so far. */
  async turns(): Promise<TurnRecord[]> {
    await this.#tail;
    const sessions = [...(await this.#domain).table("sessions").entries()];
    return sessions.flatMap(([, { turns }]) => turns);
  }

  /** Finish the accepted writes, then release the storage. */
  async close(): Promise<void> {
    this.#enqueue(async () => {
      await (await this.#domain).close();
    });
    await this.#tail;
  }

  #enqueue(write: () => Promise<void>): void {
    this.#tail = this.#tail.then(write).catch(this.#onError);
  }
}
