import type { Theme } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import type { Op } from "./state.ts";
import type {
  Task,
  TaskAction,
  TaskDetails,
  TaskMutationParams,
  TaskState,
  TaskStatus,
} from "./types.ts";

// ---------------------------------------------------------------------------
// Optional i18n bridge (@juicesharp/rpiv-i18n soft peer)
// ---------------------------------------------------------------------------

const I18N_NAMESPACE = "@juicesharp/rpiv-todo";
type ScopeFn = (key: string, fallback: string) => string;

let scopeImpl: ScopeFn = (_key, fallback) => fallback;
let hasI18nSdk = false;
try {
  const sdk = (await import("@juicesharp/rpiv-i18n")) as { scope: (ns: string) => ScopeFn };
  scopeImpl = sdk.scope(I18N_NAMESPACE);
  hasI18nSdk = true;
} catch {
  // Optional peer absent — keep inline English fallbacks.
}

export const t: ScopeFn = scopeImpl;

export async function registerI18nLocales(packageUrl: string): Promise<void> {
  if (!hasI18nSdk) return;
  try {
    const loader = (await import("@juicesharp/rpiv-i18n/loader")) as {
      registerLocalesFromDir: (ns: string, url: string, options?: { label?: string }) => void;
    };
    loader.registerLocalesFromDir(I18N_NAMESPACE, packageUrl, { label: "rpiv-todo" });
  } catch {
    // Older SDK without /loader subpath — keep inline English fallbacks.
  }
}

const STATUS_LABEL_ENTRY: Record<TaskStatus, readonly [string, string]> = {
  pending: ["status.pending", "pending"],
  in_progress: ["status.in_progress", "in progress"],
  completed: ["status.completed", "completed"],
  deleted: ["status.deleted", "deleted"],
};

export function formatStatusLabel(status: TaskStatus): string {
  const [key, fallback] = STATUS_LABEL_ENTRY[status];
  return t(key, fallback);
}

// ---------------------------------------------------------------------------
// Terminal sanitization
// ---------------------------------------------------------------------------

const UNSAFE_CHAR_PATTERN = String.raw`[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]`;
const HAS_UNSAFE_CHAR = new RegExp(UNSAFE_CHAR_PATTERN);
const UNSAFE_CHAR_GLOBAL = new RegExp(UNSAFE_CHAR_PATTERN, "g");
const CSI_SEQUENCE = new RegExp(String.raw`(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]`, "g");
const OSC_SEQUENCE = new RegExp(
  String.raw`(?:\u001b\]|\u009d)[^\u0007\u009c\u001b]*(?:\u0007|\u009c|\u001b\\)?`,
  "g",
);
const ESCAPE_SEQUENCE = new RegExp(String.raw`\u001b.`, "g");

export function sanitizeTerminalText(value: string): string {
  if (!HAS_UNSAFE_CHAR.test(value)) return value;
  return value
    .replace(CSI_SEQUENCE, "")
    .replace(OSC_SEQUENCE, "")
    .replace(ESCAPE_SEQUENCE, "")
    .replace(UNSAFE_CHAR_GLOBAL, (ch) =>
      ch === "\n" || ch === "\r" || ch === "\t" || ch === "\u2028" || ch === "\u2029" ? " " : "",
    );
}

// ---------------------------------------------------------------------------
// Tool response envelope
// ---------------------------------------------------------------------------

function formatIdList(ids: readonly number[], separator: string): string {
  return ids.map((id) => `#${id}`).join(separator);
}

function formatActiveForm(task: Task): string {
  return task.status === "in_progress" && task.activeForm
    ? ` (${sanitizeTerminalText(task.activeForm)})`
    : "";
}

function formatGetLines(task: Task, state: TaskState): string {
  const blocks: number[] = [];
  for (const other of state.tasks) {
    if (other.blockedBy?.includes(task.id)) blocks.push(other.id);
  }
  const lines = [`#${task.id} [${task.status}] ${sanitizeTerminalText(task.subject)}`];
  if (task.description) lines.push(`  description: ${sanitizeTerminalText(task.description)}`);
  if (task.activeForm) lines.push(`  activeForm: ${sanitizeTerminalText(task.activeForm)}`);
  if (task.blockedBy?.length) lines.push(`  blockedBy: ${formatIdList(task.blockedBy, ", ")}`);
  if (blocks.length > 0) lines.push(`  blocks: ${formatIdList(blocks, ", ")}`);
  if (task.owner) lines.push(`  owner: ${sanitizeTerminalText(task.owner)}`);
  return lines.join("\n");
}

function formatContent(op: Op, state: TaskState): string {
  switch (op.kind) {
    case "create":
      return op.tasks
        .map((task) => `Created #${task.id}: ${sanitizeTerminalText(task.subject)} (pending)`)
        .join("\n");
    case "update": {
      if (!op.changed) {
        return `No change: #${op.id} already matches the requested values (status: ${op.toStatus})`;
      }
      const transition =
        op.fromStatus !== op.toStatus ? ` (${op.fromStatus} → ${op.toStatus})` : "";
      return `Updated #${op.id}${transition}`;
    }
    case "delete":
      return `Deleted #${op.id}: ${sanitizeTerminalText(op.subject)}`;
    case "clear":
      return `Cleared ${op.count} tasks`;
    case "list": {
      const lines: string[] = [];
      for (const task of state.tasks) {
        if (
          (!op.includeDeleted && task.status === "deleted") ||
          (op.statusFilter && task.status !== op.statusFilter)
        ) {
          continue;
        }
        const block = task.blockedBy?.length ? ` ⛓ ${formatIdList(task.blockedBy, ",")}` : "";
        lines.push(
          `[${task.status}] #${task.id} ${sanitizeTerminalText(task.subject)}${formatActiveForm(task)}${block}`,
        );
      }
      return lines.length === 0 ? "No tasks" : lines.join("\n");
    }
    case "get":
      return formatGetLines(op.task, state);
    case "error":
      return `Error: ${op.message}`;
  }
}

export function buildToolResult(
  action: TaskAction,
  params: TaskMutationParams,
  state: TaskState,
  op: Op,
): { content: Array<{ type: "text"; text: string }>; details: TaskDetails } {
  const details = {
    action,
    params: params as Record<string, unknown>,
    // Field-only updates need a status hint when rendered from session JSON.
    ...(op.kind === "update" && params.status === undefined ? { taskStatus: op.toStatus } : {}),
    ...(op.kind === "error" ? { error: op.message } : {}),
  } as TaskDetails;
  // Expose live state in memory while keeping serialized session records compact.
  Object.defineProperties(details, {
    tasks: { value: state.tasks, enumerable: false },
    nextId: { value: state.nextId, enumerable: false },
  });
  return { content: [{ type: "text", text: formatContent(op, state) }], details };
}

// ---------------------------------------------------------------------------
// Overlay, /todos command, and tool card renderers
// ---------------------------------------------------------------------------

const STATUS_STYLE: Record<TaskStatus, readonly ["dim" | "warning" | "success" | "muted", string]> =
  {
    pending: ["dim", "○"],
    in_progress: ["warning", "◐"],
    completed: ["success", "●"],
    deleted: ["muted", "⊘"],
  };

const OVERLAY_GLYPH: Record<
  TaskStatus,
  readonly ["dim" | "warning" | "success" | "error", string]
> = {
  pending: ["dim", "○"],
  in_progress: ["warning", "◐"],
  completed: ["success", "✓"],
  deleted: ["error", "✗"],
};

const ACTION_GLYPH: Record<TaskAction, string> = {
  create: "+",
  update: "→",
  delete: "×",
  get: "›",
  list: "☰",
  clear: "∅",
};

export function formatOverlayTaskLine(task: Task, theme: Theme, showId: boolean): string {
  const [glyphColor, glyphChar] = OVERLAY_GLYPH[task.status];
  const isFinished = task.status === "completed" || task.status === "deleted";
  const subjectColor = task.status === "in_progress" ? "accent" : isFinished ? "muted" : "text";
  let subject = theme.fg(subjectColor, sanitizeTerminalText(task.subject));
  if (isFinished) subject = theme.strikethrough(subject);

  let line = theme.fg(glyphColor, glyphChar);
  if (showId) line += ` ${theme.fg("dim", `#${task.id}`)}`;
  line += ` ${subject}`;
  if (task.status === "in_progress" && task.activeForm) {
    line += ` ${theme.fg("muted", `(${sanitizeTerminalText(task.activeForm)})`)}`;
  }
  if (task.blockedBy?.length) {
    line += ` ${theme.fg("muted", `⛓ ${formatIdList(task.blockedBy, ",")}`)}`;
  }
  return line;
}

export function formatCommandTaskLine(task: Task, glyph: string): string {
  const block = task.blockedBy?.length ? `    ⛓ ${formatIdList(task.blockedBy, ",")}` : "";
  return `  ${glyph} #${task.id} ${sanitizeTerminalText(task.subject)}${formatActiveForm(task)}${block}`;
}

export function renderTodoCall(args: TaskMutationParams, theme: Theme, state: TaskState): Text {
  let text = theme.fg("toolTitle", theme.bold("todo "));
  if (args.action) text += theme.fg("muted", ACTION_GLYPH[args.action] ?? args.action);

  if (args.action === "create" && args.subject) {
    text += ` ${theme.fg("dim", sanitizeTerminalText(args.subject))}`;
  } else if (args.action === "create" && Array.isArray(args.tasks)) {
    text += ` ${theme.fg("dim", `${args.tasks.length} tasks`)}`;
  } else if (
    (args.action === "update" || args.action === "get" || args.action === "delete") &&
    args.id !== undefined
  ) {
    const subject = state.tasks.find((task) => task.id === args.id)?.subject;
    text += ` ${theme.fg("accent", subject ? sanitizeTerminalText(subject) : `#${args.id}`)}`;
  } else if (args.action === "list" && args.status) {
    text += ` ${theme.fg("muted", formatStatusLabel(args.status))}`;
  }
  return new Text(text, 0, 0);
}

type ToolResultView = { content?: Array<{ type: string; text?: string }>; details?: unknown };

function failureReason(result: ToolResultView, isError: boolean): string | undefined {
  const reducerError = (result.details as TaskDetails | undefined)?.error;
  if (!isError && !reducerError) return undefined;
  const message = reducerError ?? result.content?.find((c) => c.type === "text")?.text ?? "";
  return sanitizeTerminalText(message.split("\n")[0]);
}

function echoedStatus(
  details: (Omit<TaskDetails, "tasks" | "nextId"> & { tasks?: Task[] }) | undefined,
): TaskStatus | undefined {
  if (!details) return undefined;
  const params = details.params as TaskMutationParams | undefined;
  switch (details.action) {
    case "create":
      return details.tasks?.at(-1)?.status ?? "pending";
    case "update":
      return (
        params?.status ??
        details.taskStatus ??
        details.tasks?.find((task) => task.id === params?.id)?.status
      );
    case "delete":
      return details.tasks?.find((task) => task.id === params?.id)?.status ?? "deleted";
    case "list":
    case "get":
    case "clear":
      return undefined;
  }
}

export function renderTodoResult(result: ToolResultView, theme: Theme, isError = false): Text {
  const failure = failureReason(result, isError);
  if (failure !== undefined) {
    return new Text(theme.fg("error", failure ? `✗ ${failure}` : "✗"), 0, 0);
  }
  const status = echoedStatus(result.details as TaskDetails | undefined);
  if (status) {
    const [color, glyph] = STATUS_STYLE[status];
    return new Text(theme.fg(color, `${glyph} ${formatStatusLabel(status)}`), 0, 0);
  }
  return new Text(theme.fg("success", "✓"), 0, 0);
}
