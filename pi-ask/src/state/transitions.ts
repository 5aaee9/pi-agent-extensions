import { clamp } from "../text.ts";
import type {
  AskDisplayOption,
  AskParams,
  AskQuestion,
  AskQuestionType,
  AskState,
  AskStateAnswer,
} from "../types.ts";
import { normalizeQuestions, type ValidationOptions } from "./normalize.ts";
import {
  getCurrentOption,
  getCurrentQuestion,
  getQuestionById,
  getRenderableOptionAt,
  getRenderableOptionCount,
  isAnswerAnswered,
  isEditingView,
  isSubmitTab,
} from "./selectors.ts";

const SUBMIT_ACTION_COUNT = 3;

export function createStateFromQuestions(
  title: string | undefined,
  questions: AskQuestion[],
): AskState {
  return {
    title,
    questions,
    activeTabIndex: 0,
    activeOptionIndex: 0,
    activeSubmitActionIndex: 0,
    view: { kind: "navigate" },
    answers: {},
    completed: false,
    cancelled: false,
    mode: "submit",
  };
}

export function createInitialState(params: AskParams, options: ValidationOptions = {}): AskState {
  return createStateFromQuestions(
    params.title?.trim() || undefined,
    normalizeQuestions(params, options),
  );
}

export function moveTab(state: AskState, delta: number): AskState {
  const normalizedDelta = delta < 0 ? -1 : 1;
  const totalTabs = state.questions.length + 1;
  const activeTabIndex = (state.activeTabIndex + normalizedDelta + totalTabs) % totalTabs;
  return {
    ...state,
    activeTabIndex,
    activeOptionIndex: 0,
    activeSubmitActionIndex: 0,
    view: activeTabIndex >= state.questions.length ? { kind: "submit" } : { kind: "navigate" },
  };
}

export function moveOption(state: AskState, delta: number): AskState {
  const normalizedDelta = delta < 0 ? -1 : 1;
  if (isSubmitTab(state)) {
    return {
      ...state,
      activeSubmitActionIndex: clamp(
        state.activeSubmitActionIndex + normalizedDelta,
        0,
        SUBMIT_ACTION_COUNT - 1,
      ),
    };
  }

  const count = getRenderableOptionCount(getCurrentQuestion(state));
  return {
    ...state,
    activeOptionIndex: clamp(state.activeOptionIndex + normalizedDelta, 0, Math.max(0, count - 1)),
  };
}

export function cancelFlow(state: AskState): AskState {
  return isEditingView(state) ? exitEditingView(state) : dismissFlow(state);
}

/** Cancels with exactly this reason, so a reason drafted and left behind is not sent. */
export function dismissFlow(state: AskState, reason?: string): AskState {
  return {
    ...state,
    cancelled: true,
    cancelReason: reason?.trim() || undefined,
    completed: true,
  };
}

export function expireFlow(state: AskState): AskState {
  return { ...dismissFlow(state), timedOut: true };
}

export function enterCancelReasonMode(state: AskState): AskState {
  return { ...state, view: { kind: "cancelReason" } };
}

/** Skips the current question and moves on, or takes back an earlier skip. */
export function toggleSkipCurrentQuestion(state: AskState): AskState {
  const question = getCurrentQuestion(state);
  if (!question) {
    return state;
  }
  if (state.answers[question.id]?.skipped) {
    return updateAnswer(state, question.id, (answer) => ({ ...answer, skipped: undefined }));
  }
  return advanceToNextTab(
    updateAnswer(state, question.id, (answer) => ({
      ...answer,
      customSelected: undefined,
      selected: [],
      skipped: true,
    })),
  );
}

export function enterQuestionNoteMode(state: AskState, questionId: string): AskState {
  return { ...state, view: { kind: "note", questionId } };
}

export function enterOptionNoteMode(
  state: AskState,
  questionId: string,
  optionValue: string,
): AskState {
  return { ...state, view: { kind: "note", questionId, optionValue } };
}

export function toggleCurrentMultiOption(state: AskState): AskState {
  return activateCurrentOption(state, "toggle");
}

export function confirmCurrentSelection(state: AskState): AskState {
  if (isSubmitTab(state)) {
    if (state.activeSubmitActionIndex === 2) {
      return dismissFlow(state);
    }
    return {
      ...state,
      mode: state.activeSubmitActionIndex === 1 ? "elaborate" : "submit",
      completed: true,
    };
  }
  return activateCurrentOption(state, "confirm");
}

export function applyNumberShortcut(state: AskState, digit: number): AskState {
  if (digit <= 0) {
    return state;
  }
  if (isSubmitTab(state)) {
    return digit > SUBMIT_ACTION_COUNT
      ? state
      : confirmCurrentSelection({ ...state, activeSubmitActionIndex: digit - 1 });
  }

  const index = digit - 1;
  if (!getRenderableOptionAt(getCurrentQuestion(state), index)) {
    return state;
  }
  return activateCurrentOption({ ...state, activeOptionIndex: index }, "digit");
}

export function saveCustomAnswer(state: AskState, rawValue: string): AskState {
  return saveInputValue(state, rawValue, false);
}

export function submitCustomAnswer(state: AskState, rawValue: string): AskState {
  return saveInputValue(state, rawValue, true);
}

export function saveNote(state: AskState, rawValue: string): AskState {
  if (state.view.kind !== "note") {
    return exitEditingView(state);
  }
  const { questionId, optionValue } = state.view;
  const hasNote = rawValue.trim().length > 0;
  return updateAnswer(exitEditingView(state), questionId, (answer) => {
    if (!optionValue) {
      return { ...answer, note: hasNote ? rawValue : undefined };
    }
    const optionNotes = { ...answer.optionNotes };
    if (hasNote) {
      optionNotes[optionValue] = rawValue;
    } else {
      delete optionNotes[optionValue];
    }
    return {
      ...answer,
      optionNotes: Object.keys(optionNotes).length > 0 ? optionNotes : undefined,
    };
  });
}

export function getEditorDraft(state: AskState): string {
  if (state.view.kind === "input") {
    return state.answers[state.view.questionId]?.customText ?? "";
  }
  if (state.view.kind === "note") {
    const answer = state.answers[state.view.questionId];
    return state.view.optionValue
      ? (answer?.optionNotes?.[state.view.optionValue] ?? "")
      : (answer?.note ?? "");
  }
  return state.view.kind === "cancelReason" ? (state.cancelReason ?? "") : "";
}

export function saveEditorDraft(state: AskState, text: string): AskState {
  if (state.view.kind === "input") {
    return saveCustomAnswer(state, text);
  }
  if (state.view.kind === "cancelReason") {
    return { ...exitEditingView(state), cancelReason: text.trim() ? text : undefined };
  }
  return state.view.kind === "note" ? saveNote(state, text) : state;
}

export function submitEditorDraft(state: AskState, text: string): AskState {
  if (state.view.kind === "input") {
    return submitCustomAnswer(state, text);
  }
  if (state.view.kind === "cancelReason") {
    return dismissFlow(exitEditingView(state), text);
  }
  return state.view.kind === "note" ? saveNote(state, text) : state;
}

export function syncStateToSelection(state: AskState): AskState {
  if (isEditingView(state) || isSubmitTab(state)) {
    return state;
  }
  const question = getCurrentQuestion(state);
  const option = getCurrentOption(state);
  if (!(question && option?.isCustomOption) || state.answers[question.id]?.customText?.trim()) {
    return state;
  }
  return { ...state, view: { kind: "input", questionId: question.id } };
}

export function cycleCurrentQuestionType(
  state: AskState,
  options: { confirmed?: boolean } = {},
): { needsConfirmation: boolean; notice?: string; state: AskState } {
  const question = isSubmitTab(state) ? undefined : getCurrentQuestion(state);
  if (!question) {
    return { needsConfirmation: false, state };
  }

  const requestedType = question.requestedType ?? question.type;
  const nextType: AskQuestionType =
    requestedType === "preview"
      ? question.type === "preview"
        ? "multi"
        : "preview"
      : question.type === "multi"
        ? "single"
        : "multi";
  if (nextType === question.type) {
    return { needsConfirmation: false, state };
  }

  const answer = state.answers[question.id];
  const committedCount = answer
    ? answer.selected.length + (answer.customSelected && answer.customText?.trim() ? 1 : 0)
    : 0;
  const requiresConfirmation = nextType === "single" && committedCount > 1;
  if (requiresConfirmation && !options.confirmed) {
    return {
      needsConfirmation: true,
      notice:
        "Switching to single-select will clear selected options for this question. Press the type key again to confirm.",
      state,
    };
  }

  const questions = state.questions.map((candidate) =>
    candidate.id === question.id
      ? {
          ...candidate,
          type: nextType,
          requestedType,
          presentedType: nextType === requestedType ? undefined : nextType,
        }
      : candidate,
  );

  let nextState: AskState = { ...state, questions };
  if (requiresConfirmation && answer) {
    nextState = updateAnswer(nextState, question.id, (current) => ({
      ...current,
      customSelected: current.customText?.trim() ? true : undefined,
      selected: [],
    }));
  }

  return {
    needsConfirmation: false,
    notice: `Question type changed from ${question.type} to ${nextType}.`,
    state: nextState,
  };
}

function activateCurrentOption(state: AskState, trigger: "toggle" | "confirm" | "digit"): AskState {
  const question = getCurrentQuestion(state);
  const option = getCurrentOption(state);
  if (!(question && option)) {
    return state;
  }
  if (option.isCustomOption) {
    if (question.type === "multi" && trigger !== "confirm") {
      const answer = state.answers[question.id];
      if (answer?.customText?.trim()) {
        return updateAnswer(state, question.id, (current) => ({
          ...current,
          customSelected: !answer.customSelected || undefined,
        }));
      }
    }
    return { ...state, view: { kind: "input", questionId: question.id } };
  }
  if (question.type === "multi") {
    if (trigger === "confirm") {
      return advanceToNextTab(state);
    }
    return updateAnswer(state, question.id, (answer) =>
      toggleSelection(answer, option, state.activeOptionIndex),
    );
  }

  const nextState = updateAnswer(state, question.id, (answer) => {
    if (
      trigger === "toggle" &&
      answer.selected.some((selection) => selection.value === option.value)
    ) {
      return { ...answer, selected: [] };
    }
    return {
      selected: [{ value: option.value, label: option.label, index: state.activeOptionIndex + 1 }],
      note: answer.note,
      optionNotes: answer.optionNotes,
    };
  });
  return trigger === "toggle" ? nextState : advanceToNextTab(nextState);
}

function toggleSelection(
  answer: AskStateAnswer,
  option: AskDisplayOption,
  index: number,
): AskStateAnswer {
  const selectedIndex = answer.selected.findIndex((selection) => selection.value === option.value);
  const selected =
    selectedIndex >= 0
      ? answer.selected.toSpliced(selectedIndex, 1)
      : [...answer.selected, { value: option.value, label: option.label, index: index + 1 }];
  return { ...answer, selected };
}

function saveInputValue(state: AskState, rawValue: string, submit: boolean): AskState {
  if (state.view.kind !== "input") {
    return state;
  }
  const question = getQuestionById(state, state.view.questionId);
  if (!question) {
    return exitEditingView(state);
  }

  const hasText = rawValue.trim().length > 0;
  const nextState = updateAnswer(exitEditingView(state), question.id, (answer) => ({
    ...answer,
    selected: question.type === "multi" ? answer.selected : [],
    customSelected: hasText ? true : undefined,
    customText: hasText ? rawValue : undefined,
  }));
  if (question.type === "multi" || !(submit && isAnswerAnswered(nextState.answers[question.id]))) {
    return nextState;
  }
  return advanceToNextTab(nextState);
}

function exitEditingView(state: AskState): AskState {
  return { ...state, view: isSubmitTab(state) ? { kind: "submit" } : { kind: "navigate" } };
}

function advanceToNextTab(state: AskState): AskState {
  const nextTab = Math.min(state.activeTabIndex + 1, state.questions.length);
  return {
    ...state,
    activeTabIndex: nextTab,
    activeOptionIndex: 0,
    activeSubmitActionIndex: 0,
    view: nextTab === state.questions.length ? { kind: "submit" } : { kind: "navigate" },
  };
}

function updateAnswer(
  state: AskState,
  questionId: string,
  mutate: (answer: AskStateAnswer) => AskStateAnswer,
): AskState {
  const { skipped, ...mutated } = mutate(state.answers[questionId] ?? { selected: [] });
  const nextAnswer: AskStateAnswer =
    skipped && !isAnswerAnswered(mutated) ? { ...mutated, skipped } : mutated;
  const answers = { ...state.answers };
  const isEmpty =
    !nextAnswer.skipped &&
    nextAnswer.selected.length === 0 &&
    !nextAnswer.customText &&
    !nextAnswer.note &&
    (!nextAnswer.optionNotes || Object.keys(nextAnswer.optionNotes).length === 0);
  if (isEmpty) {
    delete answers[questionId];
  } else {
    answers[questionId] = nextAnswer;
  }
  return { ...state, answers };
}
