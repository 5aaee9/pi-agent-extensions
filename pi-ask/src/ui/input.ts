import { matchesKey } from "@earendil-works/pi-tui";
import type { AskConfig, AskConfigKeymaps } from "../config/schema.ts";
import { matchesDigitShortcut, matchesKeys } from "../constants/keymaps.ts";
import type { AskState } from "../types.ts";

type AskInputCommand =
  | { kind: "moveTab"; delta: 1 | -1 }
  | { kind: "moveOption"; delta: 1 | -1 }
  | { kind: "toggleMulti" }
  | { kind: "openQuestionNote" }
  | { kind: "openOptionNote" }
  | { kind: "confirm" }
  | { kind: "cancel" }
  | { kind: "changeQuestionType" }
  | { kind: "dismiss" }
  | { kind: "showSettings" }
  | { kind: "numberShortcut"; digit: number }
  | { kind: "editMoveTab"; delta: 1 | -1 }
  | { kind: "editMoveOption"; delta: 1 | -1 }
  | { kind: "editClose" }
  | { kind: "editSubmit" }
  | { kind: "delegateToEditor" }
  | { kind: "ignore" };

export function getInputCommand(
  state: AskState,
  config: AskConfig,
  data: string,
  editingText = "",
): AskInputCommand {
  const { global, editor, noteEditor, main } = config.keymaps;
  if (matchesKeys(data, global.dismiss)) {
    return { kind: "dismiss" };
  }
  if (editingText.length === 0 && matchesKeys(data, global.settings)) {
    return { kind: "showSettings" };
  }

  if (state.view.kind === "input") {
    return getEditorInputCommand(editor, editor.submit, data, editingText);
  }
  if (state.view.kind === "note") {
    return getEditorInputCommand(noteEditor, noteEditor.save, data, editingText);
  }
  return getNavigationInputCommand(main, data);
}

function getEditorInputCommand(
  bindings: AskConfigKeymaps["editor"] | AskConfigKeymaps["noteEditor"],
  submitKeys: readonly string[],
  data: string,
  editingText: string,
): AskInputCommand {
  if (matchesKeys(data, submitKeys)) {
    return matchesKey(data, "enter") ? { kind: "delegateToEditor" } : { kind: "editSubmit" };
  }
  if (matchesKeys(data, bindings.close)) {
    return { kind: "editClose" };
  }
  if (editingText.length === 0) {
    if (matchesKeys(data, bindings.nextTabWhenEmpty)) {
      return { kind: "editMoveTab", delta: 1 };
    }
    if (matchesKeys(data, bindings.previousTabWhenEmpty)) {
      return { kind: "editMoveTab", delta: -1 };
    }
    if (matchesKeys(data, bindings.previousOptionWhenEmpty)) {
      return { kind: "editMoveOption", delta: -1 };
    }
    if (matchesKeys(data, bindings.nextOptionWhenEmpty)) {
      return { kind: "editMoveOption", delta: 1 };
    }
  }
  return { kind: "delegateToEditor" };
}

function getNavigationInputCommand(
  bindings: AskConfigKeymaps["main"],
  data: string,
): AskInputCommand {
  if (matchesKeys(data, bindings.nextTab)) {
    return { kind: "moveTab", delta: 1 };
  }
  if (matchesKeys(data, bindings.previousTab)) {
    return { kind: "moveTab", delta: -1 };
  }
  if (matchesKeys(data, bindings.previousOption)) {
    return { kind: "moveOption", delta: -1 };
  }
  if (matchesKeys(data, bindings.nextOption)) {
    return { kind: "moveOption", delta: 1 };
  }
  if (matchesKeys(data, bindings.toggle)) {
    return { kind: "toggleMulti" };
  }
  if (matchesKeys(data, bindings.changeQuestionType)) {
    return { kind: "changeQuestionType" };
  }
  if (matchesKeys(data, bindings.confirm)) {
    return { kind: "confirm" };
  }
  if (matchesKeys(data, bindings.cancel)) {
    return { kind: "cancel" };
  }
  if (matchesKeys(data, bindings.questionNote)) {
    return { kind: "openQuestionNote" };
  }
  if (matchesKeys(data, bindings.optionNote)) {
    return { kind: "openOptionNote" };
  }

  const digit = matchesDigitShortcut(data);
  return digit === null ? { kind: "ignore" } : { kind: "numberShortcut", digit };
}
