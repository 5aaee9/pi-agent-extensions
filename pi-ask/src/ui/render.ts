import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { AskConfig } from "../config/schema.ts";
import { renderExpandHint, renderFooterKeymaps } from "../constants/keymaps.ts";
import { UI_DIMENSIONS, UI_TEXT } from "../constants/ui.ts";
import {
  getCurrentQuestion,
  getRenderableOptions,
  isQuestionAnswered,
  isQuestionSkipped,
  isSubmitTab,
} from "../state/selectors.ts";
import { wrapText } from "../text.ts";
import type { AskState } from "../types.ts";
import {
  pushWrappedText,
  type QuestionRenderContext,
  renderEditorBlock,
  type Theme,
} from "./render-helpers.ts";
import { renderQuestionScreen } from "./render-question.ts";
import { renderSubmitScreen } from "./render-submit.ts";

const TAB_PREFIX = " ← ";
const TAB_SUFFIX = " →";
const TAB_PREFIX_WIDTH = visibleWidth(TAB_PREFIX);
const TAB_SUFFIX_WIDTH = visibleWidth(TAB_SUFFIX);
const TAB_SEPARATOR_WIDTH = 1;
const REVIEW_TAB_TEXT = " ☰ Review ";
const REVIEW_TAB_WIDTH = visibleWidth(REVIEW_TAB_TEXT);
const FOOTER_DELIMITER = " · ";
const FOOTER_DELIMITER_WIDTH = visibleWidth(FOOTER_DELIMITER);

export function renderAskScreen(args: {
  config: AskConfig;
  footerNotice?: string;
  reviewShortcutHint?: string;
  state: AskState;
  theme: Theme;
  width: number;
  editor: QuestionRenderContext["editor"];
}): string[] {
  const { config, footerNotice, reviewShortcutHint, state, theme, width, editor } = args;
  const lines: string[] = [];
  const divider = truncateToWidth(theme.fg("accent", "─".repeat(Math.max(1, width))), width);

  lines.push(divider);
  if (state.title) {
    lines.push(truncateToWidth(` ${theme.fg("accent", theme.bold(state.title))}`, width), "");
  }
  lines.push(renderTabs(state, theme, width), "");

  if (state.view.kind === "cancelReason") {
    pushWrappedText(lines, UI_TEXT.cancelReasonTitle, width, theme, "text", " ", " ");
    renderEditorBlock({
      lines,
      editorLines: editor.render(
        Math.max(UI_DIMENSIONS.editorMinWidth, width - UI_DIMENSIONS.editorContentPadding),
      ),
      width,
      theme,
      indent: " ",
      availableWidth: width - 1,
      placeholder: UI_TEXT.editorPlaceholderCancelReason,
      isEmpty: editor.getText().length === 0,
    });
  } else if (isSubmitTab(state)) {
    renderSubmitScreen(lines, state, theme, width, reviewShortcutHint);
  } else {
    const question = getCurrentQuestion(state);
    if (question) {
      renderQuestionScreen({
        lines,
        state,
        question,
        options: getRenderableOptions(question),
        theme,
        width,
        editor,
      });
    }
  }

  const footer = renderFooter(config, state, width);
  const noticeLines = footerNotice ? wrapText(footerNotice, width) : [];
  if (noticeLines.length > 0 || footer.length > 0) {
    lines.push("");
    for (const line of noticeLines) {
      lines.push(truncateToWidth(theme.fg("warning", line), width));
    }
    for (const line of footer) {
      lines.push(truncateToWidth(theme.fg("dim", line), width));
    }
  }
  lines.push(divider);
  return lines;
}

/** The whole form in one line. The key comes first, so no width can cut it off. */
export function renderCollapsedAsk(
  config: AskConfig,
  state: AskState,
  theme: Theme,
  width: number,
): string[] {
  const { questions } = state;
  const answered = questions.filter((question) => isQuestionAnswered(state, question.id)).length;
  const waiting = getCurrentQuestion(state)?.label ?? "Review answers";
  const hint = theme.fg("accent", ` ${renderExpandHint(config)}`);
  const status = theme.fg(
    "dim",
    `${FOOTER_DELIMITER}Question waiting: ${waiting} (${answered}/${questions.length} answered)`,
  );
  return [truncateToWidth(`${hint}${status}`, width)];
}

function renderTabs(state: AskState, theme: Theme, width: number): string {
  const questionCount = state.questions.length;
  const widths: number[] = [];
  const texts: string[] = [];
  const answeredFlags: boolean[] = [];

  for (let index = 0; index < questionCount; index++) {
    const question = state.questions[index];
    const answered = isQuestionAnswered(state, question.id);
    const mark = answered ? "☒" : isQuestionSkipped(state, question.id) ? "⊘" : "☐";
    const text = ` ${mark} ${question.label} `;
    answeredFlags.push(answered);
    texts.push(text);
    widths.push(visibleWidth(text));
  }
  texts.push(REVIEW_TAB_TEXT);
  widths.push(REVIEW_TAB_WIDTH);

  const activeIndex = Math.min(state.activeTabIndex, widths.length - 1);
  const availableWidth = Math.max(1, width - TAB_PREFIX_WIDTH - TAB_SUFFIX_WIDTH);
  const { start, end } = getVisibleTabRange(widths, activeIndex, availableWidth);

  const rendered: string[] = [];
  for (let index = start; index <= end; index++) {
    const text = texts[index];
    const active = index === questionCount ? isSubmitTab(state) : state.activeTabIndex === index;
    const tone = index === questionCount || answeredFlags[index] ? "success" : "muted";
    rendered.push(active ? theme.bg("selectedBg", theme.fg("text", text)) : theme.fg(tone, text));
  }

  const leftArrow = theme.fg("dim", TAB_PREFIX.trimStart());
  const rightArrow = theme.fg("dim", TAB_SUFFIX);
  return truncateToWidth(`${TAB_PREFIX[0]}${leftArrow}${rendered.join(" ")}${rightArrow}`, width);
}

function getVisibleTabRange(
  widths: number[],
  activeIndex: number,
  availableWidth: number,
): { start: number; end: number } {
  if (widths.length === 0) {
    return { start: 0, end: -1 };
  }

  let totalWidth = Math.max(0, widths.length - 1) * TAB_SEPARATOR_WIDTH;
  for (const tabWidth of widths) {
    totalWidth += tabWidth;
  }
  if (totalWidth <= availableWidth) {
    return { start: 0, end: widths.length - 1 };
  }

  let start = activeIndex;
  let end = activeIndex;
  let usedWidth = widths[activeIndex] ?? 0;
  let preferRight = activeIndex <= widths.length - activeIndex - 1;

  while (true) {
    const canRight =
      end + 1 < widths.length &&
      usedWidth + TAB_SEPARATOR_WIDTH + widths[end + 1] <= availableWidth;
    const canLeft =
      start - 1 >= 0 && usedWidth + TAB_SEPARATOR_WIDTH + widths[start - 1] <= availableWidth;
    if (!(canRight || canLeft)) {
      return { start, end };
    }
    if (preferRight ? canRight : !canLeft) {
      end += 1;
      usedWidth += TAB_SEPARATOR_WIDTH + widths[end];
    } else {
      start -= 1;
      usedWidth += TAB_SEPARATOR_WIDTH + widths[start];
    }
    preferRight = !preferRight;
  }
}

function renderFooter(config: AskConfig, state: AskState, width: number): string[] {
  if (!config.behaviour.showFooterHints) {
    return [];
  }
  const mode =
    state.view.kind === "input"
      ? "input"
      : state.view.kind === "note"
        ? "note"
        : state.view.kind === "cancelReason"
          ? "cancelReason"
          : isSubmitTab(state)
            ? "submit"
            : getCurrentQuestion(state)?.type === "multi"
              ? "multi"
              : "default";

  const lines: string[] = [];
  let currentWidth = 0;
  for (const chunk of renderFooterKeymaps(config, mode).split(FOOTER_DELIMITER)) {
    const chunkWidth = visibleWidth(chunk);
    const hasCurrent = lines.length > 0 && lines[lines.length - 1].length > 0;
    if (hasCurrent && currentWidth + FOOTER_DELIMITER_WIDTH + chunkWidth <= width) {
      lines[lines.length - 1] = `${lines[lines.length - 1]}${FOOTER_DELIMITER}${chunk}`;
      currentWidth += FOOTER_DELIMITER_WIDTH + chunkWidth;
      continue;
    }
    if (!hasCurrent && chunkWidth <= width) {
      lines.push(chunk);
      currentWidth = chunkWidth;
      continue;
    }
    const wrappedChunk = wrapText(chunk, width);
    lines.push(...wrappedChunk);
    currentWidth = visibleWidth(wrappedChunk.at(-1) ?? "");
  }
  return lines;
}
