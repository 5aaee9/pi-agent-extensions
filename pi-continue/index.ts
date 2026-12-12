import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";

const RETRY_TYPE = "pi-continue:retry";

type EntryMessage = Extract<SessionEntry, { type: "message" }>["message"];

interface InterruptedTurn {
  entryId: string;
  provider: string;
  model: string;
}

const isRetryMarker = (message: EntryMessage): boolean =>
  message.role === "custom" && message.customType === RETRY_TYPE;

/** Returns the interrupted turn, `null` to stop scanning, or `undefined` to skip. */
function matchInterrupted(entry: SessionEntry): InterruptedTurn | null | undefined {
  if (entry.type !== "message") return undefined;
  const { message } = entry;
  // A model switch can leave a system prompt update between the failure and the retry marker.
  if (message.role === "system" || isRetryMarker(message)) return undefined;
  return message.role === "assistant" &&
    (message.stopReason === "aborted" || message.stopReason === "error")
    ? { entryId: entry.id, provider: message.provider, model: message.model }
    : null;
}

/** Find an interrupted or failed turn at the end of the current conversational branch. */
export function findInterruptedTurn(entries: readonly SessionEntry[]): InterruptedTurn | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const match = matchInterrupted(entries[i]);
    if (match !== undefined) return match ?? undefined;
  }
}

function findLatestInterrupted(
  session: ExtensionContext["sessionManager"],
): InterruptedTurn | undefined {
  let entry = session.getLeafEntry();
  while (entry) {
    const match = matchInterrupted(entry);
    if (match !== undefined) return match ?? undefined;
    entry = entry.parentId ? session.getEntry(entry.parentId) : undefined;
  }
}

/**
 * Wait for an abort or compaction to finish, and report whether the session is free to retry.
 * Does not wait behind an active run so a later Esc stays interrupted.
 */
async function settle(ctx: ExtensionContext): Promise<boolean> {
  while (!ctx.isIdle()) {
    if (ctx.signal && !ctx.signal.aborted) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return true;
}

async function continueTurn(pi: ExtensionAPI, ctx: ExtensionContext): Promise<void> {
  if (!(await settle(ctx))) {
    ctx.ui.notify("Cannot continue while the agent is busy", "warning");
    return;
  }
  const interrupted = findLatestInterrupted(ctx.sessionManager);
  if (!interrupted) {
    ctx.ui.notify("No interrupted or failed turn to continue", "warning");
    return;
  }
  // With nothing selected Pi still reports a placeholder model ("unknown/unknown").
  const { model } = ctx;
  if (!model || !ctx.modelRegistry.find(model.provider, model.id)) {
    ctx.ui.notify("No model selected", "error");
    return;
  }
  const current = `${model.provider}/${model.id}`;
  const previous = `${interrupted.provider}/${interrupted.model}`;
  const note = current === previous ? current : `${current} (previously ${previous})`;
  ctx.ui.notify(`Retrying interrupted or failed work with ${note}`, "info");
  pi.sendMessage({ customType: RETRY_TYPE, content: [], display: false }, { triggerTurn: true });
}

export default function piContinue(pi: ExtensionAPI) {
  // Remove the empty trigger marker before every LLM call so no adapter sees an empty user message.
  pi.on("context", ({ messages }) => {
    if (!messages.some(isRetryMarker)) return;
    return { messages: messages.filter((message) => !isRetryMarker(message)) };
  });

  pi.registerCommand("continue", {
    description: "Retry the interrupted or failed turn with the currently selected model",
    handler: async (args, ctx) => {
      if (args.trim()) {
        ctx.ui.notify("Usage: /continue", "warning");
        return;
      }
      await continueTurn(pi, ctx);
      // Print and JSON modes dispose the session when the command returns.
      if (ctx.mode === "print" || ctx.mode === "json") await ctx.waitForIdle();
    },
  });

  for (const shortcut of ["f5", "alt+r"] as const) {
    pi.registerShortcut(shortcut, {
      description: "Continue the interrupted turn",
      handler: (ctx) => continueTurn(pi, ctx),
    });
  }
}
