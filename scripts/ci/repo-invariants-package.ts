// Per-package manifest, files allowlist, host dependency, and test-plane invariants.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isRecord, isStringArray, type JsonRecord } from "../release/json.ts";

const FORBIDDEN_FILES_ENTRIES = new Set([
  "test",
  "formal",
  "openspec",
  "tsconfig.json",
  "tsconfig.build.json",
  "vitest.config.ts",
  "tsdown.config.ts",
]);
const DSH_BUILD_OUTPUTS = new Set(["lib", "client.js"]);
const JS_SOURCE_PATTERN = /\.(?:js|mjs|cjs)$/u;
const TS_SOURCE_PATTERN = /\.tsx?$/u;
const CONFIG_TS_PATTERN = /^(?:vitest|tsdown)\.config\.ts$/u;
const HOST_MOCK_PATTERN =
  /\bvi\.(?:do)?mock\s*\(\s*["'`](?<pkg>@(?:earendil-works|deepseek-ai)\/[^"'`]+)["'`]/gu;
const BROWSER_SHIM_PATTERN = /\b(?:runInNewContext|__ModuleLoader__)\b/u;
const RANGE_PREFIX_PATTERN = /^[~^*><=]/u;

export type PackageKind = "pi" | "dsh";

export interface PackageCheckResult {
  readonly problems: readonly string[];
  readonly piExtensions: readonly string[];
}

function normalizeManifestPath(entry: string): string {
  return entry.replace(/^\.\//u, "").replace(/\/+$/u, "");
}

function isHostPackage(name: string, kind: PackageKind): boolean {
  return kind === "pi" ? name.startsWith("@earendil-works/") : name.startsWith("@deepseek-ai/");
}

function isPinnedHostFamily(name: string, kind: PackageKind): boolean {
  return kind === "pi"
    ? name.startsWith("@earendil-works/")
    : name === "@deepseek-ai/dsh" || name.startsWith("@deepseek-ai/dsh-");
}

function checkManifestIdentity(
  dir: string,
  kind: PackageKind,
  manifest: JsonRecord,
): PackageCheckResult {
  const problems: string[] = [];
  const expectedName = `@indexyz/${dir}`;
  if (manifest["name"] !== expectedName) {
    problems.push(
      `${dir}/package.json: "name" must be "${expectedName}" (got "${String(manifest["name"])}")`,
    );
  }
  if (manifest["type"] !== "module") {
    problems.push(`${dir}/package.json: "type" must be "module"`);
  }
  const repository = manifest["repository"];
  if (!isRecord(repository) || repository["directory"] !== dir) {
    problems.push(`${dir}/package.json: "repository.directory" must be "${dir}"`);
  }
  const engines = manifest["engines"];
  if (!isRecord(engines) || typeof engines["node"] !== "string" || engines["node"] === "") {
    problems.push(`${dir}/package.json: "engines.node" must declare the supported Node version`);
  }
  const hostShape = checkHostManifestShape(dir, kind, manifest);
  problems.push(...hostShape.problems);
  return { problems, piExtensions: hostShape.piExtensions };
}

function checkHostManifestShape(
  dir: string,
  kind: PackageKind,
  manifest: JsonRecord,
): PackageCheckResult {
  const problems: string[] = [];
  const piExtensions: string[] = [];
  const hasPi = isRecord(manifest["pi"]);
  const hasDsh = isRecord(manifest["dsh"]);
  if (kind === "pi") {
    if (hasDsh) problems.push(`${dir}/package.json: Pi package must not declare a "dsh" manifest`);
    const pi = hasPi ? manifest["pi"] : undefined;
    const list = isRecord(pi) && isStringArray(pi["extensions"]) ? pi["extensions"] : [];
    if (list.length === 0) {
      problems.push(`${dir}/package.json: Pi package must declare non-empty "pi.extensions"`);
    }
    for (const ext of list) piExtensions.push(`./${dir}/${normalizeManifestPath(ext)}`);
    return { problems, piExtensions };
  }
  if (hasPi) problems.push(`${dir}/package.json: dsh package must not declare a "pi" manifest`);
  if (!hasDsh) problems.push(`${dir}/package.json: dsh package must declare a "dsh" manifest`);
  const release = manifest["release"];
  const smoke = isRecord(release) ? release["smoke"] : undefined;
  if (
    typeof smoke !== "string" ||
    smoke === "" ||
    smoke.startsWith("/") ||
    !smoke.endsWith(".ts")
  ) {
    problems.push(
      `${dir}/package.json: dsh package must declare a relative ".ts" path in "release.smoke"`,
    );
  }
  return { problems, piExtensions };
}

function checkMissingShippedSources(
  dir: string,
  packageFiles: readonly string[],
  normalizedEntries: readonly string[],
): string[] {
  const problems: string[] = [];
  for (const rel of packageFiles) {
    if (
      !TS_SOURCE_PATTERN.test(rel) ||
      rel.endsWith(".d.ts") ||
      rel.startsWith("test/") ||
      rel.startsWith("formal/") ||
      CONFIG_TS_PATTERN.test(rel)
    ) {
      continue;
    }
    const covered = normalizedEntries.some((entry) => rel === entry || rel.startsWith(`${entry}/`));
    if (!covered) {
      problems.push(
        `${dir}/package.json: add shipped source "${rel}" to "files" so it is included in the tarball`,
      );
    }
  }
  return problems;
}

function checkFilesAllowlist(
  root: string,
  dir: string,
  kind: PackageKind,
  manifest: JsonRecord,
  packageFiles: readonly string[],
): string[] {
  const rawFiles = manifest["files"];
  if (!isStringArray(rawFiles) || rawFiles.length === 0) {
    return [`${dir}/package.json: "files" must be a non-empty array of literal paths`];
  }
  const problems: string[] = [];
  const normalizedEntries: string[] = [];
  for (const entry of rawFiles) {
    if (entry.startsWith("!") || entry.includes("*") || entry.includes("?")) {
      problems.push(
        `${dir}/package.json: "files" entry "${entry}" uses negation or glob syntax; list shipped paths explicitly so release tarball inspection matches (scripts/release/plan-core.ts)`,
      );
      continue;
    }
    const normalized = normalizeManifestPath(entry);
    normalizedEntries.push(normalized);
    const first = normalized.split("/")[0] ?? "";
    if (FORBIDDEN_FILES_ENTRIES.has(normalized) || FORBIDDEN_FILES_ENTRIES.has(first)) {
      problems.push(`${dir}/package.json: remove development-only path "${entry}" from "files"`);
    }
    const isDshOutput = kind === "dsh" && DSH_BUILD_OUTPUTS.has(normalized);
    if (!isDshOutput && !existsSync(join(root, dir, normalized))) {
      problems.push(`${dir}/package.json: "files" entry "${entry}" does not exist on disk`);
    }
  }
  if (kind === "pi") {
    problems.push(...checkMissingShippedSources(dir, packageFiles, normalizedEntries));
  }
  return problems;
}

function checkHostDevPins(dir: string, kind: PackageKind, devs: JsonRecord): string[] {
  const problems: string[] = [];
  const familyVersions = new Set<string>();
  for (const [name, version] of Object.entries(devs)) {
    if (!isHostPackage(name, kind) || typeof version !== "string") continue;
    if (RANGE_PREFIX_PATTERN.test(version)) {
      problems.push(
        `${dir}/package.json: host devDependency "${name}" must be an exact pin without range prefix (got "${version}")`,
      );
    }
    if (isPinnedHostFamily(name, kind)) familyVersions.add(version);
  }
  if (familyVersions.size > 1) {
    problems.push(
      `${dir}/package.json: host devDependencies must share one pinned version (found ${[...familyVersions].toSorted().join(", ")})`,
    );
  }
  return problems;
}

function checkHostDependencies(dir: string, kind: PackageKind, manifest: JsonRecord): string[] {
  const problems: string[] = [];
  const deps = isRecord(manifest["dependencies"]) ? manifest["dependencies"] : {};
  const peers = isRecord(manifest["peerDependencies"]) ? manifest["peerDependencies"] : {};
  const devs = isRecord(manifest["devDependencies"]) ? manifest["devDependencies"] : {};
  for (const name of Object.keys(deps)) {
    if (isHostPackage(name, kind)) {
      problems.push(
        `${dir}/package.json: move host package "${name}" out of "dependencies" into "peerDependencies" ("*") and "devDependencies" (exact pin) (docs/conventions.md)`,
      );
    }
  }
  for (const [name, version] of Object.entries(peers)) {
    if (!isHostPackage(name, kind)) continue;
    if (version !== "*") {
      problems.push(
        `${dir}/package.json: host peerDependency "${name}" must use range "*" (got "${String(version)}")`,
      );
    }
    if (typeof devs[name] !== "string") {
      problems.push(
        `${dir}/package.json: host peerDependency "${name}" must also have an exact pin in "devDependencies"`,
      );
    }
  }
  return [...problems, ...checkHostDevPins(dir, kind, devs)];
}

function checkSourcesAndTests(
  root: string,
  dir: string,
  packageFiles: readonly string[],
): string[] {
  const problems: string[] = [];
  for (const rel of packageFiles) {
    if (JS_SOURCE_PATTERN.test(rel)) {
      problems.push(
        `${dir}/${rel}: use TypeScript (.ts) instead of hand-written JS/MJS/CJS source files (docs/conventions.md)`,
      );
    }
    if (!rel.startsWith("test/") || !TS_SOURCE_PATTERN.test(rel)) continue;
    const content = readFileSync(join(root, dir, rel), "utf8");
    for (const match of content.matchAll(HOST_MOCK_PATTERN)) {
      const mocked = match.groups?.["pkg"] ?? "host package";
      problems.push(
        `${dir}/${rel}: do not mock host package "${mocked}" with vi.mock/vi.doMock; test through the real host plane instead (docs/conventions.md, Tests)`,
      );
    }
    if (BROWSER_SHIM_PATTERN.test(content)) {
      problems.push(
        `${dir}/${rel}: do not use runInNewContext or __ModuleLoader__ shims in tests; drive the real host or web plane instead (docs/conventions.md, Tests)`,
      );
    }
  }
  return problems;
}

/** Validates one publishable workspace package directory. */
export function checkPackage(
  root: string,
  dir: string,
  kind: PackageKind,
  manifest: JsonRecord,
  packageFiles: readonly string[],
): PackageCheckResult {
  const identity = checkManifestIdentity(dir, kind, manifest);
  return {
    piExtensions: identity.piExtensions,
    problems: [
      ...identity.problems,
      ...checkFilesAllowlist(root, dir, kind, manifest, packageFiles),
      ...checkHostDependencies(dir, kind, manifest),
      ...checkSourcesAndTests(root, dir, packageFiles),
    ],
  };
}
