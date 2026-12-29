import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

import { checkRepoInvariants } from "../repo-invariants.ts";

const ROOT = resolve(import.meta.dirname, "../../..");

function writeFile(root: string, rel: string, content: string): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function writeJson(root: string, rel: string, value: unknown): void {
  writeFile(root, rel, `${JSON.stringify(value, null, 2)}\n`);
}

function seedPiPackage(root: string): void {
  writeJson(root, "pi-sample/package.json", {
    name: "@indexyz/pi-sample",
    version: "0.1.0",
    type: "module",
    repository: {
      type: "git",
      url: "git+https://example.invalid/repo.git",
      directory: "pi-sample",
    },
    engines: { node: ">=22.19.0" },
    files: ["index.ts", "README.md", "CHANGELOG.md", "LICENSE"],
    pi: { extensions: ["./index.ts"] },
    peerDependencies: { "@earendil-works/pi-coding-agent": "*" },
    devDependencies: { "@earendil-works/pi-coding-agent": "1.12.0" },
  });
  writeFile(root, "pi-sample/index.ts", "export default function () {}\n");
  writeFile(root, "pi-sample/README.md", "# pi-sample\n");
  writeFile(root, "pi-sample/CHANGELOG.md", "# Changelog\n");
  writeFile(root, "pi-sample/LICENSE", "MIT\n");
}

function seedDshPackage(root: string): void {
  writeJson(root, "dsh-sample/package.json", {
    name: "@indexyz/dsh-sample",
    version: "0.1.0",
    type: "module",
    repository: {
      type: "git",
      url: "git+https://example.invalid/repo.git",
      directory: "dsh-sample",
    },
    engines: { node: ">=22.19.0" },
    files: ["lib", "client.js", "cordis.patch.yml", "README.md", "CHANGELOG.md", "LICENSE"],
    dsh: { bundle: { patch: "./cordis.patch.yml" } },
    release: { smoke: "test/smoke-release.ts" },
    peerDependencies: { "@deepseek-ai/dsh-session": "*" },
    devDependencies: { "@deepseek-ai/dsh-session": "0.4.0-rc.1" },
  });
  writeFile(root, "dsh-sample/index.ts", "export const ok = true;\n");
  writeFile(root, "dsh-sample/cordis.patch.yml", "[]\n");
  writeFile(root, "dsh-sample/README.md", "# dsh-sample\n");
  writeFile(root, "dsh-sample/CHANGELOG.md", "# Changelog\n");
  writeFile(root, "dsh-sample/LICENSE", "MIT\n");
}

function withFixture(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "repo-invariants-"));
  try {
    mkdirSync(join(root, ".agents"), { recursive: true });
    symlinkSync(".agents", join(root, ".claude"));
    writeFile(root, "AGENTS.md", "# AGENTS\n");
    writeFile(root, "CLAUDE.md", "@AGENTS.md\n");
    writeJson(root, "package.json", {
      name: "fixture-root",
      private: true,
      workspaces: ["pi-sample", "dsh-sample"],
      pi: { extensions: ["./pi-sample/index.ts"] },
    });
    seedPiPackage(root);
    seedDshPackage(root);
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

void test("the real repository satisfies every invariant", () => {
  assert.deepEqual(checkRepoInvariants(ROOT), []);
});

void test("minimal fixture passes cleanly", () => {
  withFixture((root) => {
    assert.deepEqual(checkRepoInvariants(root), []);
  });
});

void test("rejects negation globs in package files (historical pi-todo 38fa46d / d9dfa33)", () => {
  withFixture((root) => {
    writeJson(root, "pi-sample/package.json", {
      name: "@indexyz/pi-sample",
      version: "0.1.0",
      type: "module",
      repository: {
        type: "git",
        url: "git+https://example.invalid/repo.git",
        directory: "pi-sample",
      },
      engines: { node: ">=22.19.0" },
      files: ["index.ts", "README.md", "CHANGELOG.md", "LICENSE", "!docs/*.png"],
      pi: { extensions: ["./index.ts"] },
      peerDependencies: { "@earendil-works/pi-coding-agent": "*" },
      devDependencies: { "@earendil-works/pi-coding-agent": "1.12.0" },
    });
    const problems = checkRepoInvariants(root);
    assert.ok(
      problems.some((problem) => problem.includes("!docs/*.png") && problem.includes("negation")),
      `expected negation error, got: ${problems.join("\n")}`,
    );
  });
});

void test("rejects shipped Pi .ts source omitted from files allowlist while allowing unpublished formal/", () => {
  withFixture((root) => {
    writeFile(root, "pi-sample/helper.ts", "export const helper = 1;\n");
    writeFile(root, "pi-sample/formal/verify.ts", "export const verify = 1;\n");
    const problems = checkRepoInvariants(root);
    assert.ok(
      problems.some((problem) => problem.includes('add shipped source "helper.ts"')),
      `expected missing source error, got: ${problems.join("\n")}`,
    );
    assert.ok(
      !problems.some((problem) => problem.includes("formal/verify.ts")),
      `expected formal/verify.ts to be treated as unpublished, got: ${problems.join("\n")}`,
    );
  });
});

void test("rejects vi.mock of host packages in tests (historical 2f08391 / 0da5e74 / 3e3ba03 / b863bd1)", () => {
  withFixture((root) => {
    writeFile(
      root,
      "pi-sample/test/index.test.ts",
      'vi.mock("@earendil-works/pi-coding-agent", () => ({}));\n',
    );
    writeFile(
      root,
      "dsh-sample/test/index.test.ts",
      'vi.mock("@deepseek-ai/dsh-compaction", () => ({}));\n',
    );
    const problems = checkRepoInvariants(root);
    assert.ok(
      problems.some((problem) => problem.includes("@earendil-works/pi-coding-agent")),
      `expected Pi host mock error, got: ${problems.join("\n")}`,
    );
    assert.ok(
      problems.some((problem) => problem.includes("@deepseek-ai/dsh-compaction")),
      `expected dsh host mock error, got: ${problems.join("\n")}`,
    );
  });
});

void test("rejects runInNewContext and __ModuleLoader__ browser shims in tests (historical 4c8e8ac / 70053d1)", () => {
  withFixture((root) => {
    writeFile(root, "dsh-sample/test/client.test.ts", "runInNewContext('1', {});\n");
    const problems = checkRepoInvariants(root);
    assert.ok(
      problems.some((problem) => problem.includes("runInNewContext")),
      `expected browser shim error, got: ${problems.join("\n")}`,
    );
  });
});

void test("rejects non-scoped package name (historical 60e3296) and mismatched host pins", () => {
  withFixture((root) => {
    writeJson(root, "pi-sample/package.json", {
      name: "pi-sample",
      version: "0.1.0",
      type: "module",
      repository: {
        type: "git",
        url: "git+https://example.invalid/repo.git",
        directory: "pi-sample",
      },
      engines: { node: ">=22.19.0" },
      files: ["index.ts", "README.md", "CHANGELOG.md", "LICENSE"],
      pi: { extensions: ["./index.ts"] },
      peerDependencies: {
        "@earendil-works/pi-coding-agent": "*",
        "@earendil-works/pi-ai": "*",
      },
      devDependencies: {
        "@earendil-works/pi-coding-agent": "1.12.0",
        "@earendil-works/pi-ai": "1.11.0",
      },
    });
    const problems = checkRepoInvariants(root);
    assert.ok(
      problems.some((problem) => problem.includes('"@indexyz/pi-sample"')),
      `expected scoped name error, got: ${problems.join("\n")}`,
    );
    assert.ok(
      problems.some((problem) => problem.includes("share one pinned version")),
      `expected pinned version mismatch error, got: ${problems.join("\n")}`,
    );
  });
});

void test("rejects hand-written JS source files and dsh entries in root pi.extensions", () => {
  withFixture((root) => {
    writeFile(root, "scripts/helper.mjs", "export const x = 1;\n");
    writeJson(root, "package.json", {
      name: "fixture-root",
      private: true,
      workspaces: ["pi-sample", "dsh-sample"],
      pi: { extensions: ["./pi-sample/index.ts", "./dsh-sample/index.ts"] },
    });
    const problems = checkRepoInvariants(root);
    assert.ok(
      problems.some((problem) => problem.includes("scripts/helper.mjs")),
      `expected JS source error, got: ${problems.join("\n")}`,
    );
    assert.ok(
      problems.some((problem) => problem.includes("./dsh-sample/index.ts")),
      `expected dsh in pi.extensions error, got: ${problems.join("\n")}`,
    );
  });
});
