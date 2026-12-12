import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Editor, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { UI_DIMENSIONS, UI_TEXT } from "../constants/ui.ts";
import { clamp, padToWidth, wrapText } from "../text.ts";
import type { AskDisplayOption, AskQuestion, AskState } from "../types.ts";

export { renderFooterKeymaps as renderFooterText } from "../constants/keymaps.ts";

export type Theme = ExtensionContext["ui"]["theme"];
type ThemeColor = "accent" | "muted" | "text" | "dim" | "success" | "warning" | "syntaxString";

export interface QuestionRenderContext {
  editor: Editor;
  lines: string[];
  options: AskDisplayOption[];
  question: AskQuestion;
  state: AskState;
  theme: Theme;
  width: number;
}

const NO_PREVIEW_TEXT = "No preview available";
const EDITOR_BORDER_PATTERN = /^[┌┐└┘─]+$/;
const EDITOR_SCROLL_BORDER_PATTERN = /^─── [↑↓] \d+ more ─*$/;
const ANSI_COLOR_PATTERN = new RegExp(`${String.fromCharCode(0x1b)}\\[[^m]*m`, "g");
const ANSI_RESET = "\u001b[0m";
const BG_MARKER = "__PI_BG_MARKER__";

export function pushWrappedText(
  lines: string[],
  text: string,
  width: number,
  theme: Theme,
  color: ThemeColor,
  prefix = "",
  continuationPrefix = prefix,
): void {
  const availableWidth = Math.max(1, width - visibleWidth(prefix));
  const wrapped = wrapText(text, availableWidth);
  for (let index = 0; index < wrapped.length; index++) {
    const currentPrefix = index === 0 ? prefix : continuationPrefix;
    lines.push(truncateToWidth(`${currentPrefix}${theme.fg(color, wrapped[index])}`, width));
  }
}

export function renderEditorBlock(args: {
  lines: string[];
  editorLines: string[];
  width: number;
  theme: Theme;
  indent: string;
  availableWidth: number;
  placeholder?: string;
  placeholderColor?: ThemeColor;
  isEmpty?: boolean;
}): void {
  const {
    lines,
    editorLines,
    width,
    theme,
    indent,
    availableWidth,
    placeholder,
    placeholderColor = "muted",
    isEmpty = false,
  } = args;
  const innerWidth = Math.max(4, availableWidth - 2);

  if (isEmpty && placeholder) {
    const truncated = truncateToWidth(placeholder, innerWidth);
    const padding = " ".repeat(Math.max(0, innerWidth - visibleWidth(truncated)));
    const inputLine = theme.bg(
      "selectedBg",
      ` ${theme.fg(placeholderColor, truncated)}${padding} `,
    );
    lines.push(truncateToWidth(`${indent}${inputLine}`, width));
    return;
  }

  const bgWrap = resolveBackgroundWrapper(theme, "selectedBg");
  for (const editorLine of getEditorContentLines(editorLines)) {
    const padded = truncateToWidth(editorLine, innerWidth, "...", true);
    const styled = bgWrap
      ? `${bgWrap.prefix} ${padded.replaceAll(ANSI_RESET, `${ANSI_RESET}${bgWrap.prefix}`)} ${bgWrap.suffix}`
      : theme.bg("selectedBg", ` ${padded} `);
    lines.push(truncateToWidth(`${indent}${styled}`, width));
  }
}

function getEditorContentLines(editorLines: string[]): string[] {
  if (editorLines.length <= 2) {
    return editorLines;
  }

  const contentLines = editorLines.slice(1);
  const trailingBorderIndex = contentLines.findIndex(isEditorBorderLine);
  return trailingBorderIndex === -1 ? contentLines : contentLines.toSpliced(trailingBorderIndex, 1);
}

function isEditorBorderLine(line: string): boolean {
  const plainText = line.replace(ANSI_COLOR_PATTERN, "").trim();
  return (
    plainText.length > 0 &&
    (EDITOR_BORDER_PATTERN.test(plainText) || EDITOR_SCROLL_BORDER_PATTERN.test(plainText))
  );
}

function resolveBackgroundWrapper(
  theme: Theme,
  background: "selectedBg",
): { prefix: string; suffix: string } | undefined {
  const wrapped = theme.bg(background, BG_MARKER);
  const markerIndex = wrapped.indexOf(BG_MARKER);
  if (markerIndex === -1) {
    return;
  }
  return {
    prefix: wrapped.slice(0, markerIndex),
    suffix: wrapped.slice(markerIndex + BG_MARKER.length),
  };
}

function renderBox(
  content: Array<{ text: string; color: ThemeColor }>,
  width: number,
  theme: Theme,
): string[] {
  const innerWidth = Math.max(4, Math.max(UI_DIMENSIONS.boxMinWidth, width) - 2);
  const horizontal = "─".repeat(innerWidth);
  const border = theme.fg("accent", "│");
  const lines = [theme.fg("accent", `┌${horizontal}┐`)];

  for (const item of content) {
    for (const rawLine of wrapText(item.text, innerWidth)) {
      const padding = " ".repeat(Math.max(0, innerWidth - visibleWidth(rawLine)));
      lines.push(`${border}${theme.fg(item.color, rawLine)}${padding}${border}`);
    }
  }
  lines.push(theme.fg("accent", `└${horizontal}┘`));
  return lines;
}

export function renderPreviewPaneContent(
  selectedOption: { label: string; description?: string; preview?: string } | undefined,
  theme: Theme,
  width: number,
): string[] {
  if (!selectedOption) {
    return renderBox([{ text: NO_PREVIEW_TEXT, color: "dim" }], width, theme);
  }

  const content: Array<{ text: string; color: ThemeColor }> = [
    { text: selectedOption.label, color: "accent" },
  ];
  if (selectedOption.description) {
    content.push({ text: selectedOption.description, color: "muted" });
  }
  content.push(
    { text: "", color: "dim" },
    {
      text: selectedOption.preview ?? NO_PREVIEW_TEXT,
      color: selectedOption.preview ? "text" : "dim",
    },
  );
  return renderBox(content, width, theme);
}

export function mergeColumns(
  left: string[],
  right: string[],
  leftWidth: number,
  width: number,
): string[] {
  const rowCount = Math.max(left.length, right.length);
  const lines: string[] = [];
  for (let index = 0; index < rowCount; index++) {
    lines.push(
      truncateToWidth(`${padToWidth(left[index] ?? "", leftWidth)}  ${right[index] ?? ""}`, width),
    );
  }
  return lines;
}

export function measurePreviewLeftWidth(
  options: Array<{ description?: string; label: string; recommended?: boolean }>,
  width: number,
): number {
  let widest = 0;
  for (let index = 0; index < options.length; index++) {
    const option = options[index];
    const description = option.recommended
      ? `${UI_TEXT.recommendedMarker}${option.description ? ` | ${option.description}` : ""}`
      : option.description;
    widest = Math.max(
      widest,
      visibleWidth(`${index + 1}. ${option.label}`),
      description ? visibleWidth(description) : 0,
    );
  }

  const maxWidth = Math.min(
    UI_DIMENSIONS.previewLeftMaxWidth,
    Math.floor(width * UI_DIMENSIONS.previewLeftRatio),
  );
  return clamp(
    widest + 4,
    UI_DIMENSIONS.previewLeftMinWidth,
    Math.max(UI_DIMENSIONS.previewLeftMinWidth, maxWidth),
  );
}

export function pushSavedNote(args: {
  lines: string[];
  note: string;
  width: number;
  theme: Theme;
  indent: string;
  label?: string;
}): void {
  const { lines, note, width, theme, indent, label } = args;
  const title = label ? `${label} ${UI_TEXT.questionNoteTitle}` : UI_TEXT.questionNoteTitle;
  const prefix = `${indent}${theme.fg("syntaxString", title)} `;
  const continuationPrefix = `${indent}${" ".repeat(visibleWidth(title) + 1)}`;
  pushWrappedText(lines, note, width, theme, "muted", prefix, continuationPrefix);
}
