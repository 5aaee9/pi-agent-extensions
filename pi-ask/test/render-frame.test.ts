import assert from "node:assert/strict";
import { visibleWidth } from "@earendil-works/pi-tui";
import { test } from "vitest";
import { DEFAULT_ASK_CONFIG } from "../src/config/defaults.ts";
import { createInitialState, enterCancelReasonMode } from "../src/state/transitions.ts";
import { renderAskScreen, renderCollapsedAsk } from "../src/ui/render.ts";

function mockEditor() {
  return {
    getText() {
      return "";
    },
    render() {
      return [];
    },
  } as never;
}

function plainTheme() {
  return {
    fg(_color: string, text: string) {
      return text;
    },
    bg(_color: string, text: string) {
      return text;
    },
    bold(text: string) {
      return text;
    },
  } as never;
}

test("a collapsed form is one line that names its key first at any width", () => {
  const state = createInitialState({
    title: "Demo",
    questions: [
      {
        id: "q1",
        label: "范围和速度",
        prompt: "One",
        options: [{ value: "a", label: "A" }],
      },
    ],
  });

  for (const width of [12, 30, 200]) {
    const lines = renderCollapsedAsk(DEFAULT_ASK_CONFIG, state, plainTheme(), width);
    assert.equal(lines.length, 1);
    assert.ok(visibleWidth(lines[0] ?? "") <= width);
    assert.ok(lines[0]?.startsWith(" Ctrl+]"));
  }
  assert.match(
    renderCollapsedAsk(DEFAULT_ASK_CONFIG, state, plainTheme(), 200)[0] ?? "",
    /Ctrl\+\] expand · Question waiting: 范围和速度 \(0\/1 answered\)/,
  );
});

test("the cancel reason screen fits any width", () => {
  const state = enterCancelReasonMode(
    createInitialState({
      questions: [
        { id: "q1", label: "范围🎯", prompt: "One", options: [{ value: "a", label: "A" }] },
      ],
    }),
  );
  for (const width of [12, 30, 100]) {
    const lines = renderAskScreen({
      config: DEFAULT_ASK_CONFIG,
      state,
      theme: plainTheme(),
      width,
      editor: mockEditor(),
    });
    assert.ok(lines.every((line) => visibleWidth(line) <= width));
    assert.match(lines.join(" "), /Cancel/);
  }
});

test("narrow tab strip keeps submit tab visible when active", () => {
  const state = createInitialState({
    title: "Demo",
    questions: [
      {
        id: "q1",
        label: "One",
        prompt: "One",
        options: [{ value: "a", label: "A" }],
      },
      {
        id: "q2",
        label: "Two",
        prompt: "Two",
        options: [{ value: "a", label: "A" }],
      },
      {
        id: "q3",
        label: "Three",
        prompt: "Three",
        options: [{ value: "a", label: "A" }],
      },
    ],
  });
  state.activeTabIndex = state.questions.length;
  state.view = { kind: "submit" };

  const lines = renderAskScreen({
    config: DEFAULT_ASK_CONFIG,
    state,
    theme: plainTheme(),
    width: 24,
    editor: mockEditor(),
  });

  assert.equal(lines[3], " ←  ☰ Review  →");
});

test("tab strip avoids truncation at narrow boundary widths", () => {
  const state = createInitialState({
    title: "Demo",
    questions: [
      {
        id: "q1",
        label: "One",
        prompt: "One",
        options: [{ value: "a", label: "A" }],
      },
      {
        id: "q2",
        label: "Two",
        prompt: "Two",
        options: [{ value: "a", label: "A" }],
      },
      {
        id: "q3",
        label: "Three",
        prompt: "Three",
        options: [{ value: "a", label: "A" }],
      },
      {
        id: "q4",
        label: "Four",
        prompt: "Four",
        options: [{ value: "a", label: "A" }],
      },
      {
        id: "q5",
        label: "Five",
        prompt: "Five",
        options: [{ value: "a", label: "A" }],
      },
    ],
  });
  state.activeTabIndex = 2;

  const expectedByWidth = new Map([
    [28, " ←  ☐ Three   ☐ Four  →"],
    [29, " ←  ☐ Three   ☐ Four  →"],
    [30, " ←  ☐ Three   ☐ Four  →"],
    [31, " ←  ☐ Two   ☐ Three   ☐ Four  →"],
    [32, " ←  ☐ Two   ☐ Three   ☐ Four  →"],
  ]);

  for (const [width, expected] of expectedByWidth) {
    const lines = renderAskScreen({
      config: DEFAULT_ASK_CONFIG,
      state,
      theme: plainTheme(),
      width,
      editor: mockEditor(),
    });
    assert.equal(lines[3], expected);
  }
});
