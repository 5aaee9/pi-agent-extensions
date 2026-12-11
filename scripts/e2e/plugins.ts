import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { isRecord, isStringArray, type JsonRecord } from "../release/json.ts";
import {
  CommandOptions,
  commandFailure,
  runCommand,
  runWithConcurrency,
  shorten,
} from "./runtime.ts";

interface PluginPackage {
  readonly dir: string;
  readonly name: string;
  readonly kind: "pi" | "dsh";
  readonly smoke: string | null;
}
interface PackageResult {
  readonly package: PluginPackage;
  readonly passed: boolean;
}
const DEFAULT_TIMEOUT_MS = 120_000;
const rootDir = resolve(import.meta.dirname, "../..");

function manifest(path: string): JsonRecord {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(value)) throw new Error(`${path} must contain a JSON object`);
  return value;
}
function discoverPackages(): PluginPackage[] {
  const root = manifest(join(rootDir, "package.json"));
  const workspaces = root["workspaces"];
  if (!isStringArray(workspaces)) throw new Error("root package.json workspaces must be strings");
  const packages: PluginPackage[] = [];
  for (const workspace of workspaces) {
    const dir = resolve(rootDir, workspace);
    const path = join(dir, "package.json");
    const packageManifest = manifest(path);
    if (packageManifest["private"] === true) continue;
    const name = packageManifest["name"];
    if (typeof name !== "string" || name === "")
      throw new Error(`${path} must declare a package name`);
    const pi = isRecord(packageManifest["pi"]) ? packageManifest["pi"] : null;
    const dsh = isRecord(packageManifest["dsh"]) ? packageManifest["dsh"] : null;
    if (pi !== null && dsh !== null)
      throw new Error(`${path} cannot declare both pi and dsh manifests`);
    if (pi !== null) {
      if (!isStringArray(pi["extensions"]) || pi["extensions"].length === 0)
        throw new Error(`${path} pi.extensions must be a non-empty array of strings`);
      packages.push({ dir, name, kind: "pi", smoke: null });
    } else if (dsh !== null) {
      const release = packageManifest["release"];
      const smoke = isRecord(release) ? release["smoke"] : undefined;
      if (
        typeof smoke !== "string" ||
        smoke === "" ||
        smoke.startsWith("/") ||
        !smoke.endsWith(".ts")
      )
        throw new Error(`${path} must declare a relative release.smoke .ts script`);
      packages.push({ dir, name, kind: "dsh", smoke });
    }
  }
  return packages.toSorted((left, right) => left.name.localeCompare(right.name));
}
function npmEnvironment(): NodeJS.ProcessEnv {
  return { ...process.env, CI: "1", npm_config_update_notifier: "false", npm_config_fund: "false" };
}
function piBinary(packageDir: string): string {
  const packagePath = join(packageDir, "package.json");
  const devDeps = manifest(packagePath)["devDependencies"];
  const expected = isRecord(devDeps) ? devDeps["@earendil-works/pi-coding-agent"] : undefined;
  const hostPath = findPackageJSON("@earendil-works/pi-coding-agent", pathToFileURL(packagePath));
  if (hostPath === undefined)
    throw new Error(`Pi is not installed for ${packageDir}; run npm install`);
  const host = manifest(hostPath);
  const installed = host["version"];
  if (typeof expected !== "string" || installed !== expected)
    throw new Error(
      `Pi version mismatch for ${packageDir}: expected ${String(expected)}, installed ${String(installed)}; run npm install`,
    );
  const bin = isRecord(host["bin"]) ? host["bin"]["pi"] : undefined;
  if (typeof bin !== "string") throw new Error(`${hostPath} does not declare bin.pi`);
  return resolve(dirname(hostPath), bin);
}
function parseRpcResponse(output: string): JsonRecord | undefined {
  return output
    .split("\n")
    .flatMap((line) => {
      try {
        const value: unknown = JSON.parse(line);
        return isRecord(value) ? [value] : [];
      } catch {
        return [];
      }
    })
    .find((value) => value["type"] === "response" && value["command"] === "get_commands");
}
async function packAndInstallPi(
  pkg: PluginPackage,
  pi: string,
  tempRoot: string,
  environment: Readonly<NodeJS.ProcessEnv>,
  timeoutMs: number,
): Promise<void> {
  const packDir = join(tempRoot, "pack");
  mkdirSync(packDir, { recursive: true });
  const pack = await runCommand(
    "npm",
    ["pack", "--ignore-scripts", "--pack-destination", packDir, "--json"],
    new CommandOptions(pkg.dir, timeoutMs, environment),
  );
  if (pack.code !== 0 || pack.timedOut) throw new Error(commandFailure(pack));
  const tarball = readdirSync(packDir).find((entry) => entry.endsWith(".tgz"));
  if (tarball === undefined)
    throw new Error(`npm pack produced no tarball\n${shorten(pack.stdout)}`);
  const install = await runCommand(
    process.execPath,
    [pi, "install", `npm:${pkg.name}@file:${join(packDir, tarball)}`],
    new CommandOptions(join(tempRoot, "cwd"), timeoutMs, {
      ...environment,
      npm_config_offline: "true",
    }),
  );
  if (install.code !== 0 || install.timedOut) throw new Error(commandFailure(install));
}
async function checkPi(pkg: PluginPackage, timeoutMs: number): Promise<void> {
  const pi = piBinary(pkg.dir);
  const tempRoot = mkdtempSync(join(tmpdir(), "pi-e2e-load-"));
  for (const dir of ["agent", "home", "cwd"]) mkdirSync(join(tempRoot, dir), { recursive: true });
  const environment = {
    ...npmEnvironment(),
    HOME: join(tempRoot, "home"),
    PI_CODING_AGENT_DIR: join(tempRoot, "agent"),
    PI_OFFLINE: "1",
    npm_config_cache: join(tempRoot, "npm-cache"),
    npm_config_logs_dir: join(tempRoot, "npm-logs"),
  };
  try {
    await packAndInstallPi(pkg, pi, tempRoot, environment, timeoutMs);
    const result = await runCommand(
      process.execPath,
      [
        pi,
        "--mode",
        "rpc",
        "--no-session",
        "--no-skills",
        "--no-prompt-templates",
        "--no-themes",
        "--no-context-files",
        "--approve",
        "--offline",
        "--no-builtin-tools",
      ],
      new CommandOptions(
        join(tempRoot, "cwd"),
        timeoutMs,
        environment,
        '{"type":"get_commands"}\n',
      ),
    );
    if (result.code !== 0 || result.timedOut) throw new Error(commandFailure(result));
    if (parseRpcResponse(result.stdout)?.["success"] !== true)
      throw new Error(
        `Pi RPC did not return a successful get_commands response\n${commandFailure(result)}`,
      );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}
async function checkDsh(pkg: PluginPackage, timeoutMs: number): Promise<void> {
  if (pkg.smoke === null) throw new Error("DSH package has no release.smoke script");
  const tempRoot = mkdtempSync(join(tmpdir(), "dsh-e2e-"));
  const packDir = join(tempRoot, "pack");
  const installDir = join(tempRoot, "install");
  const cacheDir = join(tempRoot, "npm-cache");
  for (const dir of [packDir, installDir, cacheDir]) mkdirSync(dir, { recursive: true });
  try {
    const commandOptions = new CommandOptions(pkg.dir, timeoutMs, {
      ...npmEnvironment(),
      npm_config_cache: cacheDir,
    });
    const build = await runCommand("npm", ["run", "build"], commandOptions);
    if (build.code !== 0 || build.timedOut) throw new Error(commandFailure(build));
    const pack = await runCommand(
      "npm",
      ["pack", "--ignore-scripts", "--pack-destination", packDir, "--json"],
      commandOptions,
    );
    if (pack.code !== 0 || pack.timedOut) throw new Error(commandFailure(pack));
    const tarball = readdirSync(packDir).find((entry) => entry.endsWith(".tgz"));
    if (tarball === undefined)
      throw new Error(`npm pack produced no tarball\n${shorten(pack.stdout)}`);
    const install = await runCommand(
      "npm",
      ["install", "--ignore-scripts", "--omit=peer", "--legacy-peer-deps", join(packDir, tarball)],
      new CommandOptions(installDir, timeoutMs, {
        ...npmEnvironment(),
        npm_config_cache: cacheDir,
      }),
    );
    if (install.code !== 0 || install.timedOut) throw new Error(commandFailure(install));
    const packagePath = join(installDir, "node_modules", ...pkg.name.split("/"));
    const smoke = await runCommand(
      process.execPath,
      [resolve(pkg.dir, pkg.smoke), packagePath],
      commandOptions,
    );
    if (smoke.code !== 0 || smoke.timedOut) throw new Error(commandFailure(smoke));
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}
async function checkPackage(pkg: PluginPackage, timeoutMs: number): Promise<PackageResult> {
  const started = Date.now();
  console.log(`[e2e] ${pkg.name} (${pkg.kind}) starting`);
  try {
    if (pkg.kind === "pi") await checkPi(pkg, timeoutMs);
    else await checkDsh(pkg, timeoutMs);
    const durationMs = Date.now() - started;
    console.log(`[e2e] ${pkg.name} passed (${durationMs}ms)`);
    return { package: pkg, passed: true };
  } catch (error: unknown) {
    const durationMs = Date.now() - started;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[e2e] ${pkg.name} failed (${durationMs}ms)\n${message}`);
    return { package: pkg, passed: false };
  }
}
function options(): {
  readonly packageNames: readonly string[];
  readonly kind: PluginPackage["kind"] | undefined;
  readonly timeoutMs: number;
} {
  const parsed = parseArgs({
    options: {
      package: { type: "string", multiple: true },
      kind: { type: "string" },
      "timeout-ms": { type: "string", default: String(DEFAULT_TIMEOUT_MS) },
    },
    strict: true,
  });
  const timeoutMs = Number(parsed.values["timeout-ms"]);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1)
    throw new Error("--timeout-ms must be a positive integer");
  const kind = parsed.values.kind;
  if (kind !== undefined && kind !== "pi" && kind !== "dsh")
    throw new Error("--kind must be pi or dsh");
  return { packageNames: parsed.values.package ?? [], kind, timeoutMs };
}
async function main(): Promise<void> {
  const selected = options();
  const discovered = discoverPackages();
  const packages = discovered.filter(
    (pkg) =>
      (selected.packageNames.length === 0 || selected.packageNames.includes(pkg.name)) &&
      (selected.kind === undefined || pkg.kind === selected.kind),
  );
  if (packages.length === 0)
    throw new Error(
      selected.packageNames.length === 0
        ? `no ${selected.kind ?? "Pi or DSH"} packages discovered`
        : `package not discovered: ${selected.packageNames.join(", ")}`,
    );
  console.log(
    `[e2e] discovered ${packages.length} plugin(s): ${packages.map((pkg) => pkg.name).join(", ")}`,
  );
  const concurrency = Math.min(packages.length, Math.max(4, availableParallelism()));
  const results = await runWithConcurrency(packages, concurrency, async (pkg) => {
    const result = await checkPackage(pkg, selected.timeoutMs);
    return result;
  });
  const failed = results.filter((result) => !result.passed);
  console.log(
    `[e2e] summary: total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`,
  );
  if (failed.length > 0) {
    console.error(
      `[e2e] failed packages: ${failed.map((result) => result.package.name).join(", ")}`,
    );
    process.exitCode = 1;
  }
}
try {
  await main();
} catch (error: unknown) {
  console.error(`[e2e] fatal: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
