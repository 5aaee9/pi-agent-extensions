import assert from "node:assert/strict";

import { scenario } from "./scenario.ts";
import { PROBE_ARGS } from "./world.ts";

scenario(
  "expanding todos on the next turn reveals completed rows omitted by the line budget",
  { packages: ["pi-todo"] },
  async ({ world, probeServer, terminal }) => {
    await probeServer(() => ({ text: "Next turn finished" }));
    world.writeAgentFile("rpiv-todo/config.json", { maxWidgetLines: 4 });
    const timestamp = new Date().toISOString();
    const header = { type: "session", version: 3, id: "todo-session", cwd: world.cwd, timestamp };
    const entry = {
      type: "custom",
      id: "01962abc",
      parentId: null,
      timestamp,
      customType: "rpiv-todo-state",
      data: {
        tasks: [
          { id: 1, subject: "First draft", status: "completed" },
          { id: 2, subject: "Copy edit", status: "completed" },
          { id: 3, subject: "Review changes", status: "completed" },
          { id: 4, subject: "Final proof", status: "completed" },
          { id: 5, subject: "Publish", status: "pending" },
        ],
        nextId: 6,
      },
    };
    const session = world.writeAgentFile(
      "fixtures/todos.jsonl",
      `${JSON.stringify(header)}\n${JSON.stringify(entry)}\n`,
    );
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
