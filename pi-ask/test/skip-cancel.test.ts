import assert from "node:assert/strict";
import { test } from "vitest";
import { DEFAULT_ASK_CONFIG } from "../src/config/defaults.ts";
import { applyRemoteAskResponse } from "../src/remote-ask.ts";
import { renderResultText, summarizeResult, toAskResult } from "../src/result.ts";
import {
  applyNumberShortcut,
  cancelFlow,
  confirmCurrentSelection,
  createInitialState,
  dismissFlow,
  enterCancelReasonMode,
  enterQuestionNoteMode,
  expireFlow,
  moveTab,
  saveEditorDraft,
  saveNote,
  submitEditorDraft,
  toggleSkipCurrentQuestion,
} from "../src/state/transitions.ts";
import type { AskState } from "../src/types.ts";
import { maybeAutoSubmitState } from "../src/ui/auto-submit.ts";
import { getInputCommand } from "../src/ui/input.ts";

function twoQuestions(): AskState {
  return createInitialState({
    questions: ["Scope", "Speed"].map((label) => ({
      id: label.toLowerCase(),
      label,
      prompt: `${label}?`,
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ],
    })),
  });
}

test("skipping drops the answer, moves on, and tells the agent with the note as its reason", () => {
  let state = moveTab(applyNumberShortcut(twoQuestions(), 1), -1);
  state = saveNote(enterQuestionNoteMode(state, "scope"), "Not mine to decide");
  state = toggleSkipCurrentQuestion(state);
  assert.equal(state.activeTabIndex, 1);
  state = applyNumberShortcut(state, 2);
  const result = toAskResult(confirmCurrentSelection(state));

  assert.equal(result.answers.scope?.skipped, true);
  assert.deepEqual(result.answers.scope?.values, []);
  assert.equal(
    summarizeResult(result),
    "Scope: (skipped by the user)\nScope note: Not mine to decide\nSpeed: B",
  );
  assert.match(renderResultText(result), /^⊘ Scope: \(skipped\)/);
});

test("a skip is taken back by skipping again or by answering", () => {
  const skipped = moveTab(toggleSkipCurrentQuestion(twoQuestions()), -1);
  const undone = toggleSkipCurrentQuestion(skipped);
  assert.deepEqual(undone.answers, {});
  assert.equal(undone.activeTabIndex, 0);
  assert.equal(applyNumberShortcut(skipped, 1).answers.scope?.skipped, undefined);
});

test("a skipped question counts as settled for auto-submit", () => {
  const config = {
    ...DEFAULT_ASK_CONFIG,
    behaviour: { ...DEFAULT_ASK_CONFIG.behaviour, autoSubmitWhenAnsweredWithoutNotes: true },
  };
  const partly = toggleSkipCurrentQuestion(twoQuestions());
  assert.equal(maybeAutoSubmitState(moveTab(partly, 1), config).completed, false);
  assert.equal(maybeAutoSubmitState(applyNumberShortcut(partly, 1), config).completed, true);
});

test("an elaboration names skipped questions, so they are not asked again", () => {
  let state = toggleSkipCurrentQuestion(twoQuestions());
  state = saveNote(enterQuestionNoteMode(state, "speed"), "What does A cost?");
  const result = toAskResult({ ...state, mode: "elaborate", completed: true });

  assert.equal(result.continuation?.questionStates.scope?.status, "skipped");
  assert.deepEqual(result.continuation?.affectedQuestionIds, ["speed"]);
  assert.match(summarizeResult(result), /What does A cost\?"\nUser skipped question "Scope\?"$/);
});

test("a cancel reason reaches the agent only when the user cancels with it", () => {
  const writing = enterCancelReasonMode(twoQuestions());
  const sent = submitEditorDraft(writing, " Wrong repo ");
  assert.equal(sent.completed, true);
  assert.equal(summarizeResult(toAskResult(sent)), "User cancelled the ask flow: Wrong repo");

  const kept = saveEditorDraft(writing, "Wrong repo");
  assert.equal(kept.completed, false);
  assert.equal(kept.cancelReason, "Wrong repo");
  for (const cancelled of [cancelFlow(kept), dismissFlow(kept), submitEditorDraft(writing, " ")]) {
    const result = toAskResult(cancelled);
    assert.equal(result.cancelled, true);
    assert.equal(result.cancelReason, undefined);
  }
});

test("the reason editor takes Tab and arrows as text instead of changing questions", () => {
  const writing = enterCancelReasonMode(twoQuestions());
  assert.deepEqual(getInputCommand(writing, DEFAULT_ASK_CONFIG, "\t", ""), {
    kind: "delegateToEditor",
  });
  assert.deepEqual(getInputCommand(writing, DEFAULT_ASK_CONFIG, "\u001b", ""), {
    kind: "editClose",
  });
  assert.deepEqual(getInputCommand(twoQuestions(), DEFAULT_ASK_CONFIG, "s"), {
    kind: "skipQuestion",
  });
  assert.deepEqual(getInputCommand(twoQuestions(), DEFAULT_ASK_CONFIG, "c"), {
    kind: "openCancelReason",
  });
});

test("an expired form is cancelled and asks the agent to go on without an answer", () => {
  const result = toAskResult(expireFlow(twoQuestions()));
  assert.equal(result.cancelled, true);
  assert.equal(result.timedOut, true);
  assert.match(summarizeResult(result), /did not answer in time.*best judgment/);
});

test("a bridge can skip questions and cancel with a reason, but not skip an answered one", () => {
  const skipped = applyRemoteAskResponse(twoQuestions(), {
    kind: "answer",
    answers: { scope: { skipped: true } },
  });
  assert.equal(skipped.state.answers.scope?.skipped, true);
  const both = applyRemoteAskResponse(twoQuestions(), {
    kind: "answer",
    answers: { scope: { skipped: true, values: ["a"] } },
  });
  assert.equal(both.ok, false);
  const cancelled = applyRemoteAskResponse(twoQuestions(), { kind: "cancel", reason: "Busy" });
  assert.equal(toAskResult(cancelled.state).cancelReason, "Busy");
});
