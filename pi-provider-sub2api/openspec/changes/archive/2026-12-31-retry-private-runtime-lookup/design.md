# Design

## Context

See proposal.md for the failure. `loadPrivateRuntime()` currently treats a successful `import.meta.resolve("@earendil-works/pi-ai")` as proof that the private serializer files sit beside that entry. Pi 1.12.0's unbundled loader aliases that specifier to `dist/core/extensions/pi-ai-extension-view.js`. Resolve succeeds, the relative imports of `api/constrained-sampling.js` and the other serializer modules fail inside `pi-coding-agent`, and the outer `catch` skips registration. The CLI `findPackageJSON` fallback from #5 runs only when resolve throws, which is the bundled CLI path and is why the published `pi` bin still works.

The private runtime is loaded once at module evaluation. Tests therefore have to observe registration through Pi's loader in a fresh process, not by importing the module natively first.

## Goals / Non-Goals

**Goals:**

- Keep native compaction registered on every Pi 1.12.0 load path that still has the physical serializer files.
- Preserve the existing skip when a host such as OMP has no such modules.
- Avoid loading the same entry twice.

**Non-Goals:**

- Changing compaction, replay, or checkpoint formats.
- Depending on Pi internals beyond the existing private-module load.
- Making the bundled CLI path, which already works, the only tested path.

## Decisions

### Try each candidate entry until one validates

Collect candidate `pi-ai` entries in order: the `import.meta.resolve()` result when it succeeds, the existing `findPackageJSON` lookup from the Pi CLI (`process.argv[1]`), and the same lookup from this module. Load and validate the serializer modules from a candidate before accepting it. A failed load continues to the next candidate. Registration is skipped only after every candidate fails.

Stopping at the first successful resolve was the bug. Using only the CLI lookup would break hosts where resolve already points at the real package and `argv[1]` is not the Pi CLI.

### Deduplicate by resolved entry URL

Normalize each candidate to a file URL and skip a later candidate that names the same entry. Native resolve and the CLI lookup often agree; retrying the same missing files would only repeat the failure.

### Keep the skip silent

Hosts without the private modules already skip registration with no notice. This change keeps that contract. A notice would fire on every OMP start.

### Test through Pi's real loader in a child process

A package test writes a tiny extension that calls `registerCodexCompaction` and loads it with `DefaultResourceLoader`. That is the unbundled Pi 1.12.0 path: resolve returns the extension view. The same probe, with `process.argv[1]` pointed at a file that cannot see `pi-ai` and with the other lookups unable to supply the modules, covers the skip. Child processes keep the module-level runtime load from leaking between cases.

Mocking `import.meta.resolve` is rejected: the conventions require the real host plane, and the bug is the host alias itself.

## Risks / Trade-offs

- [A later Pi layout moves `dist/index.js`] → The same layout is already required by the #5 fallback; a move still skips registration rather than loading the wrong files.
- [A candidate loads unrelated modules that happen to export the same names] → Validation still requires every serializer function the compaction path calls.
- [Child-process tests are slower] → Two short loader probes are enough; the existing e2e suite still covers the bundled CLI.

## Migration Plan

No session or configuration migration. Users on a broken 0.10.0 install regain `/openai-compress` and checkpoint replay after the patch.
