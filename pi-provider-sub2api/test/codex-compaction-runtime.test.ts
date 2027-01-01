// Pi 1.12.0's unbundled loader aliases pi-ai to its extension view. Native
// compaction must still register from the physical serializer modules, and it
// must stay unregistered when no candidate runtime can supply them.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const PACKAGE_DIR = dirname(fileURLToPath(new URL(".", import.meta.url)));
const PROBE = join(PACKAGE_DIR, "test", "codex-compaction-runtime-probe.ts");

interface ProbeResult {
  readonly commands: readonly string[];
  readonly handlers: readonly string[];
}

function runProbe(mode: "host" | "missing"): ProbeResult {
  const result = spawnSync(process.execPath, [PROBE, mode], {
    cwd: PACKAGE_DIR,
    encoding: "utf8",
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(
      `runtime probe ${mode} exited ${String(result.status)}\n${result.stdout}\n${result.stderr}`,
    );
  }
  const line = result.stdout
    .trim()
    .split("\n")
    .findLast((entry) => entry.startsWith("{"));
  if (!line)
    throw new Error(`runtime probe ${mode} wrote no JSON\n${result.stdout}\n${result.stderr}`);
  return JSON.parse(line) as ProbeResult;
}

describe("native compaction runtime lookup", () => {
  it("registers compaction when Pi aliases pi-ai and the CLI can still find the serializer modules", () => {
    const loaded = runProbe("host");
    expect(loaded.commands).toContain("openai-compress");
    expect(loaded.handlers).toEqual(
      expect.arrayContaining(["session_before_compact", "before_provider_request"]),
    );
  });

  it("skips registration when no candidate runtime can load the serializer modules", () => {
    const loaded = runProbe("missing");
    expect(loaded.commands).not.toContain("openai-compress");
    expect(loaded.handlers).not.toContain("session_before_compact");
    expect(loaded.handlers).not.toContain("before_provider_request");
  });
});
