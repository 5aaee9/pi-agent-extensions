import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type {
  AskOption,
  AskQuestion,
  AskResult,
  AskSelectedOption,
  AskState,
  AskStateAnswer,
} from "./types.ts";
import { dismissFlow } from "./state/transitions.ts";

export const PI_ASK_STARTED_EVENT = "@eko24ive/pi-ask:started";
const PI_ASK_COMPLETED_EVENT = "@eko24ive/pi-ask:completed";
const PI_ASK_SUBMIT_EVENT = "@eko24ive/pi-ask:submit";
const PI_ASK_SUBMIT_RESULT_EVENT = "@eko24ive/pi-ask:submit-result";

export type RemoteAskSource = "tool" | "answer" | "answer:again" | "ask:replay" | "ask:resume";

export interface RemoteAskAnswer {
  customText?: string;
  note?: string;
  optionNotes?: Record<string, string>;
  skipped?: boolean;
  values?: string[];
}

type RemoteAskResponse =
  | {
      answers: Record<string, RemoteAskAnswer>;
      kind: "answer";
      mode?: "submit" | "elaborate";
    }
  | { kind: "cancel"; reason?: string };

export interface RemoteAskStartedEvent {
  createdAt: number;
  flowId: string;
  questions: AskQuestion[];
  source: RemoteAskSource;
  title?: string;
  toolCallId?: string;
  version: 1;
}

type RemoteAskSubmitError = "flow_not_found" | "invalid_answer" | "invalid_request";

type RemoteAskSubmitResolution =
  | { ok: true }
  | { error: RemoteAskSubmitError; message: string; ok: false };

interface RemoteAskFlowInput {
  onSubmit: (response: RemoteAskResponse) => RemoteAskSubmitResolution;
  questions: AskQuestion[];
  source: RemoteAskSource;
  title?: string;
  toolCallId?: string;
}

export interface RemoteAskFlowHandle {
  complete: (result: AskResult) => void;
  dispose: () => void;
  flowId: string;
}

export interface RemoteAskRuntime {
  disposeAll: () => void;
  startFlow: (flow: RemoteAskFlowInput) => RemoteAskFlowHandle;
}

export interface RemoteAskFlowOptions {
  runtime: RemoteAskRuntime;
  source: RemoteAskSource;
  toolCallId?: string;
}

type EventBus = ExtensionAPI["events"];

export function createRemoteAskRuntime(events: EventBus): RemoteAskRuntime {
  const activeFlows = new Map<string, RemoteAskFlowInput>();
  const unsubscribeSubmit = events.on(PI_ASK_SUBMIT_EVENT, (data) => {
    const request = parseSubmitEvent(data);
    if (!request.ok) {
      events.emit(PI_ASK_SUBMIT_RESULT_EVENT, {
        version: 1,
        requestId: request.requestId,
        flowId: request.flowId,
        ok: false,
        error: "invalid_request",
        message: request.message,
      });
      return;
    }

    const { requestId, flowId, response } = request;
    const flow = activeFlows.get(flowId);
    const resolution: RemoteAskSubmitResolution = flow
      ? flow.onSubmit(response)
      : { ok: false, error: "flow_not_found", message: "Ask flow is not active." };
    if (resolution.ok) {
      activeFlows.delete(flowId);
    }

    events.emit(PI_ASK_SUBMIT_RESULT_EVENT, {
      version: 1,
      requestId,
      flowId,
      ...resolution,
    });
  });

  return {
    disposeAll() {
      activeFlows.clear();
      unsubscribeSubmit();
    },
    startFlow(flow) {
      const flowId = flow.toolCallId
        ? `tool:${flow.toolCallId}`
        : `flow:${Date.now()}:${Math.random().toString(36).slice(2)}`;
      let completed = false;
      activeFlows.set(flowId, flow);

      queueMicrotask(() => {
        if (completed || !activeFlows.has(flowId)) {
          return;
        }
        events.emit(PI_ASK_STARTED_EVENT, {
          version: 1,
          flowId,
          toolCallId: flow.toolCallId,
          source: flow.source,
          title: flow.title,
          questions: flow.questions.map((question) => ({
            ...question,
            options: question.options.map((option) => ({ ...option })),
          })),
          createdAt: Date.now(),
        } satisfies RemoteAskStartedEvent);
      });

      return {
        flowId,
        complete(result) {
          if (completed) {
            return;
          }
          completed = true;
          activeFlows.delete(flowId);
          events.emit(PI_ASK_COMPLETED_EVENT, {
            version: 1,
            flowId,
            toolCallId: flow.toolCallId,
            source: flow.source,
            result,
            completedAt: Date.now(),
          });
        },
        dispose() {
          if (!completed) {
            activeFlows.delete(flowId);
          }
        },
      };
    },
  };
}

export function applyRemoteAskResponse(
  state: AskState,
  response: RemoteAskResponse,
): { state: AskState } & RemoteAskSubmitResolution {
  if (response.kind === "cancel") {
    return { ok: true, state: dismissFlow(state, response.reason) };
  }

  const validation = validateAnswerResponse(state, response);
  if (!validation.ok) {
    return { ...validation, state };
  }

  return {
    ok: true,
    state: {
      ...state,
      answers: validation.answers,
      activeTabIndex: state.questions.length,
      activeSubmitActionIndex: response.mode === "elaborate" ? 1 : 0,
      completed: true,
      mode: response.mode ?? "submit",
      view: { kind: "submit" },
    },
  };
}

function validateAnswerResponse(
  state: AskState,
  response: Extract<RemoteAskResponse, { kind: "answer" }>,
):
  | { answers: Record<string, AskStateAnswer>; ok: true }
  | { error: "invalid_answer"; message: string; ok: false } {
  if (!isPlainObject(response.answers)) {
    return invalidAnswer("Answer response must include an answers object.");
  }
  if (response.mode && response.mode !== "submit" && response.mode !== "elaborate") {
    return invalidAnswer('Answer mode must be "submit" or "elaborate".');
  }

  const questionById = new Map<string, AskQuestion>();
  for (const question of state.questions) {
    questionById.set(question.id, question);
  }

  const answers: Record<string, AskStateAnswer> = {};
  for (const [questionId, answer] of Object.entries(response.answers)) {
    const question = questionById.get(questionId);
    if (!question) {
      return invalidAnswer(`Unknown question id "${questionId}".`);
    }
    const normalized = normalizeRemoteAnswer(question, answer);
    if (!normalized.ok) {
      return normalized;
    }
    answers[questionId] = normalized.answer;
  }

  return { ok: true, answers };
}

function normalizeRemoteAnswer(
  question: AskQuestion,
  answer: unknown,
): { answer: AskStateAnswer; ok: true } | { error: "invalid_answer"; message: string; ok: false } {
  if (!isPlainObject(answer)) {
    return invalidAnswer(`Answer for question "${question.id}" must be an object.`);
  }
  if (answer.values !== undefined && !isStringArray(answer.values)) {
    return invalidAnswer(`Answer values for question "${question.id}" must be strings.`);
  }
  const values = answer.values ?? [];
  if (values.length > 1) {
    if (new Set(values).size !== values.length) {
      return invalidAnswer(`Answer values for question "${question.id}" must be unique.`);
    }
    if (question.type !== "multi") {
      return invalidAnswer(`Question "${question.id}" accepts only one selected value.`);
    }
  }
  if (answer.customText !== undefined && typeof answer.customText !== "string") {
    return invalidAnswer(`Custom text for question "${question.id}" must be a string.`);
  }
  const trimmedCustomText = typeof answer.customText === "string" ? answer.customText.trim() : "";
  if (trimmedCustomText && question.type !== "multi" && values.length > 0) {
    return invalidAnswer(
      `Question "${question.id}" cannot combine a selected value and custom text.`,
    );
  }
  if (answer.skipped !== undefined && typeof answer.skipped !== "boolean") {
    return invalidAnswer(`Skipped for question "${question.id}" must be a boolean.`);
  }
  if (answer.skipped && (values.length > 0 || trimmedCustomText)) {
    return invalidAnswer(`Question "${question.id}" cannot be both skipped and answered.`);
  }
  if (answer.note !== undefined && typeof answer.note !== "string") {
    return invalidAnswer(`Note for question "${question.id}" must be a string.`);
  }
  if (answer.optionNotes !== undefined && !isStringRecord(answer.optionNotes)) {
    return invalidAnswer(`Option notes for question "${question.id}" must be string values.`);
  }

  const optionByValue = new Map<string, { index: number; option: AskOption }>();
  for (let index = 0; index < question.options.length; index++) {
    const option = question.options[index];
    optionByValue.set(option.value, { option, index: index + 1 });
  }

  const selected: AskSelectedOption[] = [];
  for (const value of values) {
    const entry = optionByValue.get(value);
    if (!entry) {
      return invalidAnswer(`Unknown option value "${value}" for question "${question.id}".`);
    }
    selected.push({ value: entry.option.value, label: entry.option.label, index: entry.index });
  }

  let normalizedOptionNotes: Record<string, string> | undefined;
  if (answer.optionNotes) {
    for (const [value, note] of Object.entries(answer.optionNotes)) {
      if (!note.trim()) {
        continue;
      }
      if (!optionByValue.has(value)) {
        return invalidAnswer(`Unknown option note value "${value}" for question "${question.id}".`);
      }
      normalizedOptionNotes ??= {};
      normalizedOptionNotes[value] = note;
    }
  }

  return {
    ok: true,
    answer: {
      selected,
      customSelected: trimmedCustomText ? true : undefined,
      customText: trimmedCustomText ? (answer.customText as string) : undefined,
      note: typeof answer.note === "string" && answer.note.trim() ? answer.note : undefined,
      optionNotes: normalizedOptionNotes,
      ...(answer.skipped ? { skipped: true } : {}),
    },
  };
}

function parseSubmitEvent(
  data: unknown,
):
  | { flowId: string; ok: true; requestId: string; response: RemoteAskResponse }
  | { flowId: string; message: string; ok: false; requestId: string } {
  if (!isPlainObject(data)) {
    return { requestId: "", flowId: "", ok: false, message: "Submit event must be an object." };
  }
  const requestId = typeof data.requestId === "string" ? data.requestId : "";
  const flowId = typeof data.flowId === "string" ? data.flowId : "";
  const fail = (message: string) => ({ requestId, flowId, ok: false as const, message });

  if (data.version !== 1) {
    return fail("Submit event version must be 1.");
  }
  if (!requestId) {
    return fail("Submit event requestId is required.");
  }
  if (!flowId) {
    return fail("Submit event flowId is required.");
  }
  if (!isPlainObject(data.response)) {
    return fail("Submit response must be an object.");
  }
  if (data.response.kind === "cancel") {
    const { reason } = data.response;
    if (reason !== undefined && typeof reason !== "string") {
      return fail("Cancel reason must be a string.");
    }
    return { ok: true, requestId, flowId, response: { kind: "cancel", reason } };
  }
  if (data.response.kind === "answer") {
    return {
      ok: true,
      requestId,
      flowId,
      response: {
        kind: "answer",
        answers: data.response.answers as Record<string, RemoteAskAnswer>,
        mode: data.response.mode as "submit" | "elaborate" | undefined,
      },
    };
  }
  return fail('Submit response kind must be "answer" or "cancel".');
}

function invalidAnswer(message: string): {
  error: "invalid_answer";
  message: string;
  ok: false;
} {
  return { ok: false, error: "invalid_answer", message };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isPlainObject(value) && Object.values(value).every((item) => typeof item === "string");
}
