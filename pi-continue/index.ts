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

const SETTLE_POLL_MS = 50;

interface PendingRetry {
  readonly entryId: string;
  started: boolean;
}

export default function piContinue(pi: ExtensionAPI) {
  let shutdown = false;
  let generation = 0;
  let continuing = false;
  let pendingRetry: PendingRetry | undefined;
  let cancelSettleWait: (() => void) | undefined;

  const resetInFlight = (): void => {
    generation += 1;
    continuing = false;
    pendingRetry = undefined;
    cancelSettleWait?.();
    cancelSettleWait = undefined;
  };

  const waitSettleStep = (): Promise<void> =>
    new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer);
        if (cancelSettleWait === finish) cancelSettleWait = undefined;
        resolve();
      };
      const timer = setTimeout(finish, SETTLE_POLL_MS);
      cancelSettleWait = finish;
    });

  const continueTurn = async (ctx: ExtensionContext): Promise<void> => {
    if (shutdown || continuing) return;
    if (pendingRetry) {
      const latest = findLatestInterrupted(ctx.sessionManager);
      if ((pendingRetry.started && ctx.isIdle()) || latest?.entryId !== pendingRetry.entryId) {
        // Recover if the triggered run aborted before agent_start/agent_settled or the branch moved on.
        pendingRetry = undefined;
      } else {
        return;
      }
    }

    const runGeneration = generation;
    continuing = true;
    try {
      // Wait for an abort or compaction to finish; never wait behind an active run so a later Esc stays interrupted.
      while (!ctx.isIdle()) {
        if (shutdown || generation !== runGeneration) return;
        if (ctx.signal && !ctx.signal.aborted) {
          ctx.ui.notify("Cannot continue while the agent is busy", "warning");
          return;
        }
        await waitSettleStep();
      }
      if (shutdown || generation !== runGeneration) return;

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
      const retry: PendingRetry = { entryId: interrupted.entryId, started: false };
      pendingRetry = retry;
      try {
        ctx.ui.notify(`Retrying interrupted or failed work with ${note}`, "info");
        pi.sendMessage(
          { customType: RETRY_TYPE, content: [], display: false },
          { triggerTurn: true },
        );
      } catch (error) {
        if (pendingRetry === retry) pendingRetry = undefined;
        throw error;
      }
      if (pendingRetry === retry && !ctx.isIdle()) {
        retry.started = true;
      }
    } finally {
      if (generation === runGeneration) continuing = false;
    }
  };

  pi.on("session_start", () => {
    shutdown = false;
    resetInFlight();
  });

  pi.on("session_shutdown", () => {
    shutdown = true;
    resetInFlight();
  });

  pi.on("session_tree", () => {
    resetInFlight();
  });

  pi.on("before_agent_start", () => {
    if (pendingRetry) pendingRetry.started = true;
  });

  pi.on("agent_start", () => {
    pendingRetry = undefined;
  });

  pi.on("agent_settled", () => {
    pendingRetry = undefined;
  });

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
      await continueTurn(ctx);
      // Print and JSON modes dispose the session when the command returns.
      if (ctx.mode === "print" || ctx.mode === "json") await ctx.waitForIdle();
    },
  });

  for (const shortcut of ["f5", "alt+r"] as const) {
    pi.registerShortcut(shortcut, {
      description: "Continue the interrupted turn",
      handler: (ctx) => continueTurn(ctx),
    });
  }
}
