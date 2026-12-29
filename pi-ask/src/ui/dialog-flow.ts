// The ask flow for hosts that show Pi's own dialogs instead of a terminal: RPC
// clients such as editors. It asks one question after another, because a dialog
// can neither go back nor hold a review screen.
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  applyRemoteAskResponse,
  type RemoteAskAnswer,
  type RemoteAskFlowHandle,
  type RemoteAskFlowOptions,
} from "../remote-ask.ts";
import { toAskResult } from "../result.ts";
import { dismissFlow, expireFlow } from "../state/transitions.ts";
import type { AskOption, AskQuestion, AskResult, AskState } from "../types.ts";

const TYPE_OWN = "Type your own answer";
const SKIP = "Skip this question";
const CANCEL_WITH_REASON = "Cancel and tell the agent why";
const MULTI_HINT = "Pick entries one at a time, then pick the last “Done” entry.";

interface Dialogs {
  input: (title: string, placeholder: string) => Promise<string | undefined>;
  select: (title: string, options: string[]) => Promise<string | undefined>;
}

type Outcome = { kind: "answer"; answer: RemoteAskAnswer } | { kind: "cancel"; reason?: string };

export async function runDialogFlow(
  ctx: Pick<ExtensionContext, "ui">,
  initialState: AskState,
  options: { remote?: RemoteAskFlowOptions; signal?: AbortSignal; timeoutSeconds: number },
): Promise<AskResult> {
  if (options.signal?.aborted) {
    return toAskResult(dismissFlow(initialState));
  }

  const closing = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let remoteFlow: RemoteAskFlowHandle | undefined;
  let settled: AskResult | undefined;

  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const settle = (state: AskState): boolean => {
    if (settled) {
      return false;
    }
    clearTimer();
    const result = toAskResult(state);
    settled = result;
    remoteFlow?.complete(result);
    closing.abort();
    return true;
  };

  const onExternalAbort = () => {
    settle(dismissFlow(initialState));
  };
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });

  if (options.remote) {
    remoteFlow = options.remote.runtime.startFlow({
      source: options.remote.source,
      toolCallId: options.remote.toolCallId,
      title: initialState.title,
      questions: initialState.questions,
      onSubmit(response) {
        if (settled) {
          return { ok: false, error: "flow_not_found", message: "Ask flow is not active." };
        }
        const { state, ...resolution } = applyRemoteAskResponse(initialState, response);
        if (resolution.ok) {
          settle(state);
        }
        return resolution;
      },
    });
  }

  const timeoutMs = options.timeoutSeconds * 1000;
  if (timeoutMs > 0) {
    timer = setTimeout(() => settle(expireFlow(initialState)), timeoutMs);
  }

  const signal = options.signal
    ? AbortSignal.any([options.signal, closing.signal])
    : closing.signal;
  /** Any response shows that someone is there, so only the first dialog can run out. */
  const show = async <T>(dialog: (opts: { signal: AbortSignal }) => Promise<T>) => {
    const response = await dialog({ signal });
    clearTimer();
    return response;
  };
  const dialogs: Dialogs = {
    input: (title, placeholder) => show((opts) => ctx.ui.input(title, placeholder, opts)),
    select: (title, entries) => show((opts) => ctx.ui.select(title, entries, opts)),
  };

  try {
    const finalState = await askQuestions(dialogs, initialState, () => settled, settle);
    if (!settled && finalState) {
      settle(finalState);
    }
    return settled ?? toAskResult(finalState ?? dismissFlow(initialState));
  } finally {
    options.signal?.removeEventListener("abort", onExternalAbort);
    clearTimer();
    remoteFlow?.dispose();
  }
}

async function askQuestions(
  dialogs: Dialogs,
  state: AskState,
  settled: () => AskResult | undefined,
  onResolve: (finalState: AskState) => void,
): Promise<AskState | undefined> {
  const answers: Record<string, RemoteAskAnswer> = {};
  for (let index = 0; index < state.questions.length; index++) {
    const question = state.questions[index];
    const outcome = await askQuestion(dialogs, question, dialogTitle(state, index));
    if (settled()) {
      return undefined;
    }
    if (outcome.kind === "cancel") {
      const dismissed = dismissFlow(state, outcome.reason);
      onResolve(dismissed);
      return dismissed;
    }
    answers[question.id] = outcome.answer;
  }
  const answered = applyRemoteAskResponse(state, { kind: "answer", answers });
  if (!answered.ok) {
    throw new Error(answered.message);
  }
  onResolve(answered.state);
  return answered.state;
}

async function askQuestion(
  dialogs: Dialogs,
  question: AskQuestion,
  title: string,
): Promise<Outcome> {
  const multi = question.type === "multi";
  const picked = new Set<string>();
  let customText: string | undefined;

  while (true) {
    const optionEntries = question.options.map((option, index) => {
      const box = multi ? `[${picked.has(option.value) ? "x" : " "}] ` : "";
      return `${index + 1}. ${box}${optionText(option)}`;
    });
    const custom = customText ? `${TYPE_OWN}: ${singleLine(customText)}` : TYPE_OWN;
    const done = `Done (${picked.size + (customText ? 1 : 0)} selected)`;
    const entries = [
      ...optionEntries,
      custom,
      SKIP,
      CANCEL_WITH_REASON,
      ...(multi && (picked.size > 0 || customText) ? [done] : []),
    ];

    const response = await dialogs.select(title, entries);
    if (!response?.trim()) {
      return { kind: "cancel" };
    }
    const option = question.options[optionEntries.indexOf(response)];
    if (option && !multi) {
      return { kind: "answer", answer: { values: [option.value] } };
    }
    if (option) {
      if (!picked.delete(option.value)) {
        picked.add(option.value);
      }
      continue;
    }
    if (response === SKIP) {
      return { kind: "answer", answer: { skipped: true } };
    }
    if (response === CANCEL_WITH_REASON) {
      const reason = await dialogs.input(CANCEL_WITH_REASON, "Reason");
      if (reason === undefined) {
        continue;
      }
      return { kind: "cancel", reason };
    }
    if (response !== done || !multi) {
      // A client may also send back text of its own, which is an answer like any typed one.
      const typed = response === custom ? await dialogs.input(title, "Type your answer") : response;
      if (typed === undefined) {
        continue;
      }
      customText = typed.trim() ? typed : undefined;
      if (multi || !customText) {
        continue;
      }
    }
    const values = question.options.map(({ value }) => value).filter((value) => picked.has(value));
    return { kind: "answer", answer: { values, customText } };
  }
}

function dialogTitle(state: AskState, index: number): string {
  const question = state.questions[index];
  const position = state.questions.length > 1 ? ` (${index + 1}/${state.questions.length})` : "";
  const lines = [
    `${state.title ? `${state.title} · ` : ""}${question.label}${position}`,
    question.prompt,
  ];
  for (const [optionIndex, option] of question.options.entries()) {
    if (option.preview) {
      lines.push("", `${optionIndex + 1}. ${option.label}`, option.preview);
    }
  }
  if (question.type === "multi") {
    lines.push("", MULTI_HINT);
  }
  return lines.join("\n");
}

function optionText(option: AskOption): string {
  const recommended = option.recommended ? " (recommended)" : "";
  const description = option.description ? ` — ${option.description}` : "";
  return singleLine(`${option.label}${recommended}${description}`);
}

function singleLine(text: string): string {
  return text.replaceAll(/\s+/g, " ").trim();
}
