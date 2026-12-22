/** Half-open `[start, end)` offsets into the scanned text. */
export type CodeRange = readonly [start: number, end: number];

/** A fence may sit in a list item or a quote, so its line can start with their markers. */
const FENCE_OPEN = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_CLOSE = /^[ \t>]*(`{3,}|~{3,})[ \t\r]*$/;
const BACKTICK_RUN = /`+/g;

/** Code spans in one paragraph: a backtick run closes at the next run of the same length. */
function inlineRanges(paragraph: string, offset: number): CodeRange[] {
  const runs = [...paragraph.matchAll(BACKTICK_RUN)];
  const ranges: CodeRange[] = [];
  for (let open = 0; open < runs.length; open++) {
    const { length } = runs[open][0];
    const close = runs.findIndex((run, index) => index > open && run[0].length === length);
    if (close < 0) continue;
    ranges.push([offset + runs[open].index, offset + runs[close].index + length]);
    open = close;
  }
  return ranges;
}

/**
 * Markdown code in `text`: fenced blocks, which run to the end when unclosed, and
 * inline spans, which need their closing backticks before the paragraph ends.
 */
export function codeRanges(text: string): CodeRange[] {
  const ranges: CodeRange[] = [];
  let fence: { marker: string; start: number } | undefined;
  let paragraphStart = 0;
  let lineStart = 0;
  const endParagraph = (end: number): void => {
    ranges.push(...inlineRanges(text.slice(paragraphStart, end), paragraphStart));
  };

  for (const line of text.split("\n")) {
    const next = lineStart + line.length + 1;
    if (fence) {
      const marker = FENCE_CLOSE.exec(line)?.[1];
      if (marker?.[0] === fence.marker[0] && marker.length >= fence.marker.length) {
        ranges.push([fence.start, next]);
        fence = undefined;
        paragraphStart = next;
      }
    } else {
      const marker = FENCE_OPEN.exec(line)?.[1];
      if (marker || !line.trim()) {
        endParagraph(lineStart);
        paragraphStart = next;
      }
      if (marker) fence = { marker, start: lineStart };
    }
    lineStart = next;
  }
  if (fence) ranges.push([fence.start, text.length]);
  else endParagraph(text.length);
  return ranges;
}
