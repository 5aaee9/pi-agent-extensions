import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { CustomEditor } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getKeybindings, isKeyRelease } from "@earendil-works/pi-tui";
import type { Component, TUI } from "@earendil-works/pi-tui";

import type { DiscoveredModel } from "./types.ts";
import { asRecord } from "./util.ts";

const HOUR = 60 * 60 * 1000;
const BUDGET = 24 * HOUR;
const RENEW_AFTER = 12 * HOUR;

// Codex's catalog guidance references tools specific to Codex. Keep developer
// instructions local to Pi rather than trusting a relay to supply them.
const GUIDANCE = `<persistent_mode>
Persist with the user's task until you have completed and verified the requested outcome. Follow long-running work through to completion and investigate failures. If blocked, try other approaches within scope. Share meaningful progress along the way.
Before finishing, consider what you would do if the user asked you to keep going. Do that work now if it would materially improve or verify the result. Respect the user's scope, permissions, time limits and stop requests. Stop when further work has no meaningful benefit.
</persistent_mode>`;

export function persistentDeadline(previous: number | undefined, now: number) {
  return previous === undefined || now >= previous - BUDGET + RENEW_AFTER ? now + BUDGET : previous;
}

function developer(text: string) {
  return { role: "developer", content: [{ type: "input_text", text }] };
}

export function persistentRequest(payload: unknown, modelId: string, deadline: number) {
  const request = asRecord(payload);
  if (request?.model !== modelId || !Array.isArray(request.input)) return undefined;
  const input: unknown[] = request.input.slice();
  // Pi resends the transcript. Keep this task's budget beside its prompt and
  // out of history, including when the response leads to another tool call.
  const user = input.findLastIndex((item) => asRecord(item)?.role === "user");
  const budget = `<developer_instructions>Use the 24-hour budget for thorough work and verification. The deadline renews every 12 hours while work continues.</developer_instructions>\n\nThe task deadline is ${new Date(deadline).toISOString()}.`;
  input.splice(user < 0 ? input.length : user, 0, developer(GUIDANCE), developer(budget));
  // Codex calls this effort persistent locally and disabled on the wire.
  return { ...request, input, reasoning: { ...asRecord(request.reasoning), effort: "disabled" } };
}

type Model = ExtensionContext["model"];

export function createPersistentMode(
  pi: ExtensionAPI,
  inventory: ReadonlyMap<string, readonly DiscoveredModel[]>,
) {
  let selected: Model;
  let enabled = false;
  let deadline: number | undefined;

  function clear() {
    enabled = false;
    deadline = undefined;
  }

  function eligible(model: Model) {
    return (
      model?.api === "openai-codex-responses" &&
      inventory
        .get(model.provider)
        ?.some((entry) => entry.id === model.id && entry.supportsPersistent) === true
    );
  }

  function atPersistentEntry(model: Model) {
    return (
      model !== undefined &&
      eligible(model) &&
      pi.getThinkingLevel() === getSupportedThinkingLevels(model).at(-1)
    );
  }

  function active(model: Model) {
    return (
      enabled &&
      model?.provider === selected?.provider &&
      model?.id === selected?.id &&
      atPersistentEntry(model)
    );
  }

  pi.on("session_start", (_event, ctx) => {
    clear();
    selected = ctx.model;
  });
  pi.on("model_select", (event) => {
    clear();
    selected = event.model;
  });
  pi.on("thinking_level_select", clear);
  pi.on("before_agent_start", () => {
    deadline = undefined;
  });

  return {
    active,
    refresh() {
      if (!eligible(selected)) clear();
    },
    // Pi reserves app.thinking.cycle. Only consume the two extra transitions
    // in the focused main editor. Dialogs and other models keep Pi's bindings.
    listen(ctx: ExtensionContext, tui: TUI & { getFocusedComponent?(): Component | null }) {
      if (ctx.mode !== "tui") return;
      const unsubscribe = ctx.ui.onTerminalInput((data) => {
        if (
          isKeyRelease(data) ||
          !getKeybindings().matches(data, "app.thinking.cycle") ||
          !atPersistentEntry(selected) ||
          tui.hasOverlay() ||
          !(tui.getFocusedComponent?.() instanceof CustomEditor)
        ) {
          return;
        }
        if (enabled) {
          clear();
          pi.setThinkingLevel("low");
        } else {
          enabled = true;
        }
        tui.requestRender();
        return { consume: true };
      });
      return () => {
        // Replacing the footer also removes the only indicator and exit key.
        unsubscribe();
        clear();
      };
    },
    apply(payload: unknown, model: Model) {
      if (!model || !active(model)) return undefined;
      deadline = persistentDeadline(deadline, Date.now());
      return persistentRequest(payload, model.id, deadline);
    },
  };
}
