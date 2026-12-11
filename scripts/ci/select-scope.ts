import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { isRecord, isStringArray } from "../release/json.ts";

const NON_RUNTIME_ROOT = new Set(["README.md", "AGENTS.md", "CLAUDE.md", "LICENSE", ".gitignore"]);
const NON_RUNTIME_PREFIXES = ["docs/", "openspec/", ".agents/", ".claude/"];
const NON_RUNTIME_WORKFLOWS = new Set([
  ".github/workflows/publish.yml",
  ".github/workflows/pi-host-rehearsal.yml",
]);
const RELEASE_TOOLING_FILES = new Set([".changeset/config.json", ".changeset/changelog.ts"]);

interface ScopeSelection {
  readonly full: boolean;
  readonly run_pi: boolean;
  readonly run_dsh: boolean;
  readonly run_pi_unit: boolean;
  readonly run_pi_load: boolean;
  readonly run_pi_e2e: boolean;
  readonly pi_packages: string;
  readonly dsh_packages: string;
  readonly pi_e2e_files: string;
}

interface WorkspaceLists {
  readonly pi: readonly string[];
  readonly dsh: readonly string[];
}

type FileClassification =
  | { readonly kind: "ignore" }
  | { readonly kind: "full" }
  | { readonly kind: "pi-pkg"; readonly pkg: string }
  | { readonly kind: "dsh-pkg"; readonly pkg: string }
  | { readonly kind: "pi-e2e-file"; readonly file: string }
  | { readonly kind: "pi-e2e-all" };

function discoverWorkspaces(root: string): WorkspaceLists {
  const manifestPath = join(root, "package.json");
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  if (!isRecord(parsed) || !isStringArray(parsed["workspaces"])) {
    throw new Error(`${manifestPath} must declare workspaces as an array of strings`);
  }
  const workspaces = parsed["workspaces"];
  return {
    pi: workspaces.filter((name) => name.startsWith("pi-")),
    dsh: workspaces.filter((name) => name.startsWith("dsh-")),
  };
}

function isNonRuntimeFile(file: string): boolean {
  return (
    NON_RUNTIME_ROOT.has(file) ||
    NON_RUNTIME_WORKFLOWS.has(file) ||
    NON_RUNTIME_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
    (file.startsWith(".changeset/") && file.endsWith(".md"))
  );
}

function matchesPackagePrefix(baseName: string, piPackages: readonly string[]): boolean {
  return piPackages.some((pkg) => baseName === pkg || baseName.startsWith(`${pkg}-`));
}

function findPiE2eFiles(root: string, piPackages: readonly string[]): string[] {
  const dir = join(root, "scripts", "e2e", "pi");
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((entry) => entry.endsWith(".e2e.ts"))
    .toSorted();
  const matched: string[] = [];
  for (const file of files) {
    const rel = `scripts/e2e/pi/${file}`;
    const base = file.slice(0, -".e2e.ts".length);
    if (file === "cross-package.e2e.ts" || matchesPackagePrefix(base, piPackages)) {
      matched.push(rel);
      continue;
    }
    const content = readFileSync(join(dir, file), "utf8");
    if (piPackages.some((pkg) => content.includes(`"${pkg}"`))) matched.push(rel);
  }
  return matched;
}

function fullScope(): ScopeSelection {
  return {
    full: true,
    run_pi: true,
    run_dsh: true,
    run_pi_unit: true,
    run_pi_load: true,
    run_pi_e2e: true,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "",
  };
}

function classifyWorkspaceFile(
  top: string,
  rest: string,
  workspaces: WorkspaceLists,
): FileClassification {
  const isOpenspec = rest === "openspec" || rest.startsWith("openspec/");
  if (top.startsWith("pi-")) {
    if (!workspaces.pi.includes(top)) return { kind: "full" };
    return isOpenspec ? { kind: "ignore" } : { kind: "pi-pkg", pkg: top };
  }
  if (!workspaces.dsh.includes(top)) return { kind: "full" };
  return isOpenspec ? { kind: "ignore" } : { kind: "dsh-pkg", pkg: top };
}

function classifyPiE2eFile(file: string, piWorkspaces: readonly string[]): FileClassification {
  const sub = file.slice("scripts/e2e/pi/".length);
  if (
    !sub.includes("/") &&
    sub.endsWith(".e2e.ts") &&
    sub !== "cross-package.e2e.ts" &&
    sub !== "harness.e2e.ts" &&
    matchesPackagePrefix(sub.slice(0, -".e2e.ts".length), piWorkspaces)
  ) {
    return { kind: "pi-e2e-file", file };
  }
  return { kind: "pi-e2e-all" };
}

function classifyFile(file: string, workspaces: WorkspaceLists): FileClassification {
  if (
    isNonRuntimeFile(file) ||
    file.startsWith("scripts/release/") ||
    RELEASE_TOOLING_FILES.has(file)
  ) {
    return { kind: "ignore" };
  }
  const slashIndex = file.indexOf("/");
  if (slashIndex > 0) {
    const top = file.slice(0, slashIndex);
    if (top.startsWith("pi-") || top.startsWith("dsh-")) {
      return classifyWorkspaceFile(top, file.slice(slashIndex + 1), workspaces);
    }
  }
  return file.startsWith("scripts/e2e/pi/")
    ? classifyPiE2eFile(file, workspaces.pi)
    : { kind: "full" };
}

function buildSelection(
  root: string,
  piPackages: readonly string[],
  dshPackages: readonly string[],
  explicitPiE2eFiles: readonly string[],
  allPiE2e: boolean,
): ScopeSelection {
  const piE2eSet = new Set<string>(
    explicitPiE2eFiles.filter((file) => existsSync(join(root, file))),
  );
  if (!allPiE2e && piPackages.length > 0) {
    for (const file of findPiE2eFiles(root, piPackages)) piE2eSet.add(file);
  }
  const piE2eList = allPiE2e ? [] : [...piE2eSet].toSorted();
  const runPiUnit = piPackages.length > 0;
  const runPiLoad = piPackages.length > 0;
  const runPiE2e = allPiE2e || piE2eList.length > 0;
  return {
    full: false,
    run_pi: runPiUnit || runPiLoad || runPiE2e,
    run_dsh: dshPackages.length > 0,
    run_pi_unit: runPiUnit,
    run_pi_load: runPiLoad,
    run_pi_e2e: runPiE2e,
    pi_packages: piPackages.join(" "),
    dsh_packages: dshPackages.join(" "),
    pi_e2e_files: piE2eList.join(" "),
  };
}

/** Classifies changed repository-relative paths into CI job targets. */
export function selectScope(root: string, changedFiles: readonly string[]): ScopeSelection {
  if (changedFiles.length === 0) return fullScope();
  const workspaces = discoverWorkspaces(root);
  const piPackages = new Set<string>();
  const dshPackages = new Set<string>();
  const explicitPiE2eFiles = new Set<string>();
  let allPiE2e = false;
  for (const rawFile of changedFiles) {
    const file = rawFile.trim();
    if (file === "") continue;
    const result = classifyFile(file, workspaces);
    if (result.kind === "full") return fullScope();
    if (result.kind === "pi-pkg") piPackages.add(result.pkg);
    else if (result.kind === "dsh-pkg") dshPackages.add(result.pkg);
    else if (result.kind === "pi-e2e-file") explicitPiE2eFiles.add(result.file);
    else if (result.kind === "pi-e2e-all") allPiE2e = true;
  }
  return buildSelection(
    root,
    [...piPackages].toSorted(),
    [...dshPackages].toSorted(),
    [...explicitPiE2eFiles],
    allPiE2e,
  );
}

function git(root: string, args: readonly string[]): string | undefined {
  try {
    return execFileSync("git", [...args], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

/** Lists repository-relative paths changed between `merge-base(base, head)` and `head`. */
function gitChangedFiles(root: string, base: string, head: string): string[] | undefined {
  const mergeBase = git(root, ["merge-base", base, head]);
  if (mergeBase === undefined || mergeBase === "") return undefined;
  const diff = git(root, ["diff", "--name-only", mergeBase, head]);
  if (diff === undefined || diff === "") return undefined;
  return diff
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function main(): void {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      base: { type: "string" },
      head: { type: "string" },
      "github-output": { type: "boolean", default: false },
    },
    strict: true,
  });
  const changed =
    values.base !== undefined &&
    values.base !== "" &&
    values.head !== undefined &&
    values.head !== ""
      ? gitChangedFiles(process.cwd(), values.base, values.head)
      : undefined;
  const scope = changed === undefined ? fullScope() : selectScope(process.cwd(), changed);
  process.stdout.write(`${JSON.stringify(scope, null, 2)}\n`);
  const outputPath = process.env["GITHUB_OUTPUT"];
  if (values["github-output"] && outputPath !== undefined && outputPath !== "") {
    const lines = [
      `full=${String(scope.full)}`,
      `run_pi=${String(scope.run_pi)}`,
      `run_dsh=${String(scope.run_dsh)}`,
      `run_pi_unit=${String(scope.run_pi_unit)}`,
      `run_pi_load=${String(scope.run_pi_load)}`,
      `run_pi_e2e=${String(scope.run_pi_e2e)}`,
      `pi_packages=${scope.pi_packages}`,
      `dsh_packages=${scope.dsh_packages}`,
      `pi_e2e_files=${scope.pi_e2e_files}`,
    ];
    appendFileSync(outputPath, `${lines.join("\n")}\n`);
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  main();
}
