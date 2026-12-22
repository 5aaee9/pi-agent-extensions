import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Terminal } from "./pty.ts";
import { scenario } from "./scenario.ts";
import type { World } from "./world.ts";
import { PROBE_ARGS } from "./world.ts";

const ESC = String.fromCodePoint(0x1b);
/** Past Pi's 500 ms double-click interval; a double click selects a word instead. */
const SEPARATE_CLICK_MS = 600;

/** A saved session whose only entry is this todo list. */
function todoSession(world: World, tasks: readonly Readonly<Record<string, unknown>>[]): string {
  const timestamp = new Date().toISOString();
  const header = { type: "session", version: 3, id: "todo-session", cwd: world.cwd, timestamp };
  const entry = {
    type: "custom",
    id: "01962abc",
    parentId: null,
    timestamp,
    customType: "rpiv-todo-state",
    data: { tasks, nextId: tasks.length + 1 },
  };
  return world.writeAgentFile(
    "fixtures/todos.jsonl",
    `${JSON.stringify(header)}\n${JSON.stringify(entry)}\n`,
  );
}

/** Left-clicks where `text` was last drawn; fullscreen Pi addresses every line it draws. */
function clickOn(screen: Terminal, text: string): void {
  const drawn = screen.raw().slice(0, screen.raw().lastIndexOf(text));
  const row = drawn.slice(drawn.lastIndexOf(`${ESC}[2K`) - 8).match(/\[(?<row>\d+);1H/u)?.groups?.[
    "row"
  ];
  assert.ok(row !== undefined, `${text} is not on the screen`);
  screen.send(`${ESC}[<0;4;${row}M`);
  screen.send(`${ESC}[<0;4;${row}m`);
}

scenario(
  "clicking the todo heading collapses and expands the panel, and clicking a task does not",
  { packages: ["pi-todo"] },
  async ({ world, probeServer, terminal }) => {
    await probeServer();
    const session = todoSession(world, [{ id: 1, subject: "Copy edit", status: "pending" }]);
    const screen = terminal(["--session", session, ...PROBE_ARGS]);
    await screen.waitForText("Copy edit");

    // The task click comes first: were it to toggle, the heading click would expand instead.
    clickOn(screen, "Copy edit");
    clickOn(screen, "Todos (0/1)");
    await screen.waitForText("ctrl+shift+t to expand");
    const collapsed = screen.mark();
    await delay(SEPARATE_CLICK_MS);
    clickOn(screen, "Todos (0/1)");
    await screen.waitForText("Copy edit", { mark: collapsed });
  },
);

scenario(
  "a row budget of 0 turns the todo panel off and leaves /todos working",
  { packages: ["pi-todo"] },
  async ({ world, probeServer, terminal }) => {
    await probeServer(() => ({ text: "Turn finished" }));
    world.writeAgentFile("rpiv-todo/config.json", { maxWidgetLines: 0 });
    const session = todoSession(world, [{ id: 1, subject: "Copy edit", status: "pending" }]);
    const screen = terminal(["--session", session, ...PROBE_ARGS], {
      env: { XDG_CONFIG_HOME: world.agentDir },
    });
    await screen.waitForText("[Extensions]");
    screen.send("continue\r");
    await screen.waitForText("Turn finished");
    assert.doesNotMatch(screen.text(), /Todos \(|Copy edit/u);
    screen.send("/todos\r");
    await screen.waitForText("Copy edit");
  },
);

scenario(
  "expanding todos on the next turn reveals completed rows omitted by the line budget",
  { packages: ["pi-todo"] },
  async ({ world, probeServer, terminal }) => {
    await probeServer(() => ({ text: "Next turn finished" }));
    world.writeAgentFile("rpiv-todo/config.json", { maxWidgetLines: 4 });
    const session = todoSession(world, [
      { id: 1, subject: "First draft", status: "completed" },
      { id: 2, subject: "Copy edit", status: "completed" },
      { id: 3, subject: "Review changes", status: "completed" },
      { id: 4, subject: "Final proof", status: "completed" },
      { id: 5, subject: "Publish", status: "pending" },
    ]);
    const screen = terminal(["--session", session, ...PROBE_ARGS], {
      env: { XDG_CONFIG_HOME: world.agentDir },
    });
    await screen.waitForText("+3 more (3 completed)");
    assert.match(screen.text(), /First draft/u);
    assert.doesNotMatch(screen.text(), /Final proof/u);

    screen.send("continue\r");
    await screen.waitForText("Next turn finished");
    const mark = screen.mark();
    // Ctrl+O expands Pi's tool output and the todo widget.
    screen.send("\u000F");
    await screen.waitForText("Final proof", { mark });
    assert.doesNotMatch(screen.raw().slice(mark), /First draft/u);
  },
);
