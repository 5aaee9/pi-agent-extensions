# Proposal

## Why

A fixed idle time does not match providers whose prompt cache lasts five minutes or an hour, and compacting a short conversation loses detail without saving anything.

## What Changes

- Accept `idleMinutes: "cache"`, which waits as long as the model's prompt cache lives.
- Add `minContextTokens`, default 20000. This is a new default: smaller contexts are no longer compacted when idle.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `idle-compression`: Accept `idleMinutes: "cache"`, which waits as long as the model's prompt cache lives.

## Impact

- Affected package: `pi-idle-compression/`, with a release intent for `@indexyz/pi-idle-compression`.
