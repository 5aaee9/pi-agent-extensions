import { Compile } from "typebox/compile";
import { applyTaskMutation, freshState } from "./state.ts";
import {
  isRecord,
  STATE_ENTRY_TYPE,
  TASK_ACTIONS,
  TASK_STATUSES,
  TOOL_NAME,
  TodoParamsSchema,
  type CompactTaskDetails,
  type Task,
  type TaskMutationParams,
  type TaskState,
} from "./types.ts";

const VALID_ACTIONS: ReadonlySet<string> = new Set(TASK_ACTIONS);
const VALID_STATUSES: ReadonlySet<unknown> = new Set(TASK_STATUSES);

let compiledParams: { Check(value: unknown): boolean } | undefined;

function checkTodoParams(value: unknown): boolean {
  compiledParams ??= Compile(TodoParamsSchema);
  return compiledParams.Check(value);
}

function isTask(value: unknown): value is Task {
  if (!isRecord(value)) return false;
  return (
    Number.isSafeInteger(value.id) &&
    typeof value.subject === "string" &&
    VALID_STATUSES.has(value.status) &&
    (value.description === undefined || typeof value.description === "string") &&
    (value.activeForm === undefined || typeof value.activeForm === "string") &&
    (value.owner === undefined || typeof value.owner === "string") &&
    (value.blockedBy === undefined ||
      (Array.isArray(value.blockedBy) && value.blockedBy.every(Number.isSafeInteger))) &&
    (value.metadata === undefined || isRecord(value.metadata))
  );
}

function isLegacySnapshot(value: unknown): value is TaskState {
  return (
    isRecord(value) &&
    Array.isArray(value.tasks) &&
    value.tasks.every(isTask) &&
    Number.isSafeInteger(value.nextId)
  );
}

function isCompactTaskDetails(value: unknown): value is CompactTaskDetails {
  if (
    !isRecord(value) ||
    typeof value.action !== "string" ||
    !VALID_ACTIONS.has(value.action) ||
    !isRecord(value.params) ||
    Object.hasOwn(value, "tasks") ||
    Object.hasOwn(value, "nextId") ||
    value.error !== undefined
  ) {
    return false;
  }
  const candidate =
    value.params.action === value.action ? value.params : { ...value.params, action: value.action };
  return checkTodoParams(candidate);
}

function cloneSnapshot(details: TaskState): TaskState {
  return { tasks: details.tasks.map((task) => ({ ...task })), nextId: details.nextId };
}

/**
 * Scan backwards for the last full reset (legacy snapshot or compact `clear`),
 * returning the base state and the index immediately after it when found.
 */
function findLastReset(
  records: readonly unknown[],
): { base: TaskState; startIndex: number } | undefined {
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i];
    if (isLegacySnapshot(record)) return { base: cloneSnapshot(record), startIndex: i + 1 };
    if (isRecord(record) && record.action === "clear" && isCompactTaskDetails(record)) {
      return { base: freshState(), startIndex: i + 1 };
    }
  }
  return undefined;
}

function replayTail(records: readonly unknown[], startIndex: number, base: TaskState): TaskState {
  let state = base;
  for (let i = startIndex; i < records.length; i++) {
    const record = records[i];
    if (!isRecord(record) || record.action === "list" || record.action === "get") continue;
    if (isCompactTaskDetails(record)) {
      state = applyTaskMutation(state, record.action, record.params as TaskMutationParams).state;
    }
  }
  return state;
}

/**
 * Walk the branch chronologically and reconstruct task state from compact
 * action records and/or legacy full snapshots. Custom entries take precedence
 * once present so nested calls persist without double-applying direct calls.
 */
export function replayFromBranch(ctx: {
  sessionManager: { getBranch(): Iterable<unknown> };
}): TaskState {
  const customRecords: unknown[] = [];
  const toolResultRecords: unknown[] = [];

  for (const entry of ctx.sessionManager.getBranch()) {
    const value = entry as {
      type?: string;
      customType?: string;
      data?: unknown;
      message?: { role?: string; toolName?: string; details?: unknown };
    };

    if (value.type === "custom") {
      if (
        value.customType === STATE_ENTRY_TYPE &&
        (customRecords.length > 0 ||
          isCompactTaskDetails(value.data) ||
          isLegacySnapshot(value.data))
      ) {
        customRecords.push(value.data);
      }
      continue;
    }

    if (customRecords.length > 0 || value.type !== "message") continue;
    const message = value.message;
    if (message?.role === "toolResult" && message.toolName === TOOL_NAME) {
      toolResultRecords.push(message.details);
    }
  }

  const customReset = findLastReset(customRecords);
  if (customReset) return replayTail(customRecords, customReset.startIndex, customReset.base);

  const toolReset = findLastReset(toolResultRecords);
  const base = toolReset
    ? replayTail(toolResultRecords, toolReset.startIndex, toolReset.base)
    : replayTail(toolResultRecords, 0, freshState());
  return replayTail(customRecords, 0, base);
}
