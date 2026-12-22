import { hasAnswerNotes, isAnswerAnswered, isQuestionSkipped } from "./state/selectors.ts";
import type {
  AskContinuationPayload,
  AskElaborationPayload,
  AskOption,
  AskQuestion,
  AskResult,
  AskResultAnswer,
  AskState,
  AskStateAnswer,
} from "./types.ts";

const ELABORATION_INSTRUCTION =
  "First answer the user's noted clarification directly and concisely using the provided question and option context. Do not treat these notes as final answers. Then re-ask only the affected questions if a choice is still needed afterward. Do not jump straight to a follow-up question unless the note is already resolved.";
const CANCELLED_SUMMARY = "User cancelled the ask flow";
const TIMED_OUT_SUMMARY =
  "The user did not answer in time and may be away. Continue with your best judgment and state the assumptions you make. Do not ask the same questions again. Leave out any step that is too risky to take without an answer, and say so.";
const SUBMITTED_SUMMARY = "User submitted the ask flow";
const ELABORATED_SUMMARY = "User asked for elaboration based on notes";
const CANCELLED_RESULT_TEXT = "Cancelled";
const TIMED_OUT_RESULT_TEXT = "No answer in time. Use /ask:replay to answer now.";
const SUBMITTED_RESULT_TEXT = "Submitted";
const ELABORATED_RESULT_TEXT = "Elaboration requested";

interface ReviewAnswer extends AskResultAnswer {
  extraOptionNotes?: Array<{ label: string; note: string }>;
}

export function isCustomOnlyAnswer(answer: AskResultAnswer): boolean {
  return answer.indices.length === 0 && !!answer.customText;
}

export function toAskResult(state: AskState): AskResult {
  const answers: AskResult["answers"] = {};
  const isElaborate = state.mode === "elaborate";

  for (const [questionId, answer] of Object.entries(state.answers)) {
    const serialized = serializeAnswer(answer);
    if (isElaborate ? isResultAnswerCommitted(serialized) : !isResultAnswerEmpty(serialized)) {
      answers[questionId] = serialized;
    }
  }

  return {
    title: state.title,
    cancelled: state.cancelled,
    ...(state.cancelled && state.cancelReason ? { cancelReason: state.cancelReason } : {}),
    ...(state.timedOut ? { timedOut: true } : {}),
    mode: state.mode,
    questions: state.questions.map((question) => ({
      id: question.id,
      label: question.label,
      prompt: question.prompt,
      type: question.requestedType ?? question.type,
      ...(question.presentedType && question.presentedType !== question.requestedType
        ? { presentedType: question.presentedType }
        : {}),
    })),
    answers,
    continuation: isElaborate ? serializeContinuation(state, answers) : undefined,
    elaboration: isElaborate ? serializeElaboration(state, answers) : undefined,
  };
}

export function toReviewAnswer(
  question: AskQuestion,
  answer: AskStateAnswer | undefined,
  showAllNotes: boolean,
): ReviewAnswer | undefined {
  if (!answer) {
    return;
  }

  const serialized = serializeAnswer(answer);
  const hasCommittedAnswer = isResultAnswerCommitted(serialized);
  if (!showAllNotes) {
    return hasCommittedAnswer || serialized.skipped ? serialized : undefined;
  }

  const extraOptionNotes = getExtraOptionNotes(answer, question.options, serialized.values);
  if (
    !(hasCommittedAnswer || serialized.skipped || serialized.note) &&
    extraOptionNotes.length === 0
  ) {
    return;
  }

  return {
    ...serialized,
    extraOptionNotes: extraOptionNotes.length > 0 ? extraOptionNotes : undefined,
  };
}

export function shouldRenderAnswersIndividually(answer: ReviewAnswer): boolean {
  return (
    answer.labels.length > 1 ||
    (answer.labels.length > 0 &&
      Boolean(answer.optionNotes && Object.keys(answer.optionNotes).length > 0))
  );
}

export function renderResultText(result: AskResult): string {
  return result.error ? "Invalid tool payload" : formatAskResult(result, "render");
}

export function summarizeResult(result: AskResult): string {
  return formatAskResult(result, "summary");
}

function serializeAnswer(answer: AskStateAnswer): AskResultAnswer {
  const values: string[] = [];
  const labels: string[] = [];
  const indices: number[] = [];
  const optionNotes = answer.optionNotes;
  let selectedNotes: Record<string, string> | undefined;

  for (const selection of answer.selected) {
    values.push(selection.value);
    labels.push(selection.label);
    indices.push(selection.index);
    const note = optionNotes?.[selection.value];
    if (note) {
      selectedNotes ??= {};
      selectedNotes[selection.value] = note;
    }
  }

  const selectedCustomText = answer.customSelected ? answer.customText : undefined;
  if (selectedCustomText) {
    values.push(selectedCustomText);
    labels.push(selectedCustomText);
  }

  return {
    values,
    labels,
    indices,
    customText: selectedCustomText,
    note: answer.note,
    optionNotes: selectedNotes,
    ...(answer.skipped ? { skipped: true } : {}),
  };
}

function cloneResultAnswer(answer: AskResultAnswer): AskResultAnswer {
  return {
    values: [...answer.values],
    labels: [...answer.labels],
    indices: [...answer.indices],
    customText: answer.customText,
    note: answer.note,
    optionNotes: answer.optionNotes ? { ...answer.optionNotes } : undefined,
  };
}

function isResultAnswerEmpty(answer: AskResultAnswer): boolean {
  return (
    answer.values.length === 0 &&
    answer.labels.length === 0 &&
    answer.indices.length === 0 &&
    !answer.skipped &&
    !answer.customText &&
    !answer.note &&
    (!answer.optionNotes || Object.keys(answer.optionNotes).length === 0)
  );
}

function isResultAnswerCommitted(answer: AskResultAnswer): boolean {
  return (
    answer.values.length > 0 ||
    answer.labels.length > 0 ||
    answer.indices.length > 0 ||
    !!answer.customText
  );
}

function getExtraOptionNotes(
  answer: AskStateAnswer,
  questionOptions: Array<{ value: string; label: string }>,
  selectedValues: Iterable<string>,
): Array<{ label: string; note: string }> {
  const optionNotes = answer.optionNotes;
  if (!optionNotes) {
    return [];
  }
  const selected = new Set(selectedValues);
  let labelByValue: Map<string, string> | undefined;
  const extra: Array<{ label: string; note: string }> = [];

  for (const [value, note] of Object.entries(optionNotes)) {
    if (!note || selected.has(value)) {
      continue;
    }
    if (!labelByValue) {
      labelByValue = new Map();
      for (const option of questionOptions) {
        labelByValue.set(option.value, option.label);
      }
    }
    const label = labelByValue.get(value);
    if (label !== undefined) {
      extra.push({ label, note });
    }
  }
  return extra;
}

function serializeContinuation(
  state: AskState,
  answers: AskResult["answers"],
): AskContinuationPayload {
  const affectedQuestionIds: string[] = [];
  const preservedAnswers: AskContinuationPayload["preservedAnswers"] = {};
  const questionStates: AskContinuationPayload["questionStates"] = {};

  for (const question of state.questions) {
    if (hasAnswerNotes(state.answers[question.id])) {
      affectedQuestionIds.push(question.id);
      questionStates[question.id] = { status: "needs_clarification" };
      continue;
    }
    const committedAnswer = answers[question.id];
    if (committedAnswer) {
      preservedAnswers[question.id] = cloneResultAnswer(committedAnswer);
      questionStates[question.id] = { status: "answered" };
      continue;
    }
    questionStates[question.id] = {
      status: isQuestionSkipped(state, question.id) ? "skipped" : "unanswered",
    };
  }

  return {
    affectedQuestionIds,
    preservedAnswers,
    questionStates,
    strategy: "refine_only",
  };
}

function serializeElaboration(
  state: AskState,
  answers: AskResult["answers"],
): AskElaborationPayload {
  const items: AskElaborationPayload["items"] = [];
  for (const question of state.questions) {
    const answer = state.answers[question.id];
    if (answer && hasAnswerNotes(answer)) {
      appendElaborationItems(items, question, answer, answers[question.id]);
    }
  }

  return {
    instruction: ELABORATION_INSTRUCTION,
    nextAction: "clarify_then_reask",
    items,
  };
}

function appendElaborationItems(
  items: AskElaborationPayload["items"],
  question: AskQuestion,
  answer: AskStateAnswer,
  committedAnswer: AskResultAnswer | undefined,
): void {
  const questionContext = {
    id: question.id,
    label: question.label,
    prompt: question.prompt,
    type: question.requestedType ?? question.type,
    ...(question.presentedType && question.presentedType !== question.requestedType
      ? { presentedType: question.presentedType }
      : {}),
    options: question.options.map(cloneOption),
  };
  const answered = isAnswerAnswered(answer);
  const serializedAnswer =
    answered && committedAnswer ? cloneResultAnswer(committedAnswer) : undefined;

  if (answer.note) {
    items.push({
      target: { kind: "question" },
      question: questionContext,
      answered,
      answer: serializedAnswer,
      note: answer.note,
    });
  }

  if (!answer.optionNotes) {
    return;
  }
  const optionByValue = new Map<string, AskOption>();
  for (const option of question.options) {
    optionByValue.set(option.value, option);
  }
  const selectedValues = new Set(answer.selected.map((selection) => selection.value));

  for (const [value, note] of Object.entries(answer.optionNotes)) {
    const option = note ? optionByValue.get(value) : undefined;
    if (!option) {
      continue;
    }
    items.push({
      target: { kind: "option", optionValue: value },
      question: questionContext,
      option: cloneOption(option),
      selected: selectedValues.has(value),
      answered,
      answer: serializedAnswer,
      note,
    });
  }
}

function cloneOption(option: AskOption): AskOption {
  return {
    value: option.value,
    label: option.label,
    ...(option.description ? { description: option.description } : {}),
    ...(option.preview ? { preview: option.preview } : {}),
    ...(option.recommended === undefined ? {} : { recommended: option.recommended }),
  };
}

function formatAskResult(result: AskResult, mode: "summary" | "render"): string {
  if (result.timedOut) {
    return mode === "summary" ? TIMED_OUT_SUMMARY : TIMED_OUT_RESULT_TEXT;
  }
  if (result.cancelled) {
    const cancelled = mode === "summary" ? CANCELLED_SUMMARY : CANCELLED_RESULT_TEXT;
    return result.cancelReason ? `${cancelled}: ${result.cancelReason}` : cancelled;
  }
  if (result.mode === "elaborate") {
    return (
      formatElaborationLines(result).join("\n") ||
      (mode === "summary" ? ELABORATED_SUMMARY : ELABORATED_RESULT_TEXT)
    );
  }
  return (
    formatResultLines(result, mode).join("\n") ||
    (mode === "summary" ? SUBMITTED_SUMMARY : SUBMITTED_RESULT_TEXT)
  );
}

function formatResultLines(result: AskResult, mode: "summary" | "render"): string[] {
  const lines: string[] = [];
  let hasPresentationOverride = false;
  const isSummary = mode === "summary";

  for (const question of result.questions) {
    const answer = result.answers[question.id];
    const unanswered = answer?.skipped
      ? isSummary
        ? `${question.label}: (skipped by the user)`
        : `⊘ ${question.label}: (skipped)`
      : isSummary
        ? `${question.label}: (no answer)`
        : `? ${question.label}: (no answer)`;
    if (!answer) {
      lines.push(unanswered);
      continue;
    }

    const answerText = answer.labels.join(", ");
    if (!answerText) {
      lines.push(unanswered);
    } else if (isSummary) {
      lines.push(`${question.label}: ${answerText}`);
    } else {
      lines.push(
        isCustomOnlyAnswer(answer)
          ? `✓ ${question.label}: (wrote) ${answerText}`
          : `✓ ${question.label}: ${answerText}`,
      );
    }

    if (question.presentedType && question.presentedType !== question.type) {
      hasPresentationOverride = true;
    }
    if (answer.note) {
      lines.push(isSummary ? `${question.label} note: ${answer.note}` : `  note: ${answer.note}`);
    }
    if (answer.optionNotes) {
      for (let index = 0; index < answer.values.length; index++) {
        const value = answer.values[index];
        const note = answer.optionNotes[value];
        if (!note) {
          continue;
        }
        const label = answer.labels[index] ?? value;
        lines.push(
          isSummary ? `${question.label} / ${label} note: ${note}` : `  ${label} note: ${note}`,
        );
      }
    }
  }

  if (hasPresentationOverride) {
    const note = "Note: Some questions were presented as multi-select by user preference.";
    lines.push(isSummary ? note : `  ${note}`);
  }

  return lines;
}

function formatElaborationLines(result: AskResult): string[] {
  const lines = formatElaborationRequests(result);
  for (const question of result.questions) {
    if (result.continuation?.questionStates[question.id]?.status === "skipped") {
      lines.push(`User skipped question ${JSON.stringify(question.prompt)}`);
    }
  }
  return lines;
}

function formatElaborationRequests(result: AskResult): string[] {
  const items = result.elaboration?.items ?? [];
  if (items.length > 0) {
    return items.map((item) => {
      const labels = item.answer?.labels;
      const answerContext =
        labels && labels.length > 0
          ? ` after current answer ${JSON.stringify(labels.join(", "))}`
          : "";
      if (item.target.kind === "option" && "option" in item) {
        return `User asked to elaborate on question ${JSON.stringify(item.question.prompt)} option ${JSON.stringify(item.option.label)}${answerContext} with note ${JSON.stringify(item.note)}`;
      }
      return `User asked to elaborate on question ${JSON.stringify(item.question.prompt)}${answerContext} with note ${JSON.stringify(item.note)}`;
    });
  }

  const answerLines: string[] = [];
  for (const question of result.questions) {
    const answer = result.answers[question.id];
    if (answer?.labels.length) {
      answerLines.push(
        `User asked to elaborate on question ${JSON.stringify(question.prompt)} after current answer ${JSON.stringify(answer.labels.join(", "))}`,
      );
    }
  }
  return answerLines.length > 0 ? answerLines : [ELABORATED_SUMMARY];
}
