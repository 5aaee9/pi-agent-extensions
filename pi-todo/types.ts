import { StringEnum } from "@earendil-works/pi-ai";
import { type Static, Type } from "typebox";

// Runtime identifiers preserved verbatim so existing session history replays.
export const TOOL_NAME = "todo";
export const STATE_ENTRY_TYPE = "rpiv-todo-state";

export const TASK_STATUSES = ["pending", "in_progress", "completed", "deleted"] as const;
export const TASK_ACTIONS = ["create", "update", "list", "get", "delete", "clear"] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskAction = (typeof TASK_ACTIONS)[number];

export interface Task {
  id: number;
  subject: string;
  description?: string;
  activeForm?: string;
  status: TaskStatus;
  blockedBy?: number[];
  owner?: string;
  metadata?: Record<string, unknown>;
}

export interface TaskState {
  tasks: Task[];
  nextId: number;
}

export const EMPTY_STATE: TaskState = { tasks: [], nextId: 1 };

export interface CompactTaskDetails {
  action: TaskAction;
  params: Record<string, unknown>;
  taskStatus?: TaskStatus;
  error?: string;
}

export interface TaskDetails extends CompactTaskDetails {
  tasks: Task[];
  nextId: number;
}

type CreateTaskInput = Omit<Task, "id" | "status">;

export interface TaskMutationParams extends Partial<CreateTaskInput> {
  action?: TaskAction;
  status?: TaskStatus;
  addBlockedBy?: number[];
  removeBlockedBy?: number[];
  id?: number;
  includeDeleted?: boolean;
  tasks?: CreateTaskInput[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const DescriptionSchema = Type.Optional(Type.String({ description: "Long-form task description" }));
const ActiveFormSchema = Type.Optional(
  Type.String({
    description:
      "Present-continuous spinner label shown while status is in_progress (e.g. 'writing tests')",
  }),
);
const OwnerSchema = Type.Optional(
  Type.String({ description: "Agent/owner assigned to this task" }),
);

const CreateTaskInputSchema = Type.Object({
  subject: Type.String({ description: "Task subject line" }),
  description: DescriptionSchema,
  activeForm: ActiveFormSchema,
  blockedBy: Type.Optional(
    Type.Array(Type.Number(), {
      description:
        "Existing task ids this item waits on. Cannot name another item in this same batch; create the prerequisite first, then the dependent with blockedBy.",
    }),
  ),
  owner: OwnerSchema,
  metadata: Type.Optional(
    Type.Record(Type.String(), Type.Unknown(), { description: "Arbitrary metadata" }),
  ),
});

export const TodoParamsSchema = Type.Object({
  action: StringEnum(TASK_ACTIONS),
  subject: Type.Optional(
    Type.String({ description: "Task subject line (required for create unless tasks[] is set)" }),
  ),
  description: DescriptionSchema,
  activeForm: ActiveFormSchema,
  status: Type.Optional(
    StringEnum(TASK_STATUSES, {
      description:
        "Set this task's status (update): one of pending, in_progress, completed, deleted. When action is list, filters returned tasks by this status.",
    }),
  ),
  blockedBy: Type.Optional(
    Type.Array(Type.Number(), { description: "Initial blockedBy ids (create only)" }),
  ),
  addBlockedBy: Type.Optional(
    Type.Array(Type.Number(), {
      description: "Task ids to add to blockedBy (update only, additive merge)",
    }),
  ),
  removeBlockedBy: Type.Optional(
    Type.Array(Type.Number(), {
      description: "Task ids to remove from blockedBy (update only, additive merge)",
    }),
  ),
  owner: OwnerSchema,
  metadata: Type.Optional(
    Type.Record(Type.String(), Type.Unknown(), {
      description: "Arbitrary metadata; pass null value for a key to delete that key on update",
    }),
  ),
  id: Type.Optional(Type.Number({ description: "Task id (required for update, get, delete)" })),
  includeDeleted: Type.Optional(
    Type.Boolean({
      description:
        "If true, list action returns deleted (tombstoned) tasks as well. Default: false.",
    }),
  ),
  tasks: Type.Optional(
    Type.Array(CreateTaskInputSchema, {
      description:
        "Batch create: independent tasks in one call, one-of with subject. The whole list is validated then committed together. Items cannot blockedBy each other; create the prerequisite first, then the dependent with blockedBy.",
    }),
  ),
});

export type TodoParams = Static<typeof TodoParamsSchema>;
