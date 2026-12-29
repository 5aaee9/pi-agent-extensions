import { accessSync, constants as fsConstants } from "node:fs";
import { delimiter, join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CombinedAutocompleteProvider, Editor, type EditorTheme } from "@earendil-works/pi-tui";
import type { AskConfig } from "../config/schema.ts";
import { getAskConfigStore } from "../config/store.ts";
import { createQuestionWaitingNotification, notifyQuestionWaiting } from "../notifications.ts";
import {
  applyRemoteAskResponse,
  type RemoteAskFlowHandle,
  type RemoteAskFlowOptions,
} from "../remote-ask.ts";
import { toAskResult } from "../result.ts";
import {
  getCurrentOption,
  getCurrentQuestion,
  isEditingView,
  isSubmitTab,
} from "../state/selectors.ts";
import {
  applyNumberShortcut,
  cancelFlow,
  confirmCurrentSelection,
  createInitialState,
  cycleCurrentQuestionType,
  dismissFlow,
  enterCancelReasonMode,
  enterOptionNoteMode,
  enterQuestionNoteMode,
  expireFlow,
  getEditorDraft,
  moveOption,
  moveTab,
  saveEditorDraft,
  submitEditorDraft,
  syncStateToSelection,
  toggleCurrentMultiOption,
  toggleSkipCurrentQuestion,
} from "../state/transitions.ts";
import type { AskParams, AskResult, AskState } from "../types.ts";
import { type AnswerTimer, startAnswerTimer } from "./answer-timer.ts";
import { maybeAutoSubmitState } from "./auto-submit.ts";
import { runDialogFlow } from "./dialog-flow.ts";
import { matchesKeys } from "../constants/keymaps.ts";
import { getInputCommand } from "./input.ts";
import { renderAskScreen, renderCollapsedAsk } from "./render.ts";
import { getReviewShortcutHint, resolveReviewShortcutDoublePress } from "./review-shortcuts.ts";
import { showAskSettings } from "./settings-list.ts";

const DIRTY_DISMISS_NOTICE =
  "Unsaved ask answers or drafts. Press cancel/dismiss again to discard.";
const FD_BINARY_NAMES =
  process.platform === "win32" ? ["fd.exe", "fdfind.exe", "fd", "fdfind"] : ["fd", "fdfind"];
let cachedPathEnv: string | undefined;
let cachedFdBinary: string | null = null;

type CustomCallbackArgs = Parameters<Parameters<ExtensionContext["ui"]["custom"]>[0]>;
type Tui = CustomCallbackArgs[0];
type Theme = CustomCallbackArgs[1];

interface AskFlowOptions {
  allowFreeform?: boolean;
  initialState?: AskState;
  presentSingleAsMulti?: boolean;
  remote?: RemoteAskFlowOptions;
  signal?: AbortSignal;
  /** How long an untouched form waits; 0 or absent waits forever. */
  timeoutSeconds?: number;
}

export async function runAskFlow(
  ctx: ExtensionContext,
  params: AskParams,
  options: AskFlowOptions = {},
): Promise<AskResult> {
  const { config, notice } = await getAskConfigStore().ensureLoaded();
  const initialState =
    options.initialState ??
    createInitialState(params, {
      allowFreeform: options.allowFreeform,
      presentSingleAsMulti: options.presentSingleAsMulti ?? config.behaviour.presentSingleAsMulti,
    });
  const timeoutSeconds = options.timeoutSeconds ?? 0;
  if (options.signal?.aborted) {
    return toAskResult(dismissFlow(initialState));
  }
  if (ctx.mode !== "tui") {
    return ctx.hasUI
      ? runDialogFlow(ctx, initialState, {
          remote: options.remote,
          signal: options.signal,
          timeoutSeconds,
        })
      : { ...toAskResult(initialState), cancelled: true };
  }

  const firstQuestion = params.questions[0];
  const waiting = createQuestionWaitingNotification({
    label: firstQuestion?.label ?? "",
    prompt: firstQuestion?.prompt ?? "",
  });

  return ctx.ui.custom<AskResult>(
    (tui, theme, _keybindings, done) =>
      createAskFlowController({
        config,
        configNotice: notice?.text,
        ctx,
        done,
        initialState,
        remote: options.remote,
        signal: options.signal,
        theme,
        timeoutSeconds,
        tui,
      }),
    { blocked: { kind: "question", message: waiting.message } },
  );
}

function createAskFlowController(args: {
  config: AskConfig;
  configNotice?: string;
  ctx: ExtensionContext;
  done: (result: AskResult) => void;
  initialState: AskState;
  remote?: AskFlowOptions["remote"];
  signal?: AbortSignal;
  theme: Theme;
  timeoutSeconds: number;
  tui: Tui;
}) {
  const { ctx, done, theme, tui } = args;
  const notificationLifetime = new AbortController();
  const editor = createEditor(tui, theme, ctx.cwd);

  let config = args.config;
  let configNotice = args.configNotice;
  let dismissNotice: string | undefined;
  let state = args.initialState;
  let pendingQuestionTypeChangeQuestionId: string | undefined;
  let pendingReviewShortcutActionIndex: number | undefined;
  let settingsOpen = false;
  let collapsed = false;
  let suppressAutoInputForSelection = false;
  let finished = false;
  let remoteFlow: RemoteAskFlowHandle | undefined;
  let answerTimer: AnswerTimer | undefined;
  let unsubscribeConfig: (() => void) | undefined;

  const syncSelection = () => {
    if (!suppressAutoInputForSelection) {
      state = syncStateToSelection(state);
    }
  };

  const hydrateEditor = () => {
    const draft = getEditorDraft(state);
    if (draft !== editor.getText()) {
      editor.setText(draft);
    }
  };

  const cleanup = () => {
    args.signal?.removeEventListener("abort", onAbort);
    notificationLifetime.abort();
    answerTimer?.stop();
    unsubscribeConfig?.();
  };

  const finish = (nextState: AskState) => {
    if (finished) {
      return;
    }
    finished = true;
    state = nextState;
    cleanup();
    const result = toAskResult(state);
    remoteFlow?.complete(result);
    done(result);
  };

  const maybeFinish = () => {
    if (!state.completed) {
      return;
    }
    finish(state);
  };

  const onAbort = () => {
    finish(dismissFlow(state));
  };

  const commitState = (
    nextState: AskState,
    options: { finish?: boolean; syncSelection?: boolean } = {},
  ) => {
    if (finished) {
      return;
    }
    if (nextState.activeTabIndex !== state.activeTabIndex) {
      configNotice = undefined;
      dismissNotice = undefined;
    }
    suppressAutoInputForSelection = false;
    state = nextState;
    if (options.syncSelection !== false) {
      syncSelection();
    }
    if (options.finish) {
      state = maybeAutoSubmitState(state, config);
    }
    hydrateEditor();
    tui.requestRender();
    if (options.finish || state.completed) {
      maybeFinish();
    }
  };

  const saveEditorState = (): AskState => {
    const text = editor.getText();
    editor.setText("");
    return saveEditorDraft(state, text);
  };

  const handleExitFlow = (nextState: AskState) => {
    const editingText = isEditingView(state) ? editor.getText() : "";
    const isDirty =
      config.behaviour.confirmDismissWhenDirty &&
      (Object.keys(state.answers).length > 0 || editingText.length > 0);
    if (!isDirty || dismissNotice) {
      commitState(nextState, { finish: true });
      return;
    }
    dismissNotice = DIRTY_DISMISS_NOTICE;
    tui.requestRender();
  };

  const openSettings = () => {
    if (settingsOpen) {
      return;
    }
    settingsOpen = true;
    showAskSettings(ctx).finally(() => {
      settingsOpen = false;
      if (!finished) {
        tui.requestRender();
      }
    });
  };

  const handleReviewShortcutNumber = (digit: number): boolean => {
    if (!(isSubmitTab(state) && config.behaviour.doublePressReviewShortcuts)) {
      return false;
    }
    const resolution = resolveReviewShortcutDoublePress(digit, pendingReviewShortcutActionIndex);
    if (resolution.actionIndex === undefined) {
      return false;
    }
    pendingReviewShortcutActionIndex = resolution.pendingActionIndex;
    const nextState = resolution.confirmed
      ? applyNumberShortcut(state, digit)
      : { ...state, activeSubmitActionIndex: resolution.actionIndex };
    commitState(nextState, { finish: resolution.confirmed });
    return true;
  };

  const handleChangeQuestionType = () => {
    const question = getCurrentQuestion(state);
    if (!question || isSubmitTab(state)) {
      return;
    }
    const result = cycleCurrentQuestionType(state, {
      confirmed: pendingQuestionTypeChangeQuestionId === question.id,
    });
    dismissNotice = result.notice;
    if (result.needsConfirmation) {
      pendingQuestionTypeChangeQuestionId = question.id;
      tui.requestRender();
      return;
    }
    pendingQuestionTypeChangeQuestionId = undefined;
    commitState(result.state, { finish: true });
  };

  if (args.signal?.aborted) {
    onAbort();
  } else {
    args.signal?.addEventListener("abort", onAbort, { once: true });

    answerTimer = startAnswerTimer({
      seconds: args.timeoutSeconds,
      onExpire: () => commitState(expireFlow(state), { finish: true, syncSelection: false }),
      onTick: () => tui.requestRender(),
    });

    unsubscribeConfig = getAskConfigStore().subscribe((nextConfig) => {
      if (finished) {
        return;
      }
      config = nextConfig;
      configNotice = undefined;
      state = maybeAutoSubmitState(state, config);
      tui.requestRender();
      maybeFinish();
    });

    editor.onSubmit = (value) => commitState(submitEditorDraft(state, value), { finish: true });

    if (args.remote) {
      remoteFlow = args.remote.runtime.startFlow({
        source: args.remote.source,
        toolCallId: args.remote.toolCallId,
        title: state.title,
        questions: state.questions,
        onSubmit(response) {
          if (finished) {
            return { ok: false, error: "flow_not_found", message: "Ask flow is not active." };
          }
          const resolution = applyRemoteAskResponse(state, response);
          if (!resolution.ok) {
            return resolution;
          }
          commitState(resolution.state, { finish: true });
          return { ok: true };
        },
      });
    }

    syncSelection();
    const initialQuestion = getCurrentQuestion(state);
    if (initialQuestion) {
      notifyQuestionWaiting(
        config,
        createQuestionWaitingNotification(initialQuestion),
        notificationLifetime.signal,
      ).catch(() => {
        // Notification failures are best-effort and must not affect the ask flow.
      });
    }
  }

  return {
    get focused() {
      return editor.focused;
    },
    set focused(value: boolean) {
      editor.focused = value;
    },
    render(width: number): string[] {
      if (collapsed) {
        return renderCollapsedAsk(config, state, theme, width);
      }
      return renderAskScreen({
        config,
        editor,
        footerNotice: answerTimer?.notice() ?? dismissNotice ?? configNotice,
        reviewShortcutHint:
          isSubmitTab(state) && config.behaviour.doublePressReviewShortcuts
            ? getReviewShortcutHint(pendingReviewShortcutActionIndex)
            : undefined,
        state,
        theme,
        width,
      });
    },
    invalidate() {
      editor.invalidate();
    },
    handleInput(data: string) {
      if (finished) {
        return;
      }
      answerTimer?.stop();
      if (matchesKeys(data, config.keymaps.global.collapse)) {
        collapsed = !collapsed;
        tui.requestRender();
        return;
      }
      // Nothing may answer or discard a form the user cannot see.
      if (collapsed) {
        return;
      }
      const editing = isEditingView(state);
      if (editing) {
        const submitKeys =
          state.view.kind === "note"
            ? config.keymaps.noteEditor.save
            : config.keymaps.editor.submit;
        editor.disableSubmit = !submitKeys.includes("enter");
      }
      const command = getInputCommand(state, config, data, editing ? editor.getText() : "");

      if (editing) {
        switch (command.kind) {
          case "dismiss":
            handleExitFlow(dismissFlow(state));
            return;
          case "showSettings":
            openSettings();
            return;
          case "editMoveTab":
            commitState(moveTab(saveEditorState(), command.delta));
            return;
          case "editMoveOption":
            commitState(moveOption(saveEditorState(), command.delta));
            return;
          case "editClose": {
            const nextState = saveEditorState();
            suppressAutoInputForSelection = nextState.view.kind !== "input";
            state = nextState;
            tui.requestRender();
            return;
          }
          case "editSubmit":
            commitState(submitEditorDraft(state, editor.getText()), { finish: true });
            return;
          case "delegateToEditor":
            editor.handleInput(data);
            tui.requestRender();
            return;
          default:
            return;
        }
      }

      const clearPending = () => {
        pendingReviewShortcutActionIndex = undefined;
        pendingQuestionTypeChangeQuestionId = undefined;
      };

      switch (command.kind) {
        case "showSettings":
          openSettings();
          return;
        case "changeQuestionType":
          pendingReviewShortcutActionIndex = undefined;
          handleChangeQuestionType();
          return;
        case "openQuestionNote": {
          pendingQuestionTypeChangeQuestionId = undefined;
          const question = getCurrentQuestion(state);
          if (question && !isSubmitTab(state)) {
            commitState(enterQuestionNoteMode(state, question.id), { syncSelection: false });
          }
          return;
        }
        case "openOptionNote": {
          pendingQuestionTypeChangeQuestionId = undefined;
          const question = getCurrentQuestion(state);
          const option = getCurrentOption(state);
          if (question && option && !option.isCustomOption && !isSubmitTab(state)) {
            commitState(enterOptionNoteMode(state, question.id, option.value), {
              syncSelection: false,
            });
          }
          return;
        }
        case "openCancelReason":
          clearPending();
          commitState(enterCancelReasonMode(state), { syncSelection: false });
          return;
        case "skipQuestion":
          clearPending();
          commitState(toggleSkipCurrentQuestion(state), { finish: true });
          return;
        case "numberShortcut":
          if (handleReviewShortcutNumber(command.digit)) {
            return;
          }
          clearPending();
          commitState(applyNumberShortcut(state, command.digit), { finish: true });
          return;
        case "moveTab":
          clearPending();
          commitState(moveTab(state, command.delta));
          return;
        case "moveOption":
          clearPending();
          commitState(moveOption(state, command.delta));
          return;
        case "toggleMulti":
          clearPending();
          if (getCurrentQuestion(state)) {
            commitState(toggleCurrentMultiOption(state));
          }
          return;
        case "confirm":
          clearPending();
          commitState(confirmCurrentSelection(state), { finish: true });
          return;
        case "cancel":
          clearPending();
          handleExitFlow(cancelFlow(state));
          return;
        case "dismiss":
          clearPending();
          handleExitFlow(dismissFlow(state));
          return;
        default:
          return;
      }
    },
    dispose() {
      cleanup();
      remoteFlow?.dispose();
    },
  };
}

function createEditor(tui: Tui, theme: Theme, cwd: string): Editor {
  const editorTheme: EditorTheme = {
    borderColor: (text) => theme.fg("accent", text),
    selectList: {
      description: (text) => theme.fg("muted", text),
      noMatch: (text) => theme.fg("warning", text),
      scrollInfo: (text) => theme.fg("dim", text),
      selectedPrefix: (text) => theme.fg("accent", text),
      selectedText: (text) => theme.fg("accent", text),
    },
  };
  const editor = new Editor(tui, editorTheme);
  // pi resolves fd internally for its main editor, so custom editors supply it for `@` file mentions.
  editor.setAutocompleteProvider(
    Object.assign(new CombinedAutocompleteProvider([], cwd, findAutocompleteBinary()), {
      triggerCharacters: ["@"],
    }),
  );
  return editor;
}

function findAutocompleteBinary(): string | null {
  const pathValue = process.env.PATH ?? "";
  if (!pathValue) {
    return null;
  }
  if (pathValue === cachedPathEnv) {
    return cachedFdBinary;
  }

  const directories = pathValue.split(delimiter).filter(Boolean);
  let resolved: string | null = null;
  for (const binaryName of FD_BINARY_NAMES) {
    for (const directory of directories) {
      const candidate = join(directory, binaryName);
      try {
        accessSync(candidate, fsConstants.X_OK);
        resolved = candidate;
        break;
      } catch {
        // try next directory
      }
    }
    if (resolved) {
      break;
    }
  }

  cachedPathEnv = pathValue;
  cachedFdBinary = resolved;
  return resolved;
}
