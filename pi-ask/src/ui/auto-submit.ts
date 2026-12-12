import type { AskConfig } from "../config/schema.ts";
import { hasAnswerNotes, isQuestionAnswered, isSubmitTab } from "../state/selectors.ts";
import type { AskState } from "../types.ts";

export function maybeAutoSubmitState(state: AskState, config: AskConfig): AskState {
  if (
    !config.behaviour.autoSubmitWhenAnsweredWithoutNotes ||
    state.completed ||
    state.cancelled ||
    !isSubmitTab(state)
  ) {
    return state;
  }
  for (const question of state.questions) {
    if (!isQuestionAnswered(state, question.id) || hasAnswerNotes(state.answers[question.id])) {
      return state;
    }
  }
  return { ...state, completed: true, mode: "submit" };
}
