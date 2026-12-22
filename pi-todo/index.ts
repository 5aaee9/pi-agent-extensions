import type { ExtensionAPI, ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { COLLAPSE_KEY_OFF, loadConfig, resolveCollapseKey } from "./config.ts";
import { registerI18nLocales } from "./format.ts";
import { replayFromBranch } from "./replay.ts";
import {
  evictSession,
  getActiveRenderSession,
  getRenderState,
  setActiveRenderSession,
  setState,
  sid,
} from "./state.ts";
import { TodoOverlay } from "./todo-overlay.ts";
import { registerTodosCommand, registerTodoTool } from "./todo.ts";
import { TOOL_NAME } from "./types.ts";

await registerI18nLocales(import.meta.url);

// Pi's ExtensionRunner throws this phrase from an invalidated ctx proxy after
// session replacement; match it so genuine replay bugs still propagate.
const STALE_CTX_RE = /stale after session replacement/;

function isStaleCtxError(error: unknown): boolean {
  return STALE_CTX_RE.test(String(error));
}

export default function (pi: ExtensionAPI) {
  let todoOverlay: TodoOverlay | undefined;
  let uiCtx: ExtensionUIContext | undefined;

  function updateTodoOverlay(resetCompletedDisplayState = false): void {
    if (!uiCtx) return;
    if (!todoOverlay && !getRenderState().tasks.some((task) => task.status !== "deleted")) return;
    todoOverlay ??= new TodoOverlay();
    todoOverlay.setUICtx(uiCtx);
    if (resetCompletedDisplayState) todoOverlay.resetCompletedDisplayState();
    todoOverlay.update();
  }

  const config = loadConfig();
  registerTodoTool(pi, config.guidance);
  registerTodosCommand(pi);

  const collapseKey = resolveCollapseKey(config.collapseKey);
  if (collapseKey !== COLLAPSE_KEY_OFF) {
    pi.registerShortcut(collapseKey as KeyId, {
      description: "Collapse or expand the todo overlay",
      handler: (ctx) => {
        if (!ctx.hasUI || !todoOverlay?.isRegistered()) return;
        todoOverlay.toggleCollapse();
      },
    });
  }

  const replayAndRefresh = (
    ctx: Parameters<typeof sid>[0] & Parameters<typeof replayFromBranch>[0],
  ): void => {
    let isForeground = false;
    try {
      const id = sid(ctx);
      setState(id, replayFromBranch(ctx));
      isForeground = id === getActiveRenderSession();
    } catch (error) {
      if (!isStaleCtxError(error)) throw error;
    }
    if (isForeground) updateTodoOverlay(true);
  };

  pi.on("session_start", (_event, ctx) => {
    let id: string;
    try {
      id = sid(ctx);
      setState(id, replayFromBranch(ctx));
    } catch (error) {
      if (!isStaleCtxError(error)) throw error;
      return;
    }
    if (!ctx.hasUI) return;
    if (getActiveRenderSession() === "") setActiveRenderSession(id);
    if (id !== getActiveRenderSession()) return;
    uiCtx = ctx.ui;
    updateTodoOverlay(true);
  });

  pi.on("session_compact", (_event, ctx) => {
    replayAndRefresh(ctx);
  });

  pi.on("session_tree", (_event, ctx) => {
    replayAndRefresh(ctx);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    let sessionId: string;
    try {
      sessionId = sid(ctx);
    } catch (error) {
      if (!isStaleCtxError(error)) throw error;
      sessionId = "";
    }
    evictSession(sessionId);
    if (sessionId === "" || sessionId === getActiveRenderSession()) {
      uiCtx = undefined;
      try {
        todoOverlay?.dispose();
      } finally {
        todoOverlay = undefined;
        setActiveRenderSession("");
      }
    }
  });

  // Reads live state at render time; branch is stale until message_end.
  pi.on("tool_execution_end", (event) => {
    if (event.toolName !== TOOL_NAME || event.isError) return;
    updateTodoOverlay();
  });

  pi.on("agent_start", (_event, ctx) => {
    let id: string;
    try {
      id = sid(ctx);
    } catch (error) {
      if (!isStaleCtxError(error)) throw error;
      return;
    }
    // A child session can share this instance; its run is not the panel's next turn.
    if (id !== getActiveRenderSession()) return;
    todoOverlay?.hideCompletedTasksFromPreviousTurn();
  });
}
