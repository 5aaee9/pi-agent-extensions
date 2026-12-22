import type { Ratios } from "../shared/average.ts";
import { RequestMeter, type LiveFigures } from "../shared/meter.ts";
import type { EventEntry, EventWindow } from "./contracts.ts";

/** Follows a session's events and measures the request in flight. */
export class LiveTracker {
  #request: { turn: number; step: number; meter: RequestMeter } | null = null;
  /** Host time minus the browser's monotonic time. */
  #offset: number | null = null;
  #lastAt = 0;

  get inFlight(): boolean {
    return this.#request !== null;
  }

  /** Read everything loaded, on opening a session or after a reconnect. */
  reset(entries: readonly EventEntry[]): void {
    this.#request = null;
    for (const entry of entries) this.#read(entry);
  }

  /** Follow one change of the event window. */
  follow({ change }: EventWindow): void {
    if (change.kind === "replace") {
      this.reset(change.entries);
    } else if (change.kind === "append") {
      for (const entry of change.entries) {
        // The least delayed event so far gives the best estimate of the Host's clock.
        const offset = entry.event.time - performance.now();
        this.#offset = Math.max(this.#offset ?? offset, offset);
        this.#read(entry);
      }
    } else if (change.kind === "settle-assistant" && change.entry !== undefined) {
      this.#read(change.entry);
    }
  }

  /** Current Host time. Before the first live event only the wall clock can tell it. */
  now(): number {
    const now = this.#offset === null ? Date.now() : performance.now() + this.#offset;
    return Math.max(now, this.#lastAt);
  }

  figures(ratios: Ratios): LiveFigures | null {
    return this.#request?.meter.live(this.now(), ratios) ?? null;
  }

  #read({ event }: EventEntry): void {
    this.#lastAt = Math.max(this.#lastAt, event.time);
    switch (event.type) {
      case "step/start":
        this.#start(event.data.turn, event.data.step, event.time);
        return;
      case "assistant/attempt":
      case "llm/retry-started":
        if (this.#isCurrent(event.data)) {
          this.#start(event.data.turn, event.data.step, event.time);
        }
        return;
      case "compaction/end":
        if (this.#request !== null && this.#request.turn === event.data.turn) {
          this.#start(this.#request.turn, this.#request.step, event.time);
        }
        return;
      case "assistant/live-chunk":
        if (this.#isCurrent(event.data)) this.#request?.meter.push(event.time, event.data.chunk);
        return;
      case "assistant/message":
      case "step/end":
      case "turn/end":
        this.#request = null;
        return;
    }
  }

  #start(turn: number, step: number, time: number): void {
    this.#request = { turn, step, meter: new RequestMeter(time) };
  }

  #isCurrent(position: { readonly turn: number; readonly step: number }): boolean {
    return this.#request?.turn === position.turn && this.#request.step === position.step;
  }
}
