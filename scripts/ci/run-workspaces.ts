import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { CommandOptions, runCommand, runWithConcurrency } from "../e2e/runtime.ts";
import { isRecord, isStringArray } from "../release/json.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const COMMAND_TIMEOUT_MS = 600_000;

interface RunOutcome {
  readonly workspace: string;
  readonly passed: boolean;
  readonly durationMs: number;
  readonly output: string;
}

function discoverWorkspaces(kind: string | undefined): string[] {
  const manifestPath = join(ROOT, "package.json");
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!isRecord(parsed) || !isStringArray(parsed["workspaces"])) {
    throw new Error(`${manifestPath} must declare workspaces as an array of strings`);
  }
  const workspaces = parsed["workspaces"];
  if (kind === undefined) return [...workspaces];
  return workspaces.filter((name) => name.startsWith(`${kind}-`));
}

function parseOptions(): {
  readonly script: string;
  readonly targets: readonly string[];
  readonly concurrency: number;
} {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      script: { type: "string" },
      kind: { type: "string" },
      concurrency: { type: "string" },
    },
    allowPositionals: true,
    strict: true,
  });
  if (values.script === undefined || values.script === "") {
    throw new Error(
      "usage: node scripts/ci/run-workspaces.ts --script <name> [--kind pi|dsh] [--concurrency n] [workspaces...]",
    );
  }
  if (values.kind !== undefined && values.kind !== "pi" && values.kind !== "dsh") {
    throw new Error(`--kind must be pi or dsh, got ${values.kind}`);
  }
  const targets = positionals.length > 0 ? positionals : discoverWorkspaces(values.kind);
  if (targets.length === 0) {
    throw new Error("no matching workspaces to run");
  }
  let concurrency = Math.min(targets.length, Math.max(4, availableParallelism()));
  if (values.concurrency !== undefined) {
    const parsed = Number(values.concurrency);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error(`--concurrency must be a positive integer, got ${values.concurrency}`);
    }
    concurrency = Math.min(targets.length, parsed);
  }
  return { script: values.script, targets, concurrency };
}

async function runWorkspace(workspace: string, script: string): Promise<RunOutcome> {
  const started = Date.now();
  const result = await runCommand(
    "npm",
    ["run", script, "--if-present"],
    new CommandOptions(join(ROOT, workspace), COMMAND_TIMEOUT_MS, process.env),
  );
  const durationMs = Date.now() - started;
  const passed = result.code === 0 && !result.timedOut;
  const output = [result.stdout, result.stderr].filter((text) => text.trim() !== "").join("\n");
  const status = passed ? "passed" : "FAILED";
  console.log(`\n=== [${workspace}] npm run ${script} ${status} (${String(durationMs)}ms) ===`);
  if (output !== "") console.log(output);
  return { workspace, passed, durationMs, output };
}

async function main(): Promise<void> {
  const options = parseOptions();
  console.log(
    `[ci] running "npm run ${options.script}" across ${String(options.targets.length)} workspace(s) (concurrency=${String(options.concurrency)}): ${options.targets.join(", ")}`,
  );
  const outcomes = await runWithConcurrency(options.targets, options.concurrency, async (ws) => {
    const outcome = await runWorkspace(ws, options.script);
    return outcome;
  });
  const failed = outcomes.filter((outcome) => !outcome.passed);
  console.log(
    `[ci] summary: total=${String(outcomes.length)} passed=${String(outcomes.length - failed.length)} failed=${String(failed.length)}`,
  );
  if (failed.length > 0) {
    console.error(`[ci] failed workspaces: ${failed.map((item) => item.workspace).join(", ")}`);
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error: unknown) {
  console.error(`[ci] fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
