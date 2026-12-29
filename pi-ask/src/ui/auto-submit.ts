import type { AskConfig } from "../config/schema.ts";
import { hasAnswerNotes, isAnswerResolved, isSubmitTab } from "../state/selectors.ts";
import type { AskState } from "../types.ts";

export function maybeAutoSubmitState(state: AskState, config: AskConfig): AskState {
  if (
    !config.behaviour.autoSubmitWhenAnsweredWithoutNotes ||
    state.completed ||
    state.cancelled ||
    !isSubmitTab(state) ||
    state.view.kind !== "submit"
  ) {
    return state;
  }
  for (const question of state.questions) {
    const answer = state.answers[question.id];
    if (!isAnswerResolved(answer) || hasAnswerNotes(answer)) {
      return state;
    }
  }
  return { ...state, completed: true, mode: "submit" };
}
