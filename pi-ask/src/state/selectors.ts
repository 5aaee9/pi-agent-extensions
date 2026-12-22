import type { AskDisplayOption, AskQuestion, AskState, AskStateAnswer } from "../types.ts";

const CUSTOM_OPTION: AskDisplayOption = {
  value: "__other__",
  label: "Type your own",
  isCustomOption: true,
};

const DEFAULT_FREEFORM_LABEL = "Type your answer:";

export function isAnswerAnswered(answer?: AskStateAnswer): boolean {
  return (
    !!answer &&
    (answer.selected.length > 0 || !!(answer.customSelected && answer.customText?.trim()))
  );
}

/** Answered, or deliberately skipped: nothing is left for the user to decide. */
export function isAnswerResolved(answer?: AskStateAnswer): boolean {
  return !!answer?.skipped || isAnswerAnswered(answer);
}

export function hasAnswerNotes(answer?: AskStateAnswer): boolean {
  return !!(answer?.note || answer?.optionNotes);
}

export function isEditingView(state: AskState): boolean {
  const { kind } = state.view;
  return kind === "input" || kind === "note" || kind === "cancelReason";
}

export function getCurrentQuestion(state: AskState): AskQuestion | undefined {
  return state.questions[state.activeTabIndex];
}

export function getQuestionById(state: AskState, questionId: string): AskQuestion | undefined {
  return state.questions.find((question) => question.id === questionId);
}

export function isSubmitTab(state: AskState): boolean {
  return state.activeTabIndex >= state.questions.length;
}

function getFreeformOption(question: AskQuestion): AskDisplayOption | undefined {
  return question.options.length === 1 && question.options[0].freeform
    ? question.options[0]
    : undefined;
}

function toFreeformDisplayOption(option: AskDisplayOption): AskDisplayOption {
  return {
    ...option,
    label: DEFAULT_FREEFORM_LABEL,
    isCustomOption: true,
    isFreeformOnlyOption: true,
  };
}

export function getRenderableOptionCount(question?: AskQuestion): number {
  if (!question) {
    return 0;
  }
  return getFreeformOption(question) ? 1 : question.options.length + 1;
}

export function getRenderableOptionAt(
  question: AskQuestion | undefined,
  index: number,
): AskDisplayOption | undefined {
  if (!question || index < 0) {
    return;
  }
  const freeformOption = getFreeformOption(question);
  if (freeformOption) {
    return index === 0 ? toFreeformDisplayOption(freeformOption) : undefined;
  }
  if (index < question.options.length) {
    return question.options[index];
  }
  return index === question.options.length ? CUSTOM_OPTION : undefined;
}

export function getRenderableOptions(question?: AskQuestion): AskDisplayOption[] {
  if (!question) {
    return [];
  }
  const freeformOption = getFreeformOption(question);
  return freeformOption
    ? [toFreeformDisplayOption(freeformOption)]
    : [...question.options, CUSTOM_OPTION];
}

export function getCurrentOption(state: AskState): AskDisplayOption | undefined {
  return getRenderableOptionAt(getCurrentQuestion(state), state.activeOptionIndex);
}

export function isQuestionAnswered(state: AskState, questionId: string): boolean {
  return isAnswerAnswered(state.answers[questionId]);
}

export function isQuestionSkipped(state: AskState, questionId: string): boolean {
  return state.answers[questionId]?.skipped === true;
}

export function isQuestionNoteOpen(state: AskState, questionId: string): boolean {
  return (
    state.view.kind === "note" &&
    state.view.questionId === questionId &&
    state.view.optionValue === undefined
  );
}

export function isOptionNoteOpen(
  state: AskState,
  questionId: string,
  optionValue: string,
): boolean {
  return (
    state.view.kind === "note" &&
    state.view.questionId === questionId &&
    state.view.optionValue === optionValue
  );
}

export function isInputOpenForQuestion(state: AskState, questionId: string): boolean {
  return state.view.kind === "input" && state.view.questionId === questionId;
}
