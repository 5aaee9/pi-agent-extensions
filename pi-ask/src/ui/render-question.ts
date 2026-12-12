import { truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { UI_DIMENSIONS, UI_TEXT } from "../constants/ui.ts";
import {
  isInputOpenForQuestion,
  isOptionNoteOpen,
  isQuestionNoteOpen,
} from "../state/selectors.ts";
import type { AskDisplayOption, AskStateAnswer } from "../types.ts";
import {
  measurePreviewLeftWidth,
  mergeColumns,
  pushSavedNote,
  pushWrappedText,
  type QuestionRenderContext,
  renderEditorBlock,
  renderPreviewPaneContent,
  type Theme,
} from "./render-helpers.ts";

type QuestionNoteModel = { kind: "editor"; placeholder: string } | { kind: "saved"; text: string };

type OptionDetailModel =
  | { kind: "editor"; placeholder: string; withGap: boolean }
  | { kind: "saved-note"; text: string; withGap: boolean }
  | { kind: "custom-text"; text: string; withGap: boolean };

interface OptionRowModel {
  color: "accent" | "text" | "success";
  description?: string;
  detail?: OptionDetailModel;
  index: number;
  isCustom: boolean;
  isFreeformOnly: boolean;
  label: string;
  pointer: string;
  prefix: string;
  recommended: boolean;
  selected: boolean;
}

interface QuestionScreenModel {
  mode: "preview" | "standard";
  previewLayout?: "custom" | "stacked" | "wide";
  questionNote?: QuestionNoteModel;
  rows: OptionRowModel[];
  selectedOption?: AskDisplayOption;
  selectedOptionDetail?: OptionDetailModel;
}

const SUBTITLE_INDENT = "     ";
const SUBTITLE_INDENT_WIDTH = SUBTITLE_INDENT.length;

export function buildQuestionScreenModel(context: QuestionRenderContext): QuestionScreenModel {
  const { state, question } = context;
  const answer = state.answers[question.id];
  const selectedValues =
    answer && answer.selected.length > 0
      ? new Set(answer.selected.map((selection) => selection.value))
      : undefined;
  const isPreview = question.type === "preview";

  const rows = context.options.map((option, index) => {
    const selected = index === state.activeOptionIndex;
    const answered = option.isCustomOption
      ? !!(answer?.customSelected && answer.customText?.trim())
      : !!selectedValues?.has(option.value);
    return {
      color: answered ? "success" : selected ? "accent" : "text",
      description: option.description,
      detail: isPreview ? undefined : buildOptionDetailModel(context, answer, option, selected),
      index,
      isCustom: !!option.isCustomOption,
      isFreeformOnly: !!option.isFreeformOnlyOption,
      label: option.label,
      pointer: option.isFreeformOnlyOption ? "" : selected ? "❯ " : "  ",
      prefix: question.type === "multi" ? `[${answered ? "x" : " "}] ` : "",
      recommended: option.recommended === true,
      selected,
    } satisfies OptionRowModel;
  });

  const questionNote: QuestionNoteModel | undefined = isQuestionNoteOpen(state, question.id)
    ? { kind: "editor", placeholder: UI_TEXT.editorPlaceholderNote }
    : answer?.note
      ? { kind: "saved", text: answer.note }
      : undefined;

  if (!isPreview) {
    return { mode: "standard", questionNote, rows };
  }

  const selectedOption = context.options[state.activeOptionIndex];
  const previewLayout = selectedOption?.isCustomOption
    ? "custom"
    : context.width >= UI_DIMENSIONS.previewWideMinWidth && context.options.length > 0
      ? "wide"
      : "stacked";

  return {
    mode: "preview",
    previewLayout,
    questionNote,
    rows,
    selectedOption,
    selectedOptionDetail: buildOptionDetailModel(context, answer, selectedOption, true),
  };
}

function buildOptionDetailModel(
  context: QuestionRenderContext,
  answer: AskStateAnswer | undefined,
  option: AskDisplayOption | undefined,
  selected: boolean,
): OptionDetailModel | undefined {
  if (!option) {
    return;
  }
  const { state, question } = context;

  if (!option.isCustomOption && isOptionNoteOpen(state, question.id, option.value)) {
    return { kind: "editor", placeholder: UI_TEXT.editorPlaceholderNote, withGap: false };
  }
  if (option.isCustomOption && selected && isInputOpenForQuestion(state, question.id)) {
    return {
      kind: "editor",
      placeholder: UI_TEXT.editorPlaceholderInput,
      withGap: !!option.isFreeformOnlyOption,
    };
  }
  if (option.isCustomOption && answer?.customText) {
    return {
      kind: "custom-text",
      text: answer.customText,
      withGap: !!option.isFreeformOnlyOption,
    };
  }
  const note = option.isCustomOption ? undefined : answer?.optionNotes?.[option.value];
  return note ? { kind: "saved-note", text: note, withGap: false } : undefined;
}

export function renderQuestionScreen(context: QuestionRenderContext): void {
  const { lines, question, theme, width } = context;
  const model = buildQuestionScreenModel(context);

  pushWrappedText(lines, question.prompt, width, theme, "text", " ", " ");
  if (model.questionNote?.kind === "editor") {
    renderEditorWithIndent(
      context,
      " ",
      UI_DIMENSIONS.editorContentPadding,
      model.questionNote.placeholder,
    );
  } else if (model.questionNote) {
    pushSavedNote({ lines, note: model.questionNote.text, width, theme, indent: " " });
  }
  lines.push("");

  if (model.mode === "preview") {
    renderPreviewQuestion(context, model);
    return;
  }

  for (const row of model.rows) {
    renderStandardOption(lines, row, context);
  }
}

function renderStandardOption(
  lines: string[],
  row: OptionRowModel,
  context: QuestionRenderContext,
): void {
  const label = row.isFreeformOnly ? row.label : `${row.index + 1}. ${row.prefix}${row.label}`;
  if (row.isCustom && row.detail?.kind === "editor") {
    const indent = row.isFreeformOnly ? " " : row.pointer;
    pushWrappedText(
      lines,
      label,
      context.width,
      context.theme,
      row.color,
      indent,
      row.isFreeformOnly ? " " : indent ? "  " : "",
    );
    renderOptionDetail(lines, row.detail, context, {
      indent: row.isFreeformOnly ? " " : undefined,
    });
    return;
  }

  pushWrappedText(
    lines,
    label,
    context.width,
    context.theme,
    row.color,
    row.pointer,
    row.pointer ? "  " : "",
  );
  renderOptionSubtitle(lines, row.description, row.recommended, context.width, context.theme);
  renderOptionDetail(lines, row.detail, context, { suppressLeadingGap: !!row.description });
}

function renderPreviewQuestion(context: QuestionRenderContext, model: QuestionScreenModel): void {
  const { lines, width, theme } = context;
  const add = (text = "") => lines.push(truncateToWidth(text, width));

  if (model.previewLayout === "custom") {
    for (const line of renderPreviewOptionList(model.rows, theme, width)) {
      add(line);
    }
  } else if (model.previewLayout === "wide") {
    const leftWidth = measurePreviewLeftWidth(model.rows, width);
    const rightWidth = Math.max(UI_DIMENSIONS.previewMinRightWidth, width - leftWidth - 2);
    const leftPane = renderPreviewOptionList(model.rows, theme, leftWidth);
    const rightPane = renderPreviewPaneContent(model.selectedOption, theme, rightWidth);
    for (const line of mergeColumns(leftPane, rightPane, leftWidth, width)) {
      add(line);
    }
  } else {
    for (const line of renderPreviewOptionList(model.rows, theme, width)) {
      add(line);
    }
    lines.push("");
    for (const line of renderPreviewPaneContent(model.selectedOption, theme, width)) {
      add(line);
    }
  }

  renderOptionDetail(lines, model.selectedOptionDetail, context);
}

function renderPreviewOptionList(rows: OptionRowModel[], theme: Theme, width: number): string[] {
  const lines: string[] = [];
  for (const row of rows) {
    pushWrappedText(
      lines,
      `${row.index + 1}. ${row.label}`,
      width,
      theme,
      row.color,
      row.pointer,
      "  ",
    );
    renderOptionSubtitle(lines, row.description, row.recommended, width, theme);
  }
  return lines;
}

function renderOptionDetail(
  lines: string[],
  detail: OptionDetailModel | undefined,
  context: QuestionRenderContext,
  options: { indent?: string; suppressLeadingGap?: boolean } = {},
): void {
  if (!detail) {
    return;
  }
  const indent = options.indent ?? SUBTITLE_INDENT;
  const padding =
    indent === " " ? UI_DIMENSIONS.editorContentPadding : UI_DIMENSIONS.editorIndentedPadding;
  if (detail.withGap && !options.suppressLeadingGap) {
    lines.push("");
  }
  if (detail.kind === "editor") {
    renderEditorWithIndent(context, indent, padding, detail.placeholder);
    return;
  }
  if (detail.kind === "saved-note") {
    pushSavedNote({ lines, note: detail.text, width: context.width, theme: context.theme, indent });
    return;
  }
  pushWrappedText(lines, detail.text, context.width, context.theme, "muted", indent, indent);
}

function renderEditorWithIndent(
  context: QuestionRenderContext,
  indent: string,
  padding: number,
  placeholder: string,
): void {
  const { lines, editor, width, theme } = context;
  renderEditorBlock({
    lines,
    editorLines: editor.render(Math.max(UI_DIMENSIONS.editorMinWidth, width - padding)),
    width,
    theme,
    indent,
    availableWidth: width - indent.length,
    placeholder,
    isEmpty: editor.getText().length === 0,
  });
}

function renderOptionSubtitle(
  lines: string[],
  description: string | undefined,
  recommended: boolean,
  width: number,
  theme: Theme,
): void {
  if (!recommended) {
    if (description) {
      pushWrappedText(lines, description, width, theme, "muted", SUBTITLE_INDENT, SUBTITLE_INDENT);
    }
    return;
  }

  const text =
    theme.fg("warning", UI_TEXT.recommendedMarker) +
    (description ? theme.fg("muted", ` | ${description}`) : "");
  for (const line of wrapTextWithAnsi(text, Math.max(1, width - SUBTITLE_INDENT_WIDTH))) {
    lines.push(truncateToWidth(`${SUBTITLE_INDENT}${line}`, width));
  }
}
