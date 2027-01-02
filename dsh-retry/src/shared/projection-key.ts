/**
 * Projection key and module augmentation for the retry view. The key matches
 * the Host projection registration and the `useProjection("dshRetry")` call in
 * the browser half.
 *
 * @module @indexyz/dsh-retry/src/shared/projection-key
 */
import type { SessionProjectionSummaryExcluded } from "@deepseek-ai/dsh-session-projection/types";

import type { RetryView } from "./view.ts";

/** Key under which the Host serves this package's retry view of a session. */
export const PROJECTION_KEY = "dshRetry";

declare module "@deepseek-ai/dsh-session-projection/types" {
  interface SessionProjectionMap {
    /** Per-session retry history; left out of session summaries. */
    dshRetry: SessionProjectionSummaryExcluded<RetryView>;
  }
}
