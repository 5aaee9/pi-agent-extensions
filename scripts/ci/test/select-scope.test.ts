import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";

import { selectScope } from "../select-scope.ts";

const ROOT = resolve(import.meta.dirname, "../../..");

void test("docs, openspec, and changeset-only changes skip both Pi and DSH jobs", () => {
  const scope = selectScope(ROOT, [
    "README.md",
    "docs/workflow.md",
    "openspec/specs/package-releases/spec.md",
    ".changeset/some-intent.md",
    "pi-skill/openspec/specs/skill/spec.md",
    "dsh-autocompact/openspec/changes/archive/test/proposal.md",
  ]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: false,
    run_dsh: false,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: false,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "",
  });
});

void test("single Pi package selects its tests, load check, and matching E2E suites", () => {
  const scope = selectScope(ROOT, ["pi-skill/index.ts"]);
  assert.equal(scope.full, false);
  assert.equal(scope.run_pi, true);
  assert.equal(scope.run_dsh, false);
  assert.equal(scope.run_pi_unit, true);
  assert.equal(scope.run_pi_load, true);
  assert.equal(scope.run_pi_e2e, true);
  assert.equal(scope.pi_packages, "pi-skill");
  assert.equal(scope.dsh_packages, "");
  assert.deepEqual(scope.pi_e2e_files.split(" "), [
    "scripts/e2e/pi/cross-package.e2e.ts",
    "scripts/e2e/pi/harness.e2e.ts",
    "scripts/e2e/pi/pi-skill.e2e.ts",
  ]);
});

void test("cross-package Pi dependency also selects dependent E2E files", () => {
  const scope = selectScope(ROOT, ["pi-autocompact/index.ts"]);
  assert.equal(scope.full, false);
  assert.equal(scope.run_pi, true);
  assert.equal(scope.run_dsh, false);
  assert.equal(scope.pi_packages, "pi-autocompact");
  assert.deepEqual(scope.pi_e2e_files.split(" "), [
    "scripts/e2e/pi/cross-package.e2e.ts",
    "scripts/e2e/pi/pi-autocompact.e2e.ts",
    "scripts/e2e/pi/pi-idle-compression.e2e.ts",
  ]);
});

void test("single DSH package runs only DSH checks", () => {
  const scope = selectScope(ROOT, ["dsh-thread-summary/index.ts"]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: false,
    run_dsh: true,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: false,
    pi_packages: "",
    dsh_packages: "dsh-thread-summary",
    pi_e2e_files: "",
  });
});

void test("release tooling changes skip both Pi and DSH jobs", () => {
  const scope = selectScope(ROOT, [
    "scripts/release/plan.ts",
    ".changeset/config.json",
    ".github/workflows/publish.yml",
  ]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: false,
    run_dsh: false,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: false,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "",
  });
});

void test("shared Pi E2E harness change runs all Pi E2E tests without Pi unit/load or DSH", () => {
  const scope = selectScope(ROOT, ["scripts/e2e/pi/world.ts"]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: true,
    run_dsh: false,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: true,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "",
  });
});

void test("single Pi E2E scenario change runs only that E2E file", () => {
  const scope = selectScope(ROOT, ["scripts/e2e/pi/pi-skill.e2e.ts"]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: true,
    run_dsh: false,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: true,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "scripts/e2e/pi/pi-skill.e2e.ts",
  });
});

void test("root config and workflow changes trigger full run", () => {
  for (const file of ["package-lock.json", "tsconfig.json", ".github/workflows/lint.yml"]) {
    const scope = selectScope(ROOT, [file]);
    assert.deepEqual(scope, {
      full: true,
      run_pi: true,
      run_dsh: true,
      run_pi_unit: true,
      run_pi_load: true,
      run_pi_e2e: true,
      pi_packages: "",
      dsh_packages: "",
      pi_e2e_files: "",
    });
  }
});

void test("deleted Pi E2E scenario file is excluded from explicit E2E targets", () => {
  const scope = selectScope(ROOT, ["scripts/e2e/pi/pi-skill-deleted.e2e.ts"]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: false,
    run_dsh: false,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: false,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "",
  });
});

void test("reorganized Pi E2E scenario keeps only existing explicit targets", () => {
  const scope = selectScope(ROOT, [
    "scripts/e2e/pi/pi-skill-deleted.e2e.ts",
    "scripts/e2e/pi/pi-skill.e2e.ts",
  ]);
  assert.deepEqual(scope, {
    full: false,
    run_pi: true,
    run_dsh: false,
    run_pi_unit: false,
    run_pi_load: false,
    run_pi_e2e: true,
    pi_packages: "",
    dsh_packages: "",
    pi_e2e_files: "scripts/e2e/pi/pi-skill.e2e.ts",
  });
});
