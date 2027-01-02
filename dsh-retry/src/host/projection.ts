/**
 * Folds a session's durable log into the retry view the dock pill, history
 * dialog, and Settings page read. The only inputs are committed session events:
 * the existing `llm/retry` / `llm/retry-started` records this plugin and the
 * built-in executor both write, plus the turn/step/assistant boundaries that
 * decide each retry's outcome.
 *
 * @module @indexyz/dsh-retry/src/host/projection
 */
import type {} from "@deepseek-ai/dsh-llm-retry";
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import type { ProjectionDefinition } from "@deepseek-ai/dsh-session-projection";
import { z } from "zod";

import { PROJECTION_KEY } from "../shared/projection-key.ts";
import {
  EMPTY_RETRY_VIEW,
  retryViewSchema,
  type ActiveRetry,
  type RetryEntry,
  type RetryOutcome,
  type RetryView,
} from "../shared/view.ts";

type EventOf<T extends SessionEvent["type"]> = Extract<SessionEvent, { type: T }>;

/** Persisted projection state: the view plus the open location it is folding. */
export interface RetryState {
  readonly view: RetryView;
  /** The open step's `(turn, step)` and whether an assistant message closed it. */
  readonly open: { readonly turn: number; readonly step: number } | null;
}

const INITIAL: RetryState = Object.freeze({ view: EMPTY_RETRY_VIEW, open: null });

const stateSchema: z.ZodType<RetryState> = z.object({
  view: retryViewSchema,
  open: z
    .object({ turn: z.number().int().nonnegative(), step: z.number().int().nonnegative() })
    .nullable(),
});

/** The user's calendar day for a timestamp, `YYYY-MM-DD`. */
function dayOf(time: number): string {
  return new Intl.DateTimeFormat("sv-SE", { dateStyle: "short" }).format(new Date(time));
}

function withEntry(entries: readonly RetryEntry[], updated: RetryEntry): readonly RetryEntry[] {
  return entries.map((entry) =>
    entry.retryId === updated.retryId && entry.retry === updated.retry ? updated : entry,
  );
}

/** Mark the newest not-yet-settled entry with `state`, leaving settled entries alone. */
function settleLatest(state: RetryState, outcome: RetryOutcome): RetryState {
  const { entries } = state.view;
  let index = entries.length - 1;
  while (
    index >= 0 &&
    entries[index]?.state !== "scheduled" &&
    entries[index]?.state !== "started"
  ) {
    index -= 1;
  }
  const target = entries[index];
  if (target === undefined) return state;
  const updated = { ...target, state: outcome };
  const view: RetryView = {
    ...state.view,
    active: null,
    entries: withEntry(entries, updated),
  };
  return { ...state, view };
}

function recordRetry(state: RetryState, event: EventOf<"llm/retry">): RetryState {
  // A newer scheduled retry means whatever attempt the previous open entry
  // represented has already failed; settle it before appending the new one.
  const settled = settleLatest(state, "failed");
  const data = event.data;
  const entry: RetryEntry = {
    retryId: String(data.retryId),
    turn: data.turn,
    step: data.step,
    provider: data.provider,
    retry: data.retry,
    maxRetries: data.mode === "normal" ? data.maxRetries : data.retry + 1,
    delayMs: Math.max(0, data.delayMs),
    time: event.time,
    code: data.failure.code,
    message: data.failure.message,
    state: "scheduled",
  };
  const entries = [...settled.view.entries, entry];
  const day = dayOf(event.time);
  const byDay = {
    ...settled.view.totals.byDay,
    [day]: (settled.view.totals.byDay[day] ?? 0) + 1,
  };
  const turns = new Set(entries.map((item) => item.turn)).size;
  const active: ActiveRetry = {
    retry: entry.retry,
    maxRetries: entry.maxRetries,
    turn: entry.turn,
    step: entry.step,
    retryId: entry.retryId,
  };
  const view: RetryView = {
    active,
    entries,
    totals: { retries: entries.length, turns, byDay },
    lastFailure: { code: entry.code, message: entry.message, time: event.time },
  };
  return { view, open: { turn: entry.turn, step: entry.step } };
}

function markStarted(state: RetryState, event: EventOf<"llm/retry-started">): RetryState {
  const { retryId, retry, turn, step } = event.data;
  const index = state.view.entries.findIndex(
    (entry) =>
      entry.retryId === String(retryId) &&
      entry.retry === retry &&
      entry.turn === turn &&
      entry.step === step,
  );
  const target = index < 0 ? undefined : state.view.entries[index];
  if (target === undefined) return state;
  const updated: RetryEntry = { ...target, state: "started" };
  const entries = [...state.view.entries];
  entries[index] = updated;
  const view: RetryView = {
    ...state.view,
    active: state.view.active,
    entries,
  };
  return { ...state, view, open: { turn, step } };
}

function fold(state: RetryState, event: SessionEvent): RetryState {
  switch (event.type) {
    case "llm/retry":
      return recordRetry(state, event);
    case "llm/retry-started":
      return markStarted(state, event);
    case "step/start":
      return { ...state, open: { turn: event.data.turn, step: event.data.step } };
    case "assistant/message": {
      // A finalized assistant message closes the open step's request(s) as successful.
      if (
        state.open === null ||
        state.open.turn !== event.data.turn ||
        state.open.step !== event.data.step
      ) {
        return state;
      }
      const settled = settleLatest(state, "succeeded");
      return settled === state ? state : { ...settled, open: null };
    }
    case "step/end": {
      // A step closing without an assistant message and without a pending retry
      // leaves any started retry's real outcome to the turn ending.
      if (
        state.open === null ||
        state.open.turn !== event.data.turn ||
        state.open.step !== event.data.step
      ) {
        return state;
      }
      return { ...state, open: null };
    }
    case "turn/end": {
      const kind = event.data.reason.kind;
      let next = state;
      if (kind === "error") next = settleLatest(state, "failed");
      else if (kind === "completed" || kind === "max-tokens" || kind === "blocked") {
        next = settleLatest(state, "succeeded");
      } else if (kind === "aborted" || kind === "interrupted") {
        next = settleLatest(state, "cancelled");
      }
      if (next.view.active === null && state.view.active === null) return next;
      return {
        ...next,
        view: { ...next.view, active: null },
        open: null,
      };
    }
    default:
      return state;
  }
}

/** Folds a session's retry events into its per-session retry view. */
export const retryProjection = {
  key: PROJECTION_KEY,
  stateVersion: 1,
  stateSchema,
  init: (): RetryState => INITIAL,
  apply(state: RetryState, event: SessionEvent): RetryState {
    try {
      return fold(state, event);
    } catch {
      // A malformed stored event must not stop this projection for the session.
      return state;
    }
  },
  wire: {
    viewSchema: retryViewSchema,
    view: (state: RetryState): RetryView => state.view,
    summary: false,
  },
} satisfies ProjectionDefinition<typeof PROJECTION_KEY, RetryState>;
