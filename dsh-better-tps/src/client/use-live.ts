import { useEffect, useState } from "react";

import type { Ratios } from "../shared/average.ts";
import type { LiveFigures } from "../shared/meter.ts";
import type { SessionsFace } from "./contracts.ts";
import { LiveTracker } from "./tracker.ts";

const REFRESH_MS = 250;

/** What the status line needs beyond the Host's projection. */
export interface LiveReading {
  readonly request: LiveFigures | null;
  /** Host time of the reading. */
  readonly now: number;
}

/**
 * Live figures of a session, refreshed at most every {@link REFRESH_MS} and only
 * while a request is in flight or a turn is open.
 */
export function useLive(
  sessions: SessionsFace,
  sessionId: string,
  turnOpen: boolean,
  ratios: Ratios,
): LiveReading {
  const [tracker] = useState(() => new LiveTracker());
  const [, setRefreshes] = useState(0);

  useEffect(() => {
    const source = sessions.binding(sessionId)?.eventSource;
    let timer: number | undefined;
    let refreshedAt = -REFRESH_MS;
    const refresh = (): void => {
      timer = undefined;
      refreshedAt = performance.now();
      setRefreshes((count) => count + 1);
      if (turnOpen || tracker.inFlight) schedule();
    };
    const schedule = (): void => {
      timer ??= window.setTimeout(refresh, refreshedAt + REFRESH_MS - performance.now());
    };
    tracker.reset(source?.getSnapshot().entries ?? []);
    schedule();
    const unsubscribe = source?.subscribe(() => {
      const wasInFlight = tracker.inFlight;
      tracker.follow(source.getSnapshot());
      if (wasInFlight || tracker.inFlight) schedule();
    });
    return () => {
      unsubscribe?.();
      window.clearTimeout(timer);
    };
  }, [sessions, sessionId, turnOpen, tracker]);

  return { request: tracker.figures(ratios), now: tracker.now() };
}
