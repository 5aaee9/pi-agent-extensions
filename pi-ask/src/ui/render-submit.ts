import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { SUBMIT_CHOICES, UI_DIMENSIONS, UI_TEXT } from "../constants/ui.ts";
import { isCustomOnlyAnswer, shouldRenderAnswersIndividually, toReviewAnswer } from "../result.ts";
import type { AskState } from "../types.ts";
import { mergeColumns, pushSavedNote, pushWrappedText, type Theme } from "./render-helpers.ts";

const SUBMIT_ACTION_COLUMN_WIDTH = Math.max(
  ...SUBMIT_CHOICES.map((choice, index) => visibleWidth(`❯ ${index + 1}. ${choice}`)),
);

export function renderSubmitScreen(
  lines: string[],
  state: AskState,
  theme: Theme,
  width: number,
  reviewShortcutHint?: string,
): void {
  const wide =
    width >= UI_DIMENSIONS.submitWideMinWidth &&
    width - SUBMIT_ACTION_COLUMN_WIDTH - 2 >= UI_DIMENSIONS.submitMinReviewWidth;

  if (wide) {
    const rightWidth = Math.max(1, width - SUBMIT_ACTION_COLUMN_WIDTH - 2);
    const reviewLines = renderSubmitReviewLines(state, theme, rightWidth);
    const actionLines = renderSubmitActions(state, theme, SUBMIT_ACTION_COLUMN_WIDTH);
    lines.push(...mergeColumns(actionLines, reviewLines, SUBMIT_ACTION_COLUMN_WIDTH, width));
  } else {
    lines.push(
      ...renderSubmitReviewLines(state, theme, width),
      "",
      ...renderSubmitActions(state, theme, width),
    );
  }

  if (reviewShortcutHint) {
    lines.push("");
    pushWrappedText(lines, reviewShortcutHint, width, theme, "dim", " ", " ");
  }
}

function renderSubmitReviewLines(state: AskState, theme: Theme, width: number): string[] {
  const showAllNotes = state.activeSubmitActionIndex === 1;
  const lines: string[] = [];
  pushWrappedText(lines, UI_TEXT.reviewTitle, width, theme, "accent", " ", " ");
  lines.push("");

  for (let index = 0; index < state.questions.length; index++) {
    const question = state.questions[index];
    renderReviewQuestion(
      lines,
      question.label,
      toReviewAnswer(question, state.answers[question.id], showAllNotes),
      theme,
      width,
    );
    if (index < state.questions.length - 1) {
      lines.push("");
    }
  }
  return lines;
}

function renderReviewQuestion(
  lines: string[],
  label: string,
  answer: ReturnType<typeof toReviewAnswer>,
  theme: Theme,
  width: number,
): void {
  pushWrappedText(lines, label, width, theme, "text", " ", " ");
  if (!answer) {
    lines.push(truncateToWidth(`   ${theme.fg("dim", UI_TEXT.unanswered)}`, width));
    return;
  }

  if (answer.skipped) {
    lines.push(truncateToWidth(`   ${theme.fg("dim", UI_TEXT.skipped)}`, width));
  }
  if (answer.note) {
    pushSavedNote({ lines, note: answer.note, width, theme, indent: "     " });
  }

  if (shouldRenderAnswersIndividually(answer)) {
    for (let index = 0; index < answer.labels.length; index++) {
      const selectionLabel = answer.labels[index];
      pushWrappedText(lines, `→ ${selectionLabel}`, width, theme, "success", "   ", "     ");
      const note = answer.optionNotes?.[answer.values[index] ?? selectionLabel];
      if (note) {
        pushSavedNote({ lines, note, width, theme, indent: "     " });
      }
    }
  } else if (answer.labels.length > 0) {
    pushWrappedText(
      lines,
      `→ ${answer.labels.join(", ")}`,
      width,
      theme,
      isCustomOnlyAnswer(answer) ? "text" : "success",
      "   ",
      "     ",
    );
  }

  for (const optionNote of answer.extraOptionNotes ?? []) {
    pushSavedNote({
      lines,
      note: optionNote.note,
      width,
      theme,
      indent: "     ",
      label: optionNote.label,
    });
  }
}

function renderSubmitActions(state: AskState, theme: Theme, width: number): string[] {
  const lines: string[] = [];
  for (let index = 0; index < SUBMIT_CHOICES.length; index++) {
    const selected = index === state.activeSubmitActionIndex;
    const prefix = selected ? "❯ " : "  ";
    pushWrappedText(
      lines,
      `${index + 1}. ${SUBMIT_CHOICES[index]}`,
      width,
      theme,
      selected ? "accent" : "text",
      prefix,
      prefix,
    );
  }
  return lines;
}
