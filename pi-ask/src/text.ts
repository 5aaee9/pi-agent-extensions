import { visibleWidth } from "@earendil-works/pi-tui";

const LEADING_WHITESPACE_PATTERN = /^\s*/;
const WORD_SPLIT_PATTERN = /\s+/;
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function formatSeconds(total: number): string {
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours && `${hours}h`, minutes && `${minutes}m`, seconds && `${seconds}s`]
    .filter(Boolean)
    .join(" ");
}

export function padToWidth(text: string, width: number): string {
  const padding = width - visibleWidth(text);
  return padding > 0 ? `${text}${" ".repeat(padding)}` : text;
}

export function wrapText(text: string, width: number): string[] {
  const effectiveWidth = Math.max(1, width);
  const lines: string[] = [];

  for (const paragraph of text.split("\n")) {
    if (paragraph.length === 0) {
      lines.push("");
      continue;
    }

    const leading = paragraph.match(LEADING_WHITESPACE_PATTERN)?.[0] ?? "";
    const body = paragraph.slice(leading.length).trim();
    if (!body) {
      lines.push(leading);
      continue;
    }

    const bodyWidth = Math.max(1, effectiveWidth - (leading ? visibleWidth(leading) : 0));
    const beforeCount = lines.length;
    wrapParagraphInto(lines, body, bodyWidth, leading);
    if (lines.length === beforeCount) {
      lines.push(leading);
    }
  }

  return lines.length > 0 ? lines : [""];
}

function wrapParagraphInto(lines: string[], text: string, width: number, leading: string): void {
  let current = "";
  let currentWidth = 0;

  for (const word of text.split(WORD_SPLIT_PATTERN)) {
    if (!word) {
      continue;
    }
    const wordWidth = visibleWidth(word);
    if (!current) {
      if (wordWidth <= width) {
        current = word;
        currentWidth = wordWidth;
      } else {
        breakLongWordInto(lines, word, width, leading);
      }
      continue;
    }

    if (currentWidth + 1 + wordWidth <= width) {
      current = `${current} ${word}`;
      currentWidth += 1 + wordWidth;
      continue;
    }

    lines.push(leading ? `${leading}${current}` : current);
    if (wordWidth <= width) {
      current = word;
      currentWidth = wordWidth;
    } else {
      breakLongWordInto(lines, word, width, leading);
      current = "";
      currentWidth = 0;
    }
  }

  if (current) {
    lines.push(leading ? `${leading}${current}` : current);
  }
}

function breakLongWordInto(lines: string[], word: string, width: number, leading: string): void {
  let current = "";
  let currentWidth = 0;

  for (const { segment } of GRAPHEME_SEGMENTER.segment(word)) {
    const segmentWidth = visibleWidth(segment);
    if (current && currentWidth + segmentWidth > width) {
      lines.push(leading ? `${leading}${current}` : current);
      current = segment;
      currentWidth = segmentWidth;
      continue;
    }
    current += segment;
    currentWidth += segmentWidth;
  }

  if (current) {
    lines.push(leading ? `${leading}${current}` : current);
  }
}
