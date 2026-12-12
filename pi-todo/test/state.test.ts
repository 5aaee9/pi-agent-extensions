import { describe, expect, it } from "vitest";

import { resolveCollapseKey, validateGuidanceFields } from "../config.ts";
import { buildToolResult, sanitizeTerminalText } from "../format.ts";
import { replayFromBranch } from "../replay.ts";
import { applyTaskMutation, changesState } from "../state.ts";
import { selectOverlayLayout } from "../todo-overlay.ts";
import { prepareTodoArguments } from "../todo.ts";
import { EMPTY_STATE, type Task, type TaskState } from "../types.ts";

describe("task reducer and dependency graph", () => {
  it("validates batch dependencies, sibling references, and reverse blocks in get", () => {
    const first = applyTaskMutation(EMPTY_STATE, "create", { subject: "Prereq" });
    const batch = applyTaskMutation(first.state, "create", {
      tasks: [
        { subject: "Step A", blockedBy: [1] },
        { subject: "Step B", blockedBy: [1] },
      ],
    });
    expect(batch.op.kind).toBe("create");
    expect(batch.state.tasks.map((t) => t.id)).toEqual([1, 2, 3]);

    const siblingErr = applyTaskMutation(first.state, "create", {
      tasks: [{ subject: "A" }, { subject: "B", blockedBy: [2] }],
    });
    expect(siblingErr.op).toEqual({
      kind: "error",
      message:
        "blockedBy: #2 is another item in this batch; create the prerequisite first, then the dependent with blockedBy",
    });

    const getRes = applyTaskMutation(batch.state, "get", { id: 1 });
    const formatted = buildToolResult("get", { id: 1 }, getRes.state, getRes.op).content[0].text;
    expect(formatted).toContain("  blocks: #2, #3");
  });

  it("rejects direct and multi-hop cycles while allowing diamond DAGs and edge swaps", () => {
    let state: TaskState = EMPTY_STATE;
    state = applyTaskMutation(state, "create", { subject: "T1" }).state;
    state = applyTaskMutation(state, "create", { subject: "T2", blockedBy: [1] }).state;
    state = applyTaskMutation(state, "create", { subject: "T3", blockedBy: [1] }).state;
    // Diamond: T4 blocked by T2 and T3 (both blocked by T1) is acyclic.
    const diamond = applyTaskMutation(state, "create", { subject: "T4", blockedBy: [2, 3] });
    expect(diamond.op.kind).toBe("create");

    // Multi-hop cycle: T1 -> T4 -> T2 -> T1.
    const cyclic = applyTaskMutation(diamond.state, "update", { id: 1, addBlockedBy: [4] });
    expect(cyclic.op).toEqual({
      kind: "error",
      message: "addBlockedBy would create a cycle in the blockedBy graph",
    });

    // Edge swap: remove T2->T1, then T1->T2 is valid.
    const swapped = applyTaskMutation(diamond.state, "update", { id: 2, removeBlockedBy: [1] });
    expect(swapped.op.kind).toBe("update");
    const reversed = applyTaskMutation(swapped.state, "update", { id: 1, addBlockedBy: [2] });
    expect(reversed.op.kind).toBe("update");
  });

  it("keeps state reference unchanged on no-op update", () => {
    const created = applyTaskMutation(EMPTY_STATE, "create", {
      subject: "Task",
      metadata: { a: 1 },
    });
    const noop = applyTaskMutation(created.state, "update", { id: 1, subject: "Task" });
    expect(noop.state).toBe(created.state);
    expect(changesState(noop.op)).toBe(false);
    expect(
      buildToolResult("update", { id: 1, subject: "Task" }, noop.state, noop.op).content[0].text,
    ).toBe("No change: #1 already matches the requested values (status: pending)");
  });
});

describe("replay clear reset", () => {
  it("resets from the last valid compact clear and ignores malformed clear records", () => {
    const created = applyTaskMutation(EMPTY_STATE, "create", { subject: "Before clear" });
    const cleared = applyTaskMutation(created.state, "clear", {});
    const after = applyTaskMutation(cleared.state, "create", { subject: "After clear" });
    const makeDetails = (
      action: "create" | "clear",
      params: Record<string, unknown>,
      res: typeof created,
    ) => JSON.parse(JSON.stringify(buildToolResult(action, params, res.state, res.op).details));

    const branch = [
      {
        type: "message",
        message: {
          role: "toolResult",
          toolName: "todo",
          details: { tasks: [{ id: 1, subject: "Old", status: "pending" }], nextId: 2 },
        },
      },
      {
        type: "custom",
        customType: "rpiv-todo-state",
        data: makeDetails("create", { action: "create", subject: "Before clear" }, created),
      },
      {
        type: "custom",
        customType: "rpiv-todo-state",
        data: makeDetails("clear", { action: "clear" }, cleared),
      },
      {
        type: "custom",
        customType: "rpiv-todo-state",
        data: makeDetails("create", { action: "create", subject: "After clear" }, after),
      },
      {
        type: "custom",
        customType: "rpiv-todo-state",
        data: { action: "clear", params: { action: "clear", id: "bad" } },
      },
    ];

    const state = replayFromBranch({ sessionManager: { getBranch: () => branch } });
    expect(state).toEqual({
      tasks: [{ id: 1, subject: "After clear", status: "pending" }],
      nextId: 2,
    });
  });
});

describe("overlay layout, sanitization, argument normalization, and config", () => {
  it("drops newest completed rows before truncating pending rows", () => {
    const tasks: Task[] = [
      { id: 1, subject: "Done 1", status: "completed" },
      { id: 2, subject: "Done 2", status: "completed" },
      { id: 3, subject: "Done 3", status: "completed" },
      { id: 4, subject: "Active", status: "in_progress" },
    ];
    const layout = selectOverlayLayout(tasks, 3, 3);
    expect(layout.visible.map((t) => t.id)).toEqual([1, 4]);
    expect(layout.hiddenCompleted).toBe(2);
    expect(layout.truncatedTail).toBe(0);

    const activeTasks: Task[] = [
      { id: 1, subject: "Done 1", status: "completed" },
      { id: 2, subject: "P1", status: "pending" },
      { id: 3, subject: "P2", status: "pending" },
      { id: 4, subject: "P3", status: "pending" },
    ];
    const tail = selectOverlayLayout(activeTasks, 1, 3);
    expect(tail.visible.map((t) => t.id)).toEqual([2, 3]);
    expect(tail.hiddenCompleted).toBe(1);
    expect(tail.truncatedTail).toBe(1);

    // Tight budgets (1 or 0) reserve the summary slot and never push beyond innerBudget (0).
    for (const budget of [1, 0]) {
      const tight = selectOverlayLayout(activeTasks, 1, budget);
      expect(tight.visible).toEqual([]);
      expect(tight.hiddenCompleted).toBe(1);
      expect(tight.truncatedTail).toBe(3);
    }
  });

  it("strips CSI/OSC/ESC/bidi controls and flattens line separators", () => {
    expect(sanitizeTerminalText("Plain task #1")).toBe("Plain task #1");
    expect(
      sanitizeTerminalText("\u001b[31mRed\u001b[0m\u001b]0;title\u0007\nline\t2\u2028ok\u202e"),
    ).toBe("Red line 2 ok");
  });

  it("decodes double-encoded tasks[] arguments without cloning well-formed args", () => {
    const clean = { action: "create", tasks: [{ subject: "A" }] };
    expect(prepareTodoArguments(clean)).toBe(clean);

    const doubleEncoded = {
      action: "create",
      tasks: JSON.stringify([JSON.stringify({ subject: "A" })]),
    };
    expect(prepareTodoArguments(doubleEncoded)).toEqual({
      action: "create",
      tasks: [{ subject: "A" }],
    });
  });

  it("validates collapseKey specs and guidance fields", () => {
    expect(resolveCollapseKey("alt+f12")).toBe("alt+f12");
    expect(resolveCollapseKey("off")).toBe("off");
    expect(resolveCollapseKey("ctrl+ctrl+t")).toBe("ctrl+shift+t");
    expect(resolveCollapseKey("ctr+]")).toBe("ctrl+shift+t");
    expect(resolveCollapseKey("alt+f13")).toBe("ctrl+shift+t");
    expect(resolveCollapseKey("toString+t")).toBe("ctrl+shift+t");
    expect(
      validateGuidanceFields({ promptSnippet: "Custom", promptGuidelines: ["One", ""] }),
    ).toEqual({ promptSnippet: "Custom" });
  });
});
