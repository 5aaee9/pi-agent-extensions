import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";

import { isRecord, isStringArray } from "../../release/json.ts";
import { CommandOptions, commandFailure, runCommand } from "../runtime.ts";
import { assertCleanTemporaryRoot, ROOT_DIR } from "./world.ts";

function piWorkspaces(): string[] {
  const manifestPath = join(ROOT_DIR, "package.json");
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!isRecord(parsed) || !isStringArray(parsed["workspaces"])) {
    throw new Error(`${manifestPath} must declare workspaces as an array of strings`);
  }
  return parsed["workspaces"].filter((name) => name.startsWith("pi-"));
}

function defaultE2eFiles(): string[] {
  const dir = join(ROOT_DIR, "scripts", "e2e", "pi");
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".e2e.ts"))
    .toSorted()
    .map((entry) => join("scripts", "e2e", "pi", entry));
}

function resolveConcurrency(): number {
  const raw = process.env["PI_E2E_CONCURRENCY"];
  if (raw !== undefined && raw !== "") {
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error(`PI_E2E_CONCURRENCY must be a positive integer, got ${raw}`);
    }
    return parsed;
  }
  return Math.min(8, Math.max(6, availableParallelism()));
}

async function packOne(name: string, targetDir: string): Promise<void> {
  const workDir = join(targetDir, `.pack-${name}`);
  mkdirSync(workDir, { recursive: true });
  const result = await runCommand(
    "npm",
    ["pack", "--ignore-scripts", "--silent", "--pack-destination", workDir],
    new CommandOptions(join(ROOT_DIR, name), 60_000, {
      ...process.env,
      HOME: workDir,
      npm_config_cache: join(workDir, "npm-cache"),
      npm_config_logs_dir: join(workDir, "npm-logs"),
      npm_config_update_notifier: "false",
      npm_config_fund: "false",
    }),
  );
  if (result.code !== 0 || result.timedOut) {
    throw new Error(commandFailure(result));
  }
  const tgz = readdirSync(workDir).find((entry) => entry.endsWith(".tgz"));
  if (tgz === undefined) {
    throw new Error(`npm pack produced no tarball for ${name}`);
  }
  renameSync(join(workDir, tgz), join(targetDir, `${name}.tgz`));
  rmSync(workDir, { recursive: true, force: true });
}

async function main(): Promise<void> {
  const files = process.argv.slice(2);
  const targets = files.length > 0 ? files : defaultE2eFiles();
  if (targets.length === 0) {
    throw new Error("no Pi E2E test files found");
  }
  assertCleanTemporaryRoot(tmpdir());
  const tarballDir = mkdtempSync(join(tmpdir(), "pi-e2e-tarballs-"));
  try {
    const packages = piWorkspaces();
    await Promise.all(
      packages.map(async (pkg) => {
        await packOne(pkg, tarballDir);
      }),
    );
    const concurrency = resolveConcurrency();
    const child = spawn(
      process.execPath,
      ["--test", `--test-concurrency=${String(concurrency)}`, ...targets],
      {
        cwd: ROOT_DIR,
        env: { ...process.env, PI_E2E_TARBALL_DIR: tarballDir },
        stdio: "inherit",
      },
    );
    const closed: unknown[] = await once(child, "close");
    process.exitCode = typeof closed[0] === "number" ? closed[0] : 1;
  } finally {
    rmSync(tarballDir, { recursive: true, force: true });
  }
}

try {
  await main();
} catch (error: unknown) {
  console.error(`[e2e:pi] fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
