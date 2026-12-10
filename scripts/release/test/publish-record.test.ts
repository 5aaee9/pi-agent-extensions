import assert from "node:assert/strict";
import { test } from "node:test";

import { runPublish } from "../publish-core.ts";
import { V0, V1, V2, outcomeOf, record, world } from "./publish-world.ts";

void test("missing tag: tags the version commit and pushes exactly that ref", () => {
  const { ops, actions } = world({
    commits: { [V1]: { version: "0.1.44" } },
    registry: ["@indexyz/pi-skill@0.1.44"],
  });
  const result = runPublish({ uploads: [], records: [record("@indexyz/pi-skill", "0.1.44")] }, ops);
  assert.equal(result.ok, true);
  assert.equal(outcomeOf(result, "@indexyz/pi-skill").tag, "created");
  assert.deepEqual(actions, [
    "git tag @indexyz/pi-skill@0.1.44 1",
    "git push @indexyz/pi-skill@0.1.44",
  ]);
});

void test("tag at an older commit carrying the version: accepted and nothing pushed", () => {
  const { ops, actions } = world({
    commits: {
      [V1]: { version: "0.1.44" },
      [V2]: { version: "0.1.44" },
    },
    tags: { "@indexyz/pi-skill@0.1.44": V1 },
    registry: ["@indexyz/pi-skill@0.1.44"],
  });
  const result = runPublish(
    { uploads: [], records: [record("@indexyz/pi-skill", "0.1.44", V2)] },
    ops,
  );
  assert.equal(result.ok, true);
  assert.equal(outcomeOf(result, "@indexyz/pi-skill").tag, "existing");
  assert.deepEqual(actions, []);
});

void test("tag at a commit without the version fails and is never moved", () => {
  const { ops, actions } = world({
    commits: {
      [V0]: { version: "0.1.40" },
      [V1]: { version: "0.1.44" },
    },
    tags: { "@indexyz/pi-skill@0.1.44": V0 },
    registry: ["@indexyz/pi-skill@0.1.44"],
  });
  const result = runPublish({ uploads: [], records: [record("@indexyz/pi-skill", "0.1.44")] }, ops);
  assert.equal(result.ok, false);
  assert.match(result.errors[0] ?? "", /carries 0.1.40; the tag is never moved/u);
  assert.deepEqual(actions, []);
});

void test("already complete: nothing to do", () => {
  const { ops, actions, waits } = world({
    commits: { [V1]: { version: "0.1.44" } },
    tags: { "@indexyz/pi-skill@0.1.44": V1 },
    registry: ["@indexyz/pi-skill@0.1.44"],
  });
  const result = runPublish({ uploads: [], records: [record("@indexyz/pi-skill", "0.1.44")] }, ops);
  assert.equal(result.ok, true);
  assert.equal(outcomeOf(result, "@indexyz/pi-skill").tag, "existing");
  assert.deepEqual(actions, []);
  assert.deepEqual(waits, []);
});

void test("a registry lookup failure in the record step is an error, not absence", () => {
  const { ops, actions, waits } = world({ registry: "error" });
  const result = runPublish({ uploads: [], records: [record("@indexyz/pi-skill", "0.1.44")] }, ops);
  assert.equal(result.ok, false);
  assert.match(result.errors[0] ?? "", /E500/u);
  assert.deepEqual(actions, []);
  assert.deepEqual(waits, [], "a failing lookup is not waited on");
});

void test("a version the plan confirmed but the registry no longer shows is waited for and then fails", () => {
  const { ops, actions, waits } = world({ registry: [] });
  const result = runPublish({ uploads: [], records: [record("@indexyz/pi-skill", "0.1.44")] }, ops);
  assert.equal(result.ok, false);
  assert.equal(outcomeOf(result, "@indexyz/pi-skill").tag, "unchanged");
  assert.match(
    result.errors[0] ?? "",
    /pi-skill@0\.1\.44: not visible on the registry after 30 minutes of waiting; rerun the workflow to record it/u,
  );
  assert.equal(
    waits.reduce((sum, value) => sum + value, 0),
    1_800_000,
  );
  assert.deepEqual(actions, []);
});

void test("a failed tag push is reported as a tag failure", () => {
  const { ops } = world({
    commits: { [V1]: { version: "0.1.44" } },
    registry: ["@indexyz/pi-skill@0.1.44"],
    failingPush: true,
  });
  const result = runPublish({ uploads: [], records: [record("@indexyz/pi-skill", "0.1.44")] }, ops);
  assert.equal(result.ok, false);
  const outcome = outcomeOf(result, "@indexyz/pi-skill");
  assert.equal(outcome.tag, "failed");
  assert.match(result.errors[0] ?? "", /git push failed/u);
});
