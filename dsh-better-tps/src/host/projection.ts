import { expandAssistantStream } from "@deepseek-ai/dsh-llm";
// These merge the compaction and retry events into the session event map.
import type {} from "@deepseek-ai/dsh-compaction/types";
import type {} from "@deepseek-ai/dsh-llm-retry";
import type { SessionEvent } from "@deepseek-ai/dsh-session";
import type { ProjectionDefinition } from "@deepseek-ai/dsh-session-projection";
import { z } from "zod";

import { addRatios, addSample, NO_RATIOS } from "../shared/average.ts";
import { RequestMeter } from "../shared/meter.ts";
import { PROJECTION_KEY } from "../shared/projection-key.ts";
import {
  modelFiguresSchema,
  requestRecordSchema,
  turnRecordSchema,
  viewSchema,
  type BetterTpsView,
  type ModelFigures,
  type RequestRecord,
  type Totals,
  type TurnRecord,
} from "../shared/telemetry.ts";

type EventOf<T extends SessionEvent["type"]> = Extract<SessionEvent, { type: T }>;

const stateSchema = z.object({
  view: viewSchema,
  /** Figures per provider and model. */
  models: z.record(z.string(), modelFiguresSchema),
  /** The open step and the time its latest request started. */
  step: z.object({ turn: z.number(), step: z.number(), requestAt: z.number() }).nullable(),
  turn: z
    .object({
      turn: z.number(),
      startedAt: z.number(),
      requests: z.array(requestRecordSchema),
    })
    .nullable(),
  /** The last measured turn, read once by the record store when the turn ends. */
  finished: turnRecordSchema.nullable(),
});
type State = z.infer<typeof stateSchema>;

const NO_TOTALS: Totals = {
  turns: 0,
  elapsedMs: 0,
  requests: 0,
  inputTokens: 0,
  cacheReadTokens: 0,
  visibleTokens: 0,
  thinkingTokens: 0,
};

const modelKey = (provider: string, model: string): string => JSON.stringify([provider, model]);

function figuresOf(state: State, provider: string, model: string): ModelFigures {
  return (
    state.models[modelKey(provider, model)] ?? {
      provider,
      model,
      tps: null,
      throughput: null,
      ttftMs: null,
      ratios: NO_RATIOS,
    }
  );
}

function sum(requests: readonly RequestRecord[], field: (request: RequestRecord) => number | null) {
  return requests.reduce((total, request) => total + (field(request) ?? 0), 0);
}

function turnView(turn: NonNullable<State["turn"]>): BetterTpsView["turn"] {
  return {
    startedAt: turn.startedAt,
    requests: turn.requests.length,
    visibleTokens: sum(turn.requests, (request) => request.visibleTokens),
  };
}

/** The request now starts at this time, if the event belongs to the open step. */
function restart(state: State, turn: number | null, step: number | null, time: number): State {
  if (state.step === null || state.step.turn !== turn) return state;
  if (step !== null && state.step.step !== step) return state;
  return { ...state, step: { ...state.step, requestAt: time } };
}

function measure(state: State, event: EventOf<"assistant/message">): State {
  const { turn, step, message, stream, usage, interrupted } = event.data;
  if (state.step === null || state.step.turn !== turn || state.step.step !== step) return state;
  const { provider, model } = message.source;
  const meter = new RequestMeter(state.step.requestAt);
  for (const { time, chunk } of expandAssistantStream(stream)) meter.push(time, chunk);

  const before = figuresOf(state, provider, model);
  const outcome = interrupted === true ? "aborted" : "completed";
  const { record, sample } = meter.settle(usage, before.ratios, outcome);
  const request: RequestRecord = { provider, model, ...record };
  const figures: ModelFigures =
    outcome === "aborted"
      ? before
      : {
          ...before,
          tps: addSample(before.tps, request.tps),
          throughput: addSample(before.throughput, request.throughputTps),
          ttftMs: addSample(before.ttftMs, request.ttftMs),
          ratios: addRatios(before.ratios, sample),
        };
  const openTurn = state.turn && {
    ...state.turn,
    requests: [...state.turn.requests, request],
  };
  return {
    ...state,
    step: null,
    models: { ...state.models, [modelKey(provider, model)]: figures },
    turn: openTurn,
    view: { ...state.view, model: figures, turn: openTurn && turnView(openTurn) },
  };
}

function endTurn(state: State, event: EventOf<"turn/end">): State {
  const open = state.turn;
  if (open === null || open.turn !== event.data.turn) return state;
  const idle = { ...state, step: null, turn: null, view: { ...state.view, turn: null } };
  if (open.requests.length === 0) return idle;
  const finished: TurnRecord = {
    turn: open.turn,
    startedAt: open.startedAt,
    elapsedMs: Math.max(0, event.time - open.startedAt),
    completed: event.data.reason.kind === "completed",
    requests: open.requests,
  };
  const totals = state.view.totals ?? NO_TOTALS;
  const { requests } = open;
  return {
    ...idle,
    finished,
    view: {
      ...idle.view,
      completed: finished.completed,
      totals: {
        turns: totals.turns + 1,
        elapsedMs: totals.elapsedMs + finished.elapsedMs,
        requests: totals.requests + requests.length,
        inputTokens:
          totals.inputTokens +
          sum(requests, (request) => request.inputTokens) +
          sum(requests, (request) => request.cacheReadTokens) +
          sum(requests, (request) => request.cacheWriteTokens),
        cacheReadTokens:
          totals.cacheReadTokens + sum(requests, (request) => request.cacheReadTokens),
        visibleTokens: totals.visibleTokens + sum(requests, (request) => request.visibleTokens),
        thinkingTokens: totals.thinkingTokens + sum(requests, (request) => request.thinkingTokens),
      },
    },
  };
}

function fold(state: State, event: SessionEvent): State {
  switch (event.type) {
    case "request/context": {
      const { provider, model } = event.data;
      const current = state.view.model;
      if (current?.provider === provider && current.model === model) return state;
      return { ...state, view: { ...state.view, model: figuresOf(state, provider, model) } };
    }
    case "turn/start": {
      const turn = { turn: event.data.turn, startedAt: event.time, requests: [] };
      return { ...state, step: null, turn, view: { ...state.view, turn: turnView(turn) } };
    }
    case "step/start":
      return {
        ...state,
        step: { turn: event.data.turn, step: event.data.step, requestAt: event.time },
      };
    case "assistant/attempt":
    case "llm/retry-started":
      return restart(state, event.data.turn, event.data.step, event.time);
    case "compaction/end":
      return restart(state, event.data.turn, null, event.time);
    case "assistant/message":
      return measure(state, event);
    case "turn/end":
      return endTurn(state, event);
    default:
      return state;
  }
}

/** Folds a session's log into per-model averages, calibration, totals and the last turn's record. */
export const betterTpsProjection = {
  key: PROJECTION_KEY,
  stateVersion: 1,
  stateSchema,
  init: (): State => ({
    view: { model: null, turn: null, completed: null, totals: null },
    models: {},
    step: null,
    turn: null,
    finished: null,
  }),
  apply(state: State, event: SessionEvent): State {
    try {
      return fold(state, event);
    } catch {
      // An exception would stop this projection for the rest of the session, so
      // a stored event that cannot be read is skipped instead.
      return state;
    }
  },
  wire: { viewSchema, view: (state: State): BetterTpsView => state.view, summary: false },
} satisfies ProjectionDefinition<typeof PROJECTION_KEY, State>;
