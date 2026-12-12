import { SUBMIT_CHOICES } from "../constants/ui.ts";

const DEFAULT_HINT = "Press 1, 2, or 3 twice to confirm a review action.";

export function resolveReviewShortcutDoublePress(
  digit: number,
  pendingActionIndex?: number,
): { actionIndex?: number; confirmed: boolean; pendingActionIndex?: number } {
  if (digit < 1 || digit > SUBMIT_CHOICES.length) {
    return { confirmed: false };
  }

  const actionIndex = digit - 1;
  if (pendingActionIndex === actionIndex) {
    return { actionIndex, confirmed: true };
  }
  return { actionIndex, confirmed: false, pendingActionIndex: actionIndex };
}

export function getReviewShortcutHint(pendingActionIndex?: number): string {
  const actionLabel =
    pendingActionIndex === undefined ? undefined : SUBMIT_CHOICES[pendingActionIndex];
  return actionLabel ? `Press ${pendingActionIndex! + 1} again to ${actionLabel}.` : DEFAULT_HINT;
}
