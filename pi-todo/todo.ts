import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { validateGuidanceFields } from "./config.ts";
import {
  buildToolResult,
  formatCommandTaskLine,
  formatStatusLabel,
  renderTodoCall,
  renderTodoResult,
  t,
} from "./format.ts";
import {
  applyTaskMutation,
  changesState,
  getRenderState,
  getState,
  setState,
  sid,
} from "./state.ts";
import {
  isRecord,
  STATE_ENTRY_TYPE,
  TOOL_NAME,
  TodoParamsSchema,
  type Task,
  type TaskAction,
  type TaskMutationParams,
  type TodoParams,
} from "./types.ts";

const DEFAULT_PROMPT_SNIPPET = "Manage a task list to track multi-step progress";
const DEFAULT_PROMPT_GUIDELINES: string[] = [
  "Use `todo` for complex work with 3+ steps, when the user gives you a list of tasks, or immediately after receiving new instructions to capture requirements. Skip it for single trivial tasks and purely conversational requests.",
  "When starting a task from the todo list, mark it in_progress BEFORE beginning work. Mark it completed IMMEDIATELY when done — never batch completions. Exactly one task in_progress at a time.",
  "Never mark a task completed if tests are failing, the implementation is partial, or you hit unresolved errors — keep it in_progress and create a new task for the blocker instead.",
  "Task status is a 4-state machine: pending → in_progress → completed, plus deleted as a tombstone. Pass activeForm (present-continuous label, e.g. 'researching existing tool') when marking in_progress.",
  'To change a task\'s status, call update with the task id and the target status, e.g. {"action":"update","id":3,"status":"completed"} or {"action":"update","id":3,"status":"in_progress","activeForm":"writing tests"}. status is the field that changes the task; an update without a mutable field (status or another) is rejected.',
  "Use blockedBy to express dependencies (A is blocked by B). On create, pass blockedBy as the initial set. On update, use addBlockedBy / removeBlockedBy (additive merge — do not resend the full array). Cycles are rejected.",
  "To create several independent tasks at once, pass create with tasks: [{subject}, ...]. Do not also pass subject. tasks[] cannot blockedBy each other (ids do not exist until the call commits); create the prerequisite first, then the dependent with blockedBy. Dependency chains stay single-create.",
  "list hides tombstoned (deleted) tasks by default; pass includeDeleted:true to see them. Pass status to filter by a single status.",
  "Subject must be short and imperative (e.g. 'Research existing tool'); description is for long-form detail. activeForm is a present-continuous label shown while in_progress.",
];

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Undo double-encoded JSON strings in `tasks[]` before schema validation. */
export function prepareTodoArguments(args: unknown): TodoParams {
  if (!isRecord(args) || args.tasks === undefined) return args as TodoParams;
  const parsedTasks = typeof args.tasks === "string" ? parseJson(args.tasks) : args.tasks;
  if (!Array.isArray(parsedTasks)) return args as TodoParams;
  let decoded: unknown[] | undefined = parsedTasks === args.tasks ? undefined : [...parsedTasks];
  for (let i = 0; i < parsedTasks.length; i++) {
    const item: unknown = parsedTasks[i];
    if (typeof item !== "string") continue;
    const parsed = parseJson(item);
    if (!isRecord(parsed)) continue;
    decoded ??= [...parsedTasks];
    decoded[i] = parsed;
  }
  return (decoded ? { ...args, tasks: decoded } : args) as TodoParams;
}

export function registerTodoTool(pi: ExtensionAPI, rawGuidance?: unknown): void {
  const guidance = validateGuidanceFields(rawGuidance);
  pi.registerTool({
    name: TOOL_NAME,
    label: "Todo",
    description:
      "Manage a task list for tracking multi-step progress. Actions: create (new task, or several independent tasks at once via tasks[]), update (change status/fields/dependencies), list (all tasks, optionally filtered by status), get (single task details), delete (tombstone), clear (reset all). Status: pending → in_progress → completed, plus deleted tombstone. Use this to plan and track multi-step work like research, design, and implementation.",
    promptSnippet: guidance.promptSnippet ?? DEFAULT_PROMPT_SNIPPET,
    promptGuidelines: guidance.promptGuidelines ?? DEFAULT_PROMPT_GUIDELINES,
    parameters: TodoParamsSchema,
    prepareArguments: prepareTodoArguments,

    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const sessionId = sid(ctx);
      const action = params.action as TaskAction;
      const mutationParams = params as TaskMutationParams;
      const result = applyTaskMutation(getState(sessionId), action, mutationParams);
      setState(sessionId, result.state);
      const toolResult = buildToolResult(action, mutationParams, result.state, result.op);
      // Persist compact state mutations as custom entries so nested calls
      // (e.g. via ctx.executeTool) survive branch replay.
      if (changesState(result.op)) pi.appendEntry(STATE_ENTRY_TYPE, toolResult.details);
      return toolResult;
    },

    renderCall(args, theme) {
      return renderTodoCall(args as TaskMutationParams, theme, getRenderState());
    },

    renderResult(result, _opts, theme, context) {
      return renderTodoResult(result, theme, context?.isError);
    },
  });
}

export function registerTodosCommand(pi: ExtensionAPI): void {
  pi.registerCommand("todos", {
    description: "Show all todos on the current branch, grouped by status",
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) {
        ctx.ui.notify(
          t("command.requires_interactive", "/todos requires interactive mode"),
          "error",
        );
        return;
      }
      const pending: Task[] = [];
      const inProgress: Task[] = [];
      const completed: Task[] = [];
      for (const task of getState(sid(ctx)).tasks) {
        if (task.status === "pending") pending.push(task);
        else if (task.status === "in_progress") inProgress.push(task);
        else if (task.status === "completed") completed.push(task);
      }
      const total = pending.length + inProgress.length + completed.length;
      if (total === 0) {
        ctx.ui.notify(t("command.no_todos", "No todos yet. Ask the agent to add some!"), "info");
        return;
      }

      const header: string[] = [];
      if (completed.length > 0) {
        header.push(`${completed.length}/${total} ${formatStatusLabel("completed")}`);
      }
      if (inProgress.length > 0) {
        header.push(`${inProgress.length} ${formatStatusLabel("in_progress")}`);
      }
      if (pending.length > 0) {
        header.push(`${pending.length} ${formatStatusLabel("pending")}`);
      }

      const lines: string[] = [header.join(" · ")];
      const sections: ReadonlyArray<readonly [Task[], string, string, string]> = [
        [pending, "command.section.pending", "── Pending ──", "○"],
        [inProgress, "command.section.in_progress", "── In Progress ──", "◐"],
        [completed, "command.section.completed", "── Completed ──", "✓"],
      ];
      for (const [tasks, key, fallback, glyph] of sections) {
        if (tasks.length === 0) continue;
        lines.push(t(key, fallback));
        for (const task of tasks) lines.push(formatCommandTaskLine(task, glyph));
      }

      ctx.ui.notify(lines.join("\n"), "info");
    },
  });
}
