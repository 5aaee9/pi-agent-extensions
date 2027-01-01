// Child-process probe: loadPrivateRuntime() runs once at module evaluation, so
// each case needs a fresh process and Pi's real extension loader.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { DefaultResourceLoader } from "@earendil-works/pi-coding-agent";

const PACKAGE_DIR = dirname(fileURLToPath(new URL(".", import.meta.url)));
const mode = process.argv[2];
if (mode !== "host" && mode !== "missing") {
  throw new Error(`expected probe mode host or missing, got ${String(mode)}`);
}

const roots: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

function copyRuntimeModules(target: string): void {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(PACKAGE_DIR)) {
    if (entry.endsWith(".ts")) cpSync(join(PACKAGE_DIR, entry), join(target, entry));
  }
}

try {
  const work = tempDir("sub2api-runtime-");
  const agentDir = join(work, "agent");
  const projectDir = join(work, "project");
  mkdirSync(agentDir);
  mkdirSync(projectDir);

  let compactionModule = join(PACKAGE_DIR, "codex-compaction.ts");
  if (mode === "missing") {
    const isolated = join(work, "pkg");
    copyRuntimeModules(isolated);
    compactionModule = join(isolated, "codex-compaction.ts");
    const argvStub = join(work, "argv-stub.js");
    writeFileSync(argvStub, "");
    process.argv[1] = argvStub;
  }

  const extensionPath = join(projectDir, "register-compaction.ts");
  writeFileSync(
    extensionPath,
    `import { registerCodexCompaction } from ${JSON.stringify(compactionModule)};
export default function (pi) {
  registerCodexCompaction(pi, () => undefined, () => undefined, true);
}
`,
  );

  const loader = new DefaultResourceLoader({
    cwd: projectDir,
    agentDir,
    additionalExtensionPaths: [extensionPath],
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
  });
  await loader.reload();
  const loaded = loader.getExtensions();
  const failure = loaded.errors[0];
  if (failure) throw new Error(`extension failed to load: ${failure.error}`);
  const extension = loaded.extensions[0];
  if (!extension) throw new Error("extension did not load");
  process.stdout.write(
    `${JSON.stringify({
      commands: [...extension.commands.keys()],
      handlers: [...extension.handlers.keys()],
    })}\n`,
  );
} finally {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
}
