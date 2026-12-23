# Proposal

## Why

Codex models always compact through OpenAI's native compaction, and no setting turns it off. A native checkpoint replays only while the messages Pi kept after it still match the outgoing request, so an extension that rewrites those messages, such as Penro Loop, leaves the model with the checkpoint's placeholder instead of the earlier history. Users of such extensions need Pi's text summaries without giving up the Codex chat transport ([issue #49](https://github.com/5aaee9/pi-agent-extensions/issues/49)).

## What Changes

- Add an optional `native_compaction` field to a provider entry in `sub2api.json`. `false` leaves compaction to Pi's text summaries. `true`, `null`, or an omitted field keeps today's behaviour, and any other value fails configuration loading.
- With `false`, `/compact`, threshold compaction, overflow recovery, and compactions another extension requests use Pi's own summary, including its custom instructions. Conversation requests keep the Codex transport.
- A session that already holds a native checkpoint keeps replaying it and compacting it natively, because Pi could summarize only the checkpoint's placeholder.
- `/openai-compress` still compacts natively, because it asks for native compaction by name.
- An xAI entry rejects a non-null `native_compaction`, as it does the other native compaction settings.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `native-compaction`: a provider can leave compaction to Pi, except in a session that holds a native checkpoint and for `/openai-compress`. The rule about custom instructions applies to sessions that compact natively.
- `xai-relay`: the entry accepts only an omitted or null `native_compaction`.
- `relay-stream-errors`: overflow recovery through native compaction applies to a provider that keeps it.

## Impact

The change affects configuration parsing and the compaction hook in `pi-provider-sub2api`, its README, its configuration tests, and the Pi end-to-end scenarios. It adds no dependency, and existing configurations behave as before. The published content changes, so `@indexyz/pi-provider-sub2api` needs a minor release decision.

Two existing behaviours stay as they are and need changes of their own: on a provider that keeps native compaction, a checkpoint that no longer matches is skipped without a notice, and a session with a native checkpoint that compacts on a model of another API gets a summary of the placeholder.
