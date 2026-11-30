# Proposal

## Why

Pi 1.6.1 changed how Codex encodes reasoning effort. On Pi 1.7.0 the repository's real-host rehearsal reproduced a lost native checkpoint after a change from low to high effort. The next turn sent Pi's textual compaction marker and omitted the relay's encrypted history. [Rehearsal run](https://github.com/5aaee9/pi-agent-extensions/actions/runs/46260875344)

## What Changes

- Restore native checkpoint replay under the Codex request format used since Pi 1.6.1. Honor the initial request-level effort, the effective effort at the end of the checkpoint and subsequent changes during the live turn.
- **BREAKING** Require Pi 1.6.1 or newer for this release of `pi-provider-sub2api`. Pi 1.6.1 introduces the typed Codex request serializer used for replay. Develop and verify the package against Pi 1.7.0.

## Capabilities

### New Capabilities

### Modified Capabilities

- `native-compaction` defines how a replayed turn preserves the relay's opaque history and the effective reasoning effort when Pi moves the initial value to the request body and coalesces repeated values.
- `xai-relay` records the package-wide minimum Pi version and the version used for release verification.

## Impact

The implementation affects the history prefix reconstructed in `codex-compaction.ts`, the package's documented minimum Pi version and the Codex compaction host scenarios. Version 1 and version 2 checkpoints already hold the opaque response data needed for replay. Record a minor release intent for the minimum-host change.
