// Deterministic repository, workspace, manifest, and real-plane test invariant checks.
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { isRecord, isStringArray, type JsonRecord } from "../release/json.ts";
import { checkPackage, type PackageKind } from "./repo-invariants-package.ts";

const PACKAGE_PREFIXES = ["pi-", "dsh-"] as const;
const DSH_BUILD_OUTPUTS = new Set(["lib", "client.js"]);
const SKIP_DIRS = new Set(["node_modules", ".git", "openspec", "vendor"]);
const JS_SOURCE_PATTERN = /\.(?:js|mjs|cjs)$/u;

function listRelativeFiles(
  baseDir: string,
  skipBuildOutputs: boolean,
  currentDir: string = baseDir,
): string[] {
  if (!existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const fullPath = join(currentDir, entry.name);
    const rel = posix.normalize(fullPath.slice(baseDir.length + 1).replaceAll("\\", "/"));
    if (skipBuildOutputs && DSH_BUILD_OUTPUTS.has(rel)) continue;
    if (entry.isDirectory()) {
      results.push(...listRelativeFiles(baseDir, skipBuildOutputs, fullPath));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results;
}

function readJsonRecord(
  path: string,
):
  | { readonly ok: true; readonly value: JsonRecord }
  | { readonly ok: false; readonly error: string } {
  if (!existsSync(path)) return { ok: false, error: `${path}: file is missing` };
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isRecord(parsed)) return { ok: false, error: `${path}: must contain a JSON object` };
    return { ok: true, value: parsed };
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `${path}: invalid JSON (${detail})` };
  }
}

function checkAgentConfig(root: string): string[] {
  const problems: string[] = [];
  const claudeMdPath = join(root, "CLAUDE.md");
  if (!existsSync(claudeMdPath)) {
    problems.push('CLAUDE.md: missing; create it containing exactly "@AGENTS.md"');
  } else if (readFileSync(claudeMdPath, "utf8").trim() !== "@AGENTS.md") {
    problems.push('CLAUDE.md: must contain exactly "@AGENTS.md" (AGENTS.md)');
  }
  const claudeDirPath = join(root, ".claude");
  try {
    const stat = lstatSync(claudeDirPath);
    if (!stat.isSymbolicLink() || readlinkSync(claudeDirPath) !== ".agents") {
      problems.push('.claude: must be a symlink pointing to ".agents" (AGENTS.md)');
    }
  } catch {
    problems.push('.claude: missing; create a symlink pointing to ".agents" (AGENTS.md)');
  }
  return problems;
}

function checkRootToolingJsFiles(root: string): string[] {
  const problems: string[] = [];
  for (const dir of ["scripts", ".changeset"]) {
    for (const rel of listRelativeFiles(join(root, dir), false)) {
      if (JS_SOURCE_PATTERN.test(rel)) {
        problems.push(
          `${dir}/${rel}: use TypeScript (.ts) instead of JS/MJS/CJS tooling files (docs/conventions.md)`,
        );
      }
    }
  }
  return problems;
}

function checkRootWorkspaces(
  root: string,
  rootManifest: JsonRecord,
): { readonly workspaces: readonly string[]; readonly problems: readonly string[] } {
  const rawWorkspaces = rootManifest["workspaces"];
  if (!isStringArray(rawWorkspaces)) {
    return {
      workspaces: [],
      problems: ['package.json: "workspaces" must be an array of strings'],
    };
  }
  const problems: string[] = [];
  const onDisk = readdirSync(root)
    .filter(
      (entry) =>
        PACKAGE_PREFIXES.some((prefix) => entry.startsWith(prefix)) &&
        statSync(join(root, entry)).isDirectory(),
    )
    .toSorted();
  const workspaceSet = new Set(rawWorkspaces);
  for (const dir of onDisk) {
    if (!workspaceSet.has(dir)) problems.push(`package.json: add "${dir}" to "workspaces"`);
  }
  for (const dir of rawWorkspaces) {
    if (!existsSync(join(root, dir, "package.json"))) {
      problems.push(`package.json: workspace "${dir}" is missing ${dir}/package.json`);
    }
  }
  return { workspaces: rawWorkspaces, problems };
}

function checkRootPiExtensions(
  rootManifest: JsonRecord,
  expectedPiExtensions: readonly string[],
): string[] {
  const problems: string[] = [];
  const piBlock = rootManifest["pi"];
  const actual =
    isRecord(piBlock) && isStringArray(piBlock["extensions"]) ? piBlock["extensions"] : [];
  for (const entry of actual) {
    if (entry.startsWith("./dsh-")) {
      problems.push(
        `package.json: remove dsh package "${entry}" from root "pi.extensions" (docs/architecture.md)`,
      );
    }
  }
  const actualSet = new Set(actual);
  const expectedSet = new Set(expectedPiExtensions);
  for (const entry of expectedPiExtensions) {
    if (!actualSet.has(entry))
      problems.push(`package.json: add "${entry}" to root "pi.extensions"`);
  }
  for (const entry of actual) {
    if (!expectedSet.has(entry) && !entry.startsWith("./dsh-")) {
      problems.push(`package.json: remove stale "${entry}" from root "pi.extensions"`);
    }
  }
  return problems;
}

/** Validates workspace, manifest, and real-plane test invariants for `root`. */
export function checkRepoInvariants(root: string): string[] {
  const problems = [...checkAgentConfig(root), ...checkRootToolingJsFiles(root)];
  const loaded = readJsonRecord(join(root, "package.json"));
  if (!loaded.ok) return [...problems, loaded.error];

  const { workspaces, problems: workspaceProblems } = checkRootWorkspaces(root, loaded.value);
  problems.push(...workspaceProblems);

  const expectedPiExtensions: string[] = [];
  for (const dir of workspaces) {
    const kind: PackageKind | null = dir.startsWith("pi-")
      ? "pi"
      : dir.startsWith("dsh-")
        ? "dsh"
        : null;
    if (kind === null) {
      problems.push(`package.json: workspace "${dir}" must start with "pi-" or "dsh-"`);
      continue;
    }
    const pkgLoaded = readJsonRecord(join(root, dir, "package.json"));
    if (!pkgLoaded.ok) {
      problems.push(pkgLoaded.error);
      continue;
    }
    if (pkgLoaded.value["private"] === true) continue;
    const packageFiles = listRelativeFiles(join(root, dir), kind === "dsh");
    const result = checkPackage(root, dir, kind, pkgLoaded.value, packageFiles);
    problems.push(...result.problems);
    expectedPiExtensions.push(...result.piExtensions);
  }
  problems.push(...checkRootPiExtensions(loaded.value, expectedPiExtensions));
  return problems;
}

function main(): void {
  const problems = checkRepoInvariants(process.cwd());
  if (problems.length > 0) {
    for (const problem of problems) console.error(`error: ${problem}`);
    process.exitCode = 1;
    return;
  }
  console.log("repo invariants: ok");
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main();
}
