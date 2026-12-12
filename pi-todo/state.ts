import {
  isRecord,
  type Task,
  type TaskAction,
  type TaskMutationParams,
  type TaskState,
  type TaskStatus,
} from "./types.ts";

export type Op =
  | { kind: "create"; tasks: readonly Task[] }
  | { kind: "update"; id: number; fromStatus: TaskStatus; toStatus: TaskStatus; changed: boolean }
  | { kind: "delete"; id: number; subject: string }
  | { kind: "list"; statusFilter?: TaskStatus; includeDeleted: boolean }
  | { kind: "get"; task: Task }
  | { kind: "clear"; count: number }
  | { kind: "error"; message: string };

interface ApplyResult {
  state: TaskState;
  op: Op;
}

const VALID_TRANSITIONS: Record<TaskStatus, ReadonlySet<TaskStatus>> = {
  pending: new Set(["in_progress", "completed", "deleted"]),
  in_progress: new Set(["pending", "completed", "deleted"]),
  completed: new Set(["deleted"]),
  deleted: new Set(),
};

const BATCH_ITEM_FIELDS = ["description", "activeForm", "blockedBy", "owner", "metadata"] as const;

export function changesState(op: Op): boolean {
  switch (op.kind) {
    case "create":
    case "delete":
    case "clear":
      return true;
    case "update":
      return op.changed;
    case "list":
    case "get":
    case "error":
      return false;
  }
}

function errorResult(state: TaskState, message: string): ApplyResult {
  return { state, op: { kind: "error", message } };
}

function indexTasksById(tasks: readonly Task[]): Map<number, Task> {
  const byId = new Map<number, Task>();
  for (const task of tasks) byId.set(task.id, task);
  return byId;
}

function replaceTaskAt(state: TaskState, index: number, task: Task): TaskState {
  const tasks = [...state.tasks];
  tasks[index] = task;
  return { tasks, nextId: state.nextId };
}

function buildCreatedTask(id: number, spec: TaskMutationParams, subject: string): Task {
  const task: Task = { id, subject, status: "pending" };
  if (spec.description) task.description = spec.description;
  if (spec.activeForm) task.activeForm = spec.activeForm;
  if (spec.blockedBy?.length) task.blockedBy = [...spec.blockedBy];
  if (spec.owner) task.owner = spec.owner;
  if (spec.metadata) task.metadata = { ...spec.metadata };
  return task;
}

function validateCreateBlockedBy(
  tasks: readonly Task[],
  blockedBy: readonly number[] | undefined,
  siblingStart: number,
  siblingEnd: number,
  byId?: ReadonlyMap<number, Task>,
): string | undefined {
  if (!blockedBy?.length) return undefined;
  const lookup = byId ?? (blockedBy.length > 1 ? indexTasksById(tasks) : undefined);
  for (const dep of blockedBy) {
    if (Number.isInteger(dep) && dep >= siblingStart && dep < siblingEnd) {
      return `blockedBy: #${dep} is another item in this batch; create the prerequisite first, then the dependent with blockedBy`;
    }
    const depTask = lookup ? lookup.get(dep) : tasks.find((t) => t.id === dep);
    if (!depTask) return `blockedBy: #${dep} not found`;
    if (depTask.status === "deleted") return `blockedBy: #${dep} is deleted`;
  }
  return undefined;
}

/**
 * Since the existing graph is acyclic, adding `newBlockedBy` edges from `taskId`
 * creates a cycle iff `taskId` is reachable from at least one node in `newBlockedBy`.
 */
function wouldCreateCycle(
  byId: ReadonlyMap<number, Task>,
  taskId: number,
  newBlockedBy: readonly number[],
): boolean {
  const visited = new Set<number>();
  const stack = [...newBlockedBy];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node === taskId) return true;
    if (visited.has(node)) continue;
    visited.add(node);
    const deps = byId.get(node)?.blockedBy;
    if (deps) {
      for (const dep of deps) stack.push(dep);
    }
  }
  return false;
}

function sameNumberList(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  if (a === b) return true;
  const len = a?.length ?? 0;
  if (len !== (b?.length ?? 0)) return false;
  for (let i = 0; i < len; i++) {
    if (a![i] !== b![i]) return false;
  }
  return true;
}

function taskChanged(before: Task, after: Task): boolean {
  return (
    before.subject !== after.subject ||
    before.status !== after.status ||
    before.description !== after.description ||
    before.activeForm !== after.activeForm ||
    before.owner !== after.owner ||
    !sameNumberList(before.blockedBy, after.blockedBy) ||
    (before.metadata !== after.metadata &&
      JSON.stringify(before.metadata ?? null) !== JSON.stringify(after.metadata ?? null))
  );
}

export function applyTaskMutation(
  state: TaskState,
  action: TaskAction,
  params: TaskMutationParams,
): ApplyResult {
  switch (action) {
    case "create": {
      const batch = params.tasks;
      if (Array.isArray(batch) && params.subject !== undefined) {
        return errorResult(state, "create requires subject or tasks[], not both");
      }

      if (Array.isArray(batch)) {
        const topLevel = BATCH_ITEM_FIELDS.filter((field) => params[field] !== undefined);
        if (topLevel.length > 0) {
          return errorResult(
            state,
            `create with tasks[] takes ${topLevel.join(", ")} on each item, not at the top level`,
          );
        }
        if (batch.length === 0) return errorResult(state, "tasks[] must be non-empty");

        const items: Array<{ spec: TaskMutationParams; subject: string }> = [];
        for (let i = 0; i < batch.length; i++) {
          const raw: unknown = batch[i];
          const spec = isRecord(raw) ? (raw as TaskMutationParams) : undefined;
          const subject = spec?.subject;
          if (!spec || typeof subject !== "string" || !subject.trim()) {
            return errorResult(state, `tasks[${i}]: subject required for create`);
          }
          items.push({ spec, subject });
        }

        let byId: Map<number, Task> | undefined;
        const siblingEnd = state.nextId + items.length;
        for (const item of items) {
          if (!item.spec.blockedBy?.length) continue;
          byId ??= indexTasksById(state.tasks);
          const err = validateCreateBlockedBy(
            state.tasks,
            item.spec.blockedBy,
            state.nextId,
            siblingEnd,
            byId,
          );
          if (err) return errorResult(state, err);
        }

        const created = items.map((item, i) =>
          buildCreatedTask(state.nextId + i, item.spec, item.subject),
        );
        return {
          state: { tasks: [...state.tasks, ...created], nextId: siblingEnd },
          op: { kind: "create", tasks: created },
        };
      }

      if (!params.subject?.trim()) return errorResult(state, "subject required for create");
      const err = validateCreateBlockedBy(state.tasks, params.blockedBy, 0, 0);
      if (err) return errorResult(state, err);
      const created = buildCreatedTask(state.nextId, params, params.subject);
      return {
        state: { tasks: [...state.tasks, created], nextId: state.nextId + 1 },
        op: { kind: "create", tasks: [created] },
      };
    }

    case "update": {
      if (params.id === undefined) return errorResult(state, "id required for update");
      const idx = state.tasks.findIndex((t) => t.id === params.id);
      if (idx === -1) return errorResult(state, `#${params.id} not found`);
      const current = state.tasks[idx];

      const hasMutation =
        params.subject !== undefined ||
        params.description !== undefined ||
        params.activeForm !== undefined ||
        params.status !== undefined ||
        params.owner !== undefined ||
        params.metadata !== undefined ||
        Boolean(params.addBlockedBy?.length) ||
        Boolean(params.removeBlockedBy?.length);
      if (!hasMutation) {
        return errorResult(
          state,
          "update requires at least one mutable field: subject, description, activeForm, status, owner, metadata, addBlockedBy, or removeBlockedBy",
        );
      }

      const newStatus = params.status ?? current.status;
      if (newStatus !== current.status && !VALID_TRANSITIONS[current.status].has(newStatus)) {
        return errorResult(state, `illegal transition ${current.status} → ${newStatus}`);
      }

      let newBlockedBy = current.blockedBy;
      if (params.removeBlockedBy?.length || params.addBlockedBy?.length) {
        let next = current.blockedBy ? [...current.blockedBy] : [];
        if (params.removeBlockedBy?.length) {
          const toRemove = new Set(params.removeBlockedBy);
          next = next.filter((dep) => !toRemove.has(dep));
        }
        if (params.addBlockedBy?.length) {
          const byId = indexTasksById(state.tasks);
          const seen = new Set(next);
          for (const dep of params.addBlockedBy) {
            if (dep === current.id) {
              return errorResult(state, `cannot block #${current.id} on itself`);
            }
            const depTask = byId.get(dep);
            if (!depTask) return errorResult(state, `addBlockedBy: #${dep} not found`);
            if (depTask.status === "deleted") {
              return errorResult(state, `addBlockedBy: #${dep} is deleted`);
            }
            if (!seen.has(dep)) {
              seen.add(dep);
              next.push(dep);
            }
          }
          if (wouldCreateCycle(byId, current.id, next)) {
            return errorResult(state, "addBlockedBy would create a cycle in the blockedBy graph");
          }
        }
        newBlockedBy = next.length > 0 ? next : undefined;
      }

      let newMetadata = current.metadata;
      if (params.metadata !== undefined) {
        const merged: Record<string, unknown> = { ...current.metadata };
        for (const [k, v] of Object.entries(params.metadata)) {
          if (v === null) delete merged[k];
          else merged[k] = v;
        }
        newMetadata = Object.keys(merged).length > 0 ? merged : undefined;
      }

      const updated: Task = { ...current, status: newStatus };
      if (params.subject !== undefined) updated.subject = params.subject;
      if (params.description !== undefined) updated.description = params.description;
      if (params.activeForm !== undefined) updated.activeForm = params.activeForm;
      if (params.owner !== undefined) updated.owner = params.owner;
      if (newBlockedBy !== undefined) updated.blockedBy = newBlockedBy;
      else delete updated.blockedBy;
      if (newMetadata !== undefined) updated.metadata = newMetadata;
      else delete updated.metadata;

      const changed = taskChanged(current, updated);
      return {
        state: changed ? replaceTaskAt(state, idx, updated) : state,
        op: {
          kind: "update",
          id: current.id,
          fromStatus: current.status,
          toStatus: newStatus,
          changed,
        },
      };
    }

    case "list":
      return {
        state,
        op: {
          kind: "list",
          includeDeleted: params.includeDeleted === true,
          ...(params.status !== undefined ? { statusFilter: params.status } : {}),
        },
      };

    case "get": {
      if (params.id === undefined) return errorResult(state, "id required for get");
      const task = state.tasks.find((t) => t.id === params.id);
      return task
        ? { state, op: { kind: "get", task } }
        : errorResult(state, `#${params.id} not found`);
    }

    case "delete": {
      if (params.id === undefined) return errorResult(state, "id required for delete");
      const idx = state.tasks.findIndex((t) => t.id === params.id);
      if (idx === -1) return errorResult(state, `#${params.id} not found`);
      const current = state.tasks[idx];
      if (current.status === "deleted") {
        return errorResult(state, `#${current.id} is already deleted`);
      }
      return {
        state: replaceTaskAt(state, idx, { ...current, status: "deleted" }),
        op: { kind: "delete", id: current.id, subject: current.subject },
      };
    }

    case "clear":
      return { state: freshState(), op: { kind: "clear", count: state.tasks.length } };
  }
}

// ---------------------------------------------------------------------------
// Per-session live store & foreground render pointer
// ---------------------------------------------------------------------------

const sessions = new Map<string, TaskState>();
let activeRenderSession = "";

export function freshState(): TaskState {
  return { tasks: [], nextId: 1 };
}

export function sid(ctx: { sessionManager: { getSessionId(): string } }): string {
  return ctx.sessionManager.getSessionId() ?? "";
}

export function getState(sessionId: string): TaskState {
  return sessions.get(sessionId) ?? freshState();
}

export function setState(sessionId: string, next: TaskState): void {
  sessions.set(sessionId, next);
}

export function evictSession(sessionId: string): void {
  sessions.delete(sessionId);
}

export function getRenderState(): TaskState {
  return sessions.get(activeRenderSession) ?? freshState();
}

export function getActiveRenderSession(): string {
  return activeRenderSession;
}

export function setActiveRenderSession(sessionId = ""): void {
  activeRenderSession = sessionId;
}
