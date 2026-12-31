# Spec Delta

## ADDED Requirements

### Requirement: Native compaction registers when the host supplies its serializer modules

When the host can supply Pi's private Codex serializer modules, the extension SHALL register native compaction: `/openai-compress` when command registration is enabled, the compaction hook, and the request rewrite that replays a saved native checkpoint. A host alias that makes the public `pi-ai` entry resolve without those modules SHALL NOT by itself disable registration. The extension SHALL skip that registration only when no available host runtime can supply the modules.

#### Scenario: Pi aliases the public pi-ai entry

- **WHEN** Pi's extension loader resolves `@earendil-works/pi-ai` to its extension view, and the serializer modules are still present beside the installed Pi CLI
- **THEN** `/openai-compress` is registered, the native compaction and replay hooks are installed, and a later request that resumes a native checkpoint sends the saved compacted window instead of `[OpenAI native compaction checkpoint]`

#### Scenario: No candidate runtime can load the serializer modules

- **WHEN** every available lookup fails to load and validate those serializer modules
- **THEN** the extension registers neither `/openai-compress` nor the native compaction hooks, and Pi keeps its own compaction
