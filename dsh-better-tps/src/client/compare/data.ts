import { useCallback, useEffect, useState } from "react";

import {
  COMPARE_ENDPOINT,
  type CompareRequest,
  type ModelComparison,
} from "../../shared/comparison.ts";
import type { ConnectionFace } from "../contracts.ts";

/** How many days back to look, today included; `null` looks at everything. */
export type Period = 7 | 30 | null;

export type Compare = (period: Period) => Promise<readonly ModelComparison[]>;

/** The first moment of the last `days` calendar days, today included, in the browser's time zone. */
export function startOfDays(days: number): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).getTime();
}

export function createCompare(connection: ConnectionFace): Compare {
  return async (period) => {
    const request: CompareRequest = {
      since: period === null ? 0 : startOfDays(period),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const answer = await connection.rpc.call("/api", COMPARE_ENDPOINT, request);
    if (!answer.ok) throw new Error(answer.error?.message ?? "the comparison failed");
    return answer.value as readonly ModelComparison[];
  };
}

interface Reading {
  /** The latest answer, kept while the next one loads. */
  readonly models: readonly ModelComparison[] | null;
  readonly status: "loading" | "ready" | "failed";
}

export function useComparison(
  compare: Compare,
  period: Period,
): Reading & { readonly retry: () => void } {
  const [reading, setReading] = useState<Reading>({ models: null, status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setReading(({ models }) => ({ models, status: "loading" }));
    compare(period).then(
      (models) => current && setReading({ models, status: "ready" }),
      () => current && setReading({ models: null, status: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [compare, period, attempt]);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { ...reading, retry };
}
