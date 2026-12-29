/**
 * Reproducible TLC model-checker runner for `@indexyz/pi-ask`.
 *
 * Fetches a pinned, SHA-256-verified `tla2tools.jar` into the user cache outside
 * the git checkout (or uses `TLA2TOOLS_JAR` when provided), runs TLC in a
 * temporary metadata directory so the workspace stays clean, and reports a
 * structured pass/fail summary for each configuration.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const TLA_VERSION = "v1.8.0";
const TLA_JAR_URL = `https://github.com/tlaplus/tlaplus/releases/download/${TLA_VERSION}/tla2tools.jar`;
const TLA_JAR_SHA256 = "660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8";

const FORMAL_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SPEC = join(FORMAL_DIR, "AskFlow.tla");

interface ConfigEntry {
  readonly id: string;
  readonly label: string;
  readonly path: string;
}

const BUILTIN_CONFIGS: readonly ConfigEntry[] = [
  {
    id: "rpc-base",
    label: "RPC sequential dialog flow (2 questions, timeout, tool abort)",
    path: join(FORMAL_DIR, "AskFlowRpcBase.cfg"),
  },
  {
    id: "tui-base",
    label: "TUI manual-submit controller (2 questions, timeout, remote submit)",
    path: join(FORMAL_DIR, "AskFlowTuiBase.cfg"),
  },
  {
    id: "rpc-remote",
    label: "RPC dialog flow with concurrent remote submitters (1 question)",
    path: join(FORMAL_DIR, "AskFlowRpcRemote.cfg"),
  },
  {
    id: "rpc-timeout",
    label: "RPC dialog flow with dual-timer timeout race (1 question)",
    path: join(FORMAL_DIR, "AskFlowRpcTimeout.cfg"),
  },
  {
    id: "tui-autosubmit",
    label: "TUI controller with autoSubmitWhenAnsweredWithoutNotes (1 multi question)",
    path: join(FORMAL_DIR, "AskFlowTuiAutoSubmit.cfg"),
  },
  {
    id: "tui-signal",
    label: "TUI controller with external tool AbortSignal (1 question)",
    path: join(FORMAL_DIR, "AskFlowTuiSignal.cfg"),
  },
];

interface TlcRunResult {
  readonly config: ConfigEntry;
  readonly passed: boolean;
  readonly exitCode: number;
  readonly statsLine: string | undefined;
  readonly depthLine: string | undefined;
  readonly violationLine: string | undefined;
  readonly traceSteps: readonly string[];
  readonly rawOutput: string;
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function defaultCachePath(): string {
  const xdgCache = process.env["XDG_CACHE_HOME"];
  const cacheRoot =
    xdgCache !== undefined && xdgCache !== "" ? xdgCache : join(homedir(), ".cache");
  return join(cacheRoot, "tla2tools", TLA_VERSION, "tla2tools.jar");
}

async function ensureTlaJar(): Promise<string> {
  const override = process.env["TLA2TOOLS_JAR"];
  if (override !== undefined && override !== "") {
    if (!existsSync(override)) {
      throw new Error(`TLA2TOOLS_JAR points to a missing file: ${override}`);
    }
    return override;
  }

  const target = defaultCachePath();
  if (existsSync(target)) {
    const digest = sha256File(target);
    if (digest === TLA_JAR_SHA256) return target;
    throw new Error(
      `Cached tla2tools.jar SHA-256 mismatch at ${target} (expected ${TLA_JAR_SHA256}, got ${digest}). Delete the file and re-run.`,
    );
  }

  mkdirSync(dirname(target), { recursive: true });
  process.stderr.write(`Downloading tla2tools.jar (${TLA_VERSION}) to ${target}...\n`);
  const response = await fetch(TLA_JAR_URL);
  if (!response.ok) {
    throw new Error(`Failed to download ${TLA_JAR_URL}: HTTP ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== TLA_JAR_SHA256) {
    throw new Error(
      `Downloaded tla2tools.jar SHA-256 mismatch (expected ${TLA_JAR_SHA256}, got ${digest}).`,
    );
  }
  const tempPath = `${target}.${process.pid}.tmp`;
  writeFileSync(tempPath, bytes);
  renameSync(tempPath, target);
  return target;
}

function ensureJavaAvailable(): void {
  const probe = spawnSync("java", ["-version"], { encoding: "utf8" });
  if (probe.error !== undefined || probe.status !== 0) {
    throw new Error("java is required on PATH to run TLC (install a JDK and re-run).");
  }
}

function parseTlcOutput(config: ConfigEntry, exitCode: number, output: string): TlcRunResult {
  const lines = output.split(/\r?\n/u);
  const statsLine =
    lines.find((line) => /^\d+ states generated,/u.test(line)) ??
    lines.find((line) => line.includes("states generated,"));
  const depthLine = lines.find((line) => line.startsWith("The depth of the complete state graph"));
  const violationLine = lines.find(
    (line) =>
      line.startsWith("Error: Invariant ") ||
      line.startsWith("Error: Deadlock ") ||
      line.startsWith("Error: Temporal "),
  );
  const traceSteps = lines.filter(
    (line) =>
      /^State \d+:/u.test(line) || line === "Stuttering" || line.startsWith("Back to state "),
  );
  const passed =
    exitCode === 0 && output.includes("Model checking completed. No error has been found.");
  return {
    config,
    passed,
    exitCode,
    statsLine,
    depthLine,
    violationLine,
    traceSteps,
    rawOutput: output,
  };
}

function runTlc(jarPath: string, specPath: string, config: ConfigEntry): TlcRunResult {
  const metaDir = mkdtempSync(join(tmpdir(), "pi-ask-tlc-"));
  try {
    const result = spawnSync(
      "java",
      [
        "-XX:+UseParallelGC",
        "-cp",
        jarPath,
        "tlc2.TLC",
        "-noGenerateSpecTE",
        "-workers",
        "1",
        "-metadir",
        metaDir,
        "-config",
        config.path,
        specPath,
      ],
      { encoding: "utf8" },
    );
    const combined = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    return parseTlcOutput(config, result.status ?? 1, combined);
  } finally {
    rmSync(metaDir, { recursive: true, force: true });
  }
}

function selectConfigs(selector: string): readonly ConfigEntry[] {
  if (selector === "all") return BUILTIN_CONFIGS;
  const builtin = BUILTIN_CONFIGS.find((entry) => entry.id === selector);
  if (builtin !== undefined) return [builtin];
  const resolved = resolve(selector);
  if (!existsSync(resolved)) {
    const names = BUILTIN_CONFIGS.map((entry) => entry.id).join(", ");
    throw new Error(
      `Unknown config "${selector}". Use one of: all, ${names}, or a path to a .cfg file.`,
    );
  }
  return [{ id: selector, label: resolved, path: resolved }];
}

function printResult(result: TlcRunResult, verbose: boolean): void {
  const badge = result.passed ? "PASS" : "FAIL";
  process.stdout.write(`\n[${badge}] ${result.config.id}: ${result.config.label}\n`);
  if (result.statsLine !== undefined) process.stdout.write(`  ${result.statsLine}\n`);
  if (result.depthLine !== undefined) process.stdout.write(`  ${result.depthLine}\n`);
  if (result.violationLine !== undefined) process.stdout.write(`  ${result.violationLine}\n`);
  if (!result.passed && result.traceSteps.length > 0) {
    process.stdout.write("  Shortest counterexample trace:\n");
    for (const step of result.traceSteps) {
      process.stdout.write(`    ${step}\n`);
    }
  }
  if (verbose || (!result.passed && result.traceSteps.length === 0)) {
    process.stdout.write("\n--- TLC raw output ---\n");
    process.stdout.write(`${result.rawOutput}\n`);
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      config: { type: "string", default: "all" },
      spec: { type: "string", default: DEFAULT_SPEC },
      verbose: { type: "boolean", default: false },
    },
    strict: true,
  });

  ensureJavaAvailable();
  const jarPath = await ensureTlaJar();
  const specPath = resolve(values.spec);
  if (!existsSync(specPath)) {
    throw new Error(`Spec file not found: ${specPath}`);
  }
  const configs = selectConfigs(values.config);
  let failed = 0;
  for (const config of configs) {
    const result = runTlc(jarPath, specPath, config);
    printResult(result, values.verbose);
    if (!result.passed) failed += 1;
  }
  if (failed > 0) {
    process.exitCode = 1;
  }
}

await main();
