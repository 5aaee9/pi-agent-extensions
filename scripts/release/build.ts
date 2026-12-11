// Builds, inspects, and smoke-loads uploads at their version commits.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { errorMessage, run, runChecked } from "./exec.ts";
import { type Manifest, parseManifest } from "./json.ts";
import {
  inspectTarball,
  packedFilename,
  rpcAnswered,
  smokeCheck,
  type Upload,
} from "./plan-core.ts";
import type { BuiltUpload } from "./release-plan.ts";

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function manifestAt(worktree: string, upload: Upload): Manifest {
  const path = join(worktree, upload.dir, "package.json");
  return parseManifest(readFileSync(path, "utf8"), path);
}

function pack(worktree: string, upload: Upload, out: string): string {
  const stdout = runChecked(
    "npm",
    ["pack", "--workspace", upload.name, "--pack-destination", out, "--json"],
    { cwd: worktree },
  );
  return join(out, packedFilename(stdout));
}

function inspect(upload: Upload, manifest: Manifest, tarball: string): void {
  const packed = parseManifest(
    runChecked("tar", ["-xzOf", tarball, "package/package.json"]),
    `${tarball}:package/package.json`,
  );
  const problems = inspectTarball({
    name: upload.name,
    version: upload.version,
    files: manifest.files,
    piResources: manifest.piResources,
    entries: runChecked("tar", ["-tzf", tarball])
      .split("\n")
      .filter((entry) => entry !== "")
      .map((entry) => entry.replace(/^package\//u, "")),
    packed: { name: packed.name, version: packed.version },
  });
  if (problems.length > 0) {
    throw new Error(`tarball inspection failed:\n  ${problems.join("\n  ")}`);
  }
}

function installTarball(
  work: string,
  upload: Upload,
  tarball: string,
  peers: "omit" | "skip",
): { readonly installDir: string; readonly installed: string } {
  const installDir = join(work, "install");
  mkdirSync(installDir);
  writeFileSync(join(installDir, "package.json"), '{ "name": "release-smoke", "private": true }\n');
  const args = ["install", "--omit=peer", "--no-package-lock", "--no-audit", "--no-fund"];
  if (peers === "skip") args.push("--legacy-peer-deps");
  args.push(tarball);
  runChecked("npm", args, { cwd: installDir });
  return { installDir, installed: join(installDir, "node_modules", upload.name) };
}

function smokeLoadPi(
  worktree: string,
  work: string,
  upload: Upload,
  installDir: string,
  installed: string,
): void {
  const ownPi = join(worktree, upload.dir, "node_modules", ".bin", "pi");
  const pi = existsSync(ownPi) ? ownPi : join(worktree, "node_modules", ".bin", "pi");
  const agentDir = join(work, "agent");
  mkdirSync(agentDir);
  const smoke = run(pi, ["-ne", "-e", installed, "--mode", "rpc"], {
    cwd: installDir,
    input: '{"id":"1","type":"get_commands"}\n',
    env: { ...process.env, PI_OFFLINE: "1", PI_CODING_AGENT_DIR: agentDir },
    timeout: 120_000,
  });
  if (smoke.code !== 0 || !rpcAnswered(smoke.stdout)) {
    const detail = (smoke.stderr || smoke.stdout).trim();
    throw new Error(`the installed tarball does not load in Pi\n${detail}`);
  }
}

function smokeLoadDeclared(
  worktree: string,
  upload: Upload,
  script: string,
  installed: string,
): void {
  const path = join(worktree, upload.dir, script);
  if (!existsSync(path)) {
    throw new Error(
      `the declared release smoke script ${script} is missing from the version commit`,
    );
  }
  const smoke = run(process.execPath, [path, installed], { cwd: worktree, timeout: 120_000 });
  if (smoke.code !== 0) {
    const detail = (smoke.stderr || smoke.stdout).trim();
    throw new Error(`the installed tarball failed its declared release smoke check\n${detail}`);
  }
}

function verifyUploadInWorktree(
  worktree: string,
  verifyDir: string,
  upload: Upload,
  out: string,
): BuiltUpload {
  const label = `${upload.name}@${upload.version}`;
  try {
    const manifest = manifestAt(worktree, upload);
    const smoke = smokeCheck(manifest);
    const tarball = pack(worktree, upload, out);
    inspect(upload, manifest, tarball);
    const { installDir, installed } = installTarball(
      verifyDir,
      upload,
      tarball,
      manifest.dsh ? "skip" : "omit",
    );
    if (smoke.kind === "declared") smokeLoadDeclared(worktree, upload, smoke.script, installed);
    else smokeLoadPi(worktree, verifyDir, upload, installDir, installed);
    const sha256 = sha256File(tarball);
    const name = basename(tarball);
    console.log(`verified ${label}: ${name} sha256 ${sha256}`);
    return { ...upload, tarball: name, sha256 };
  } catch (error) {
    throw new Error(`${label}: ${errorMessage(error)}`, { cause: error });
  }
}

function groupByCommit(uploads: readonly Upload[]): Map<string, Upload[]> {
  const grouped = new Map<string, Upload[]>();
  for (const upload of uploads) {
    const list = grouped.get(upload.versionCommit);
    if (list === undefined) grouped.set(upload.versionCommit, [upload]);
    else list.push(upload);
  }
  return grouped;
}

/** Builds uploads grouped by unique version commit so each commit checks out and installs once. */
export function buildUploads(uploads: readonly Upload[], cwd: string, out: string): BuiltUpload[] {
  if (uploads.length === 0) return [];
  const built = new Map<string, BuiltUpload>();
  for (const [commit, group] of groupByCommit(uploads)) {
    const labels = group.map((item) => `${item.name}@${item.version}`).join(", ");
    console.log(`building ${labels} at ${commit.slice(0, 7)}`);
    const work = mkdtempSync(join(tmpdir(), "release-build-"));
    const worktree = join(work, "worktree");
    runChecked("git", ["worktree", "add", "--quiet", "--detach", worktree, commit], { cwd });
    try {
      runChecked("npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund"], { cwd: worktree });
      for (const [index, upload] of group.entries()) {
        const verifyDir = join(work, `verify-${String(index)}`);
        mkdirSync(verifyDir);
        built.set(upload.name, verifyUploadInWorktree(worktree, verifyDir, upload, out));
      }
    } finally {
      run("git", ["worktree", "remove", "--force", worktree], { cwd });
      rmSync(work, { recursive: true, force: true });
    }
  }
  return uploads.map((upload) => {
    const item = built.get(upload.name);
    if (item === undefined) throw new Error(`missing built upload for ${upload.name}`);
    return item;
  });
}
