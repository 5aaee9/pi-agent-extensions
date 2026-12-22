import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth } from "@earendil-works/pi-tui";
import { appendAskPayload } from "./ask-payload-store.ts";
import { getAskConfigStore } from "./config/store.ts";
import { UI_DIMENSIONS } from "./constants/ui.ts";
import type { RemoteAskRuntime } from "./remote-ask.ts";
import { renderResultText, summarizeResult, toAskResult } from "./result.ts";
import { AskParamsSchema } from "./schema.ts";
import {
  collectValidationIssues,
  normalizeValidatedQuestions,
  prepareAskParams,
  type ValidationOptions,
} from "./state/normalize.ts";
import { createStateFromQuestions } from "./state/transitions.ts";
import type {
  AskParams,
  AskQuestionInput,
  AskResult,
  AskState,
  AskValidationIssue,
} from "./types.ts";
import { runAskFlow } from "./ui/controller.ts";

const ASK_TOOL_DESCRIPTION =
  "Interactive clarification tool for cases where the next step depends on user preferences, missing requirements, or choosing between multiple valid directions. Ask a short structured interview, collect normalized answers, and continue using those answers explicitly instead of guessing. Supports single-select, multi-select, and preview-pane questions. Always include a stable `id` and non-empty `prompt` for every question, plus a machine-readable `value` and visible `label` for every option. Use `preview` only when every option includes `preview` text; descriptions alone are not enough.";

const ASK_TOOL_PROMPT_GUIDELINES = [
  "Use `ask_user_question` before making preference-sensitive decisions about scope, tone, UX, naming, architecture, docs, or implementation direction.",
  "When multiple valid directions exist, call `ask_user_question` with 1-3 concise questions instead of committing to one path on your own.",
  "When calling `ask_user_question`, prefer one focused decision per question. Use short labels. Provide clear, distinct options. Do not add filler options.",
  "When calling `ask_user_question`, always include a stable `id` and non-empty `prompt` for every question.",
  "When calling `ask_user_question`, always include a non-empty machine-readable `value` and visible `label` for every option.",
  "When calling `ask_user_question`, mark grounded preferences with `recommended: true` and use the option `description` to state the reason.",
  "When calling `ask_user_question`, choose question `type` from the question semantics: `single` means one answer is expected, `multi` means multiple answers could reasonably be selected, and `preview` means options need preview-pane detail.",
  'When calling `ask_user_question`, use `type: "preview"` only when every option includes non-empty `preview` text. Option descriptions do not satisfy this requirement.',
  "After an `ask_user_question` elaboration or follow-up note, prefer another structured `ask_user_question` follow-up if a choice is still needed instead of switching to plain-text multiple choice in chat.",
  "When prior `ask_user_question` answers narrow the branch, bundle the next 2-3 related unresolved decisions into one follow-up `ask_user_question` call when possible.",
  "Use one-at-a-time `ask_user_question` follow-up calls only when the next question materially depends on the previous answer.",
];

export function registerAskTool(pi: ExtensionAPI, remoteAsk?: RemoteAskRuntime) {
  pi.registerTool({
    name: "ask_user_question",
    label: "Ask User",
    description: ASK_TOOL_DESCRIPTION,
    exposure: "model-only",
    promptSnippet:
      "Clarify ambiguous or preference-sensitive decisions with a short interactive interview before proceeding",
    promptGuidelines: [...ASK_TOOL_PROMPT_GUIDELINES],
    parameters: AskParamsSchema,
    prepareArguments: (args) => prepareAskParams(args) as AskParams,
    execute: (toolCallId, params, signal, _onUpdate, ctx) =>
      executeAskTool(pi, toolCallId, params as AskParams, ctx, signal, remoteAsk),
    renderCall: renderAskToolCall,
    renderResult: renderAskToolResult,
  });
}

async function executeAskTool(
  pi: Pick<ExtensionAPI, "appendEntry">,
  toolCallId: string,
  params: AskParams,
  ctx: ExtensionContext,
  signal?: AbortSignal,
  remoteAsk?: RemoteAskRuntime,
) {
  const config = await getAskConfigStore().getConfig();
  const validation = validateParams(params, {
    presentSingleAsMulti: config.behaviour.presentSingleAsMulti,
  });
  if (!validation.ok) {
    return invalidPayloadResponse(params, validation.issues);
  }
  appendAskPayload(pi, { params, source: "tool", sourceEntryId: toolCallId });
  if (!ctx.hasUI) {
    return {
      content: [{ type: "text" as const, text: formatNonInteractiveMessage(validation.state) }],
      details: { ...toAskResult(validation.state), cancelled: true },
    };
  }
  return withHiddenWorkingRow(ctx, async () =>
    successfulResponse(
      await runAskFlow(ctx, params, {
        initialState: validation.state,
        remote: remoteAsk ? { runtime: remoteAsk, source: "tool", toolCallId } : undefined,
        signal,
        // The agent marks a question required when it cannot go on without the answer.
        timeoutSeconds: validation.state.questions.some((question) => question.required)
          ? 0
          : config.behaviour.questionTimeoutSeconds,
      }),
    ),
  );
}

function validateParams(
  params: AskParams,
  options: ValidationOptions = {},
): { ok: true; state: AskState } | { ok: false; issues: AskValidationIssue[] } {
  const issues = collectValidationIssues(params, options);
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    state: createStateFromQuestions(
      params.title?.trim() || undefined,
      normalizeValidatedQuestions(params, options),
    ),
  };
}

export function invalidPayloadResponse(params: AskParams, issues: AskValidationIssue[]) {
  return {
    content: [
      {
        type: "text" as const,
        text: [
          "Invalid ask_user_question payload:",
          ...issues.map((issue) => `- ${issue.path}: ${issue.message}`),
        ].join("\n"),
      },
    ],
    details: {
      title: params.title,
      cancelled: true,
      mode: "submit" as const,
      questions: [],
      answers: {},
      error: { kind: "invalid_input" as const, issues },
    } satisfies AskResult,
  };
}

function successfulResponse(result: AskResult) {
  return {
    content: [{ type: "text" as const, text: summarizeResult(result) }],
    details: result,
  };
}

export async function withHiddenWorkingRow<T>(
  ctx: ExtensionContext,
  run: () => Promise<T>,
): Promise<T> {
  ctx.ui.setWorkingVisible(false);
  try {
    return await run();
  } finally {
    ctx.ui.setWorkingVisible(true);
  }
}

export function sendAskResult(
  pi: Pick<ExtensionAPI, "sendUserMessage">,
  result: AskResult,
  ctx: Pick<ExtensionContext, "isIdle">,
): void {
  pi.sendUserMessage(summarizeResult(result), ctx.isIdle() ? undefined : { deliverAs: "followUp" });
}

type ToolTheme = ExtensionContext["ui"]["theme"];

function renderAskToolCall(args: unknown, theme: ToolTheme) {
  const params = args as AskParams;
  const labels = Array.isArray(params.questions)
    ? params.questions
        .map((question: AskQuestionInput, index) => question.label?.trim() || `Q${index + 1}`)
        .join(", ")
    : "";
  let text = theme.fg("toolTitle", theme.bold("ask_user_question "));
  text += theme.fg("muted", `${params.questions?.length ?? 0} question(s)`);
  if (labels) {
    text += theme.fg("dim", ` (${truncateToWidth(labels, UI_DIMENSIONS.callLabelTruncateWidth)})`);
  }
  return new Text(text, 0, 0);
}

function renderAskToolResult(
  result: { content: Array<{ type?: string; text?: string }>; details?: AskResult },
  _options: unknown,
  theme: ToolTheme,
) {
  const details = result.details;
  if (!(details && Array.isArray(details.questions))) {
    const text = result.content[0];
    return new Text(text?.type === "text" ? (text.text ?? "") : "", 0, 0);
  }
  const text = renderResultText(details);
  return new Text(details.error || details.cancelled ? theme.fg("warning", text) : text, 0, 0);
}

function formatNonInteractiveMessage(state: AskState): string {
  const lines = [
    "Needs user input: ask_user_question requires interactive TUI or RPC mode.",
    "Run same tool call in one of those modes, or ask user these questions manually:",
  ];

  for (let index = 0; index < state.questions.length; index++) {
    const question = state.questions[index];
    lines.push(`${index + 1}. ${question.label}: ${question.prompt}`);
    for (const option of question.options) {
      lines.push(`   - ${option.label} [${option.value}]`);
    }
    lines.push("   - Type your own [custom]");
  }

  lines.push(
    "details.questions contains normalized pending questions. details.answers stays empty until user responds.",
  );
  return lines.join("\n");
}
