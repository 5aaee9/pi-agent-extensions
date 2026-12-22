import type { ToolCall } from "@earendil-works/pi-ai";
import type {
  ExtensionAPI,
  ExtensionContext,
  SessionEntry,
  SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import { getAskPayloadEntryData, isValidAskPayloadData } from "./ask-payload-store.ts";
import { sendAskResult, withHiddenWorkingRow } from "./ask-tool.ts";
import type { RemoteAskRuntime } from "./remote-ask.ts";
import { isAskParamsSchemaValid } from "./schema.ts";
import { collectValidationIssues } from "./state/normalize.ts";
import type { AskParams } from "./types.ts";
import { runAskFlow } from "./ui/controller.ts";

export const ASK_PENDING_DISMISSED_ENTRY_TYPE = "ask:pending-dismissed";
const ASK_TOOL_NAME = "ask_user_question";
const REOPEN_REASONS: ReadonlySet<SessionStartEvent["reason"]> = new Set([
  "startup",
  "resume",
  "fork",
]);
const DISMISS_NOTICE = "Unanswered ask_user_question form dismissed; use /ask:replay to reopen it.";

interface PendingAskToolCall {
  params: AskParams;
  toolCallId: string;
}

function appendPendingAskDismissal(
  pi: Pick<ExtensionAPI, "appendEntry">,
  toolCallId: string,
): void {
  pi.appendEntry(ASK_PENDING_DISMISSED_ENTRY_TYPE, { toolCallId });
}

export function findPendingAskToolCall(
  ctx: Pick<ExtensionContext, "sessionManager">,
): PendingAskToolCall | undefined {
  const branch = ctx.sessionManager.getBranch();
  const resolvedToolCallIds = new Set<string>();
  const toolPayloadsBySourceId = new Map<string, unknown[]>();

  for (const entry of branch) {
    if (entry.type === "message" && entry.message.role === "toolResult") {
      resolvedToolCallIds.add(entry.message.toolCallId);
      continue;
    }
    if (entry.type !== "custom") {
      continue;
    }
    if (
      entry.customType === ASK_PENDING_DISMISSED_ENTRY_TYPE &&
      entry.data &&
      typeof entry.data === "object"
    ) {
      const toolCallId = (entry.data as { toolCallId?: unknown }).toolCallId;
      if (typeof toolCallId === "string") {
        resolvedToolCallIds.add(toolCallId);
      }
      continue;
    }
    const payload = getAskPayloadEntryData(entry);
    if (payload?.source === "tool" && typeof payload.sourceEntryId === "string") {
      const list = toolPayloadsBySourceId.get(payload.sourceEntryId);
      if (list) {
        list.push(payload);
      } else {
        toolPayloadsBySourceId.set(payload.sourceEntryId, [payload]);
      }
    }
  }

  for (let entryIndex = branch.length - 1; entryIndex >= 0; entryIndex--) {
    const toolCall = findUnresolvedAskToolCall(branch[entryIndex], resolvedToolCallIds);
    if (!toolCall) {
      continue;
    }
    const params = resolvePendingAskParams(toolPayloadsBySourceId.get(toolCall.id), toolCall);
    if (params) {
      return { params, toolCallId: toolCall.id };
    }
  }
  return;
}

export function registerPendingAskResume(pi: ExtensionAPI, remoteAsk: RemoteAskRuntime): void {
  let reopening = false;

  pi.on("session_start", (event, ctx) => {
    if (reopening || ctx.mode !== "tui" || !REOPEN_REASONS.has(event.reason)) {
      return;
    }

    const pendingAsk = findPendingAskToolCall(ctx);
    if (!pendingAsk) {
      return;
    }

    reopening = true;
    queueMicrotask(() => {
      reopenPendingAsk(pi, ctx, pendingAsk, remoteAsk)
        .catch((error) => {
          ctx.ui.notify(
            `Could not reopen unanswered ask_user_question form: ${error instanceof Error ? error.message : String(error)}`,
            "error",
          );
        })
        .finally(() => {
          reopening = false;
        });
    });
  });
}

async function reopenPendingAsk(
  pi: Pick<ExtensionAPI, "appendEntry" | "sendUserMessage">,
  ctx: ExtensionContext,
  pendingAsk: PendingAskToolCall,
  remoteAsk: RemoteAskRuntime,
): Promise<void> {
  ctx.ui.notify(
    `Reopening unanswered ask_user_question form: ${pendingAsk.params.questions.length} question(s).`,
    "info",
  );

  const result = await withHiddenWorkingRow(ctx, () =>
    runAskFlow(ctx, pendingAsk.params, {
      remote: { runtime: remoteAsk, source: "ask:resume", toolCallId: pendingAsk.toolCallId },
    }),
  );

  appendPendingAskDismissal(pi, pendingAsk.toolCallId);
  if (result.cancelled && !result.cancelReason) {
    ctx.ui.notify(DISMISS_NOTICE, "info");
    return;
  }

  sendAskResult(pi, result, ctx);
}

function findUnresolvedAskToolCall(
  entry: SessionEntry,
  resolvedToolCallIds: ReadonlySet<string>,
): ToolCall | undefined {
  if (
    entry.type !== "message" ||
    entry.message.role !== "assistant" ||
    entry.message.stopReason !== "toolUse"
  ) {
    return;
  }

  for (let partIndex = entry.message.content.length - 1; partIndex >= 0; partIndex--) {
    const part = entry.message.content[partIndex];
    if (
      part.type === "toolCall" &&
      part.name === ASK_TOOL_NAME &&
      !resolvedToolCallIds.has(part.id)
    ) {
      return part;
    }
  }
  return;
}

function resolvePendingAskParams(
  persistedPayloads: unknown[] | undefined,
  toolCall: ToolCall,
): AskParams | undefined {
  if (persistedPayloads) {
    for (let index = persistedPayloads.length - 1; index >= 0; index--) {
      const candidate = persistedPayloads[index];
      if (isValidAskPayloadData(candidate)) {
        return candidate.params;
      }
    }
  }

  const argumentsFallback = toolCall.arguments;
  if (
    isAskParamsSchemaValid(argumentsFallback) &&
    collectValidationIssues(argumentsFallback).length === 0
  ) {
    return argumentsFallback;
  }
  return;
}
