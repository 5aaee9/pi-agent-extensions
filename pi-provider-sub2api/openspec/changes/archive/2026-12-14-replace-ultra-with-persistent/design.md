# Design

## Context

Pi 1.10.0 has fixed thinking levels and reserves the cycle action. Codex [8b7448bd](https://github.com/openai/codex/tree/8b7448bd1489ccff187abb4d59a35809f9fd020d/codex-rs) advertises persistent in models-manager/models.json, translates it to disabled in protocol/src/openai_models/reasoning_effort.rs and supplies developer context in core/src/context/world_state/persistent_mode.rs.

## Goals / Non-Goals

Keep ordinary max and the independent service tiers. Limit the new behavior to interactive selection and its generation requests. Leave the host, saved defaults, native compaction and other providers alone. No autonomous scheduling or new command.

## Decisions

- Cache an explicit manifest capability. Ignore obsolete ultra entries when reading older caches. A forced refresh can discover Persistent immediately.
- Use Pi's terminal input hook and the configured cycle binding to insert a temporary step after max. Keep the host level at max until exit. Guard editor focus to avoid taking keys from dialogs. A new thinking level name would be ignored by Pi.
- Match the selected provider, API and model before decorating an outgoing generation. Use local Pi-specific guidance to avoid importing privileged instructions or Codex-only tool names from the relay. Rebuild the developer context per request, so exit needs no transcript edits.
- Track the deadline over one agent run and renew on requests. Pi sends the full input so one current budget per request suffices. No background timers.

## Risks / Trade-offs

- Relay policy can cap or reject disabled. Surface the relay response and document that the manifest describes support, not account permission.
- Pi still reports max in its own level picker. Surface the actual mode in the extension footer even without quota data. Test with Pi's terminal and a local relay.
