import type { SessionProjectionSummaryExcluded } from "@deepseek-ai/dsh-session-projection/types";

import type { BetterTpsView } from "./telemetry.ts";

/** Key under which the Host serves this package's view of a session. */
export const PROJECTION_KEY = "betterTps";

declare module "@deepseek-ai/dsh-session-projection/types" {
  interface SessionProjectionMap {
    /** Speed averages and totals; left out of the session list, which shows none of them. */
    betterTps: SessionProjectionSummaryExcluded<BetterTpsView>;
  }
}
