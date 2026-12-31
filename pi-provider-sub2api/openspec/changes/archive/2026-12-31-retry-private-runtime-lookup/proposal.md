# Proposal

## Why

On Pi 1.12.0, native Codex compaction can disappear at startup even though the host still ships the serializer modules. Pi's unbundled extension loader aliases `@earendil-works/pi-ai` to `pi-ai-extension-view.js`, so `import.meta.resolve()` succeeds and the existing CLI fallback never runs. The next relative import then fails, registration is skipped, `/openai-compress` is missing, and a resumed native checkpoint is sent as the placeholder text ([issue #65](https://github.com/5aaee9/pi-agent-extensions/issues/65)).

## What Changes

- Load Pi's private serializer runtime from every usable candidate entry, not only from a successful `import.meta.resolve()`.
- Keep trying when a resolved entry cannot load those modules, including the existing lookup from the Pi CLI and a lookup from this package.
- Skip the same candidate twice when two lookups name the same entry.
- Register native compaction only after one candidate loads and validates; skip registration only when every candidate fails.
- Add regression tests for the Pi 1.12.0 alias path and for the all-candidates-fail path.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `native-compaction`: native compaction still registers when Pi aliases `pi-ai` to its extension view, and it stays unregistered only when no candidate runtime can supply the serializer modules.

## Impact

`pi-provider-sub2api/codex-compaction.ts` and a package test that loads the module through Pi's real extension loader. No command, setting, or checkpoint format changes. `@indexyz/pi-provider-sub2api` needs a patch release decision.
