# Proposal

## Why

Some custom gateways and upstream services reject or degrade requests when Pi's default identity sentence (or another fixed phrase) appears in the leading system prompt (issue #29), and users also need lightweight model-scoped prompt tweaks without maintaining a separate extension or replacing Pi's dynamic prompt assembly. `pi-provider-sub2api` already supports opt-in `promptReplacements` for its Codex Responses adapter; bringing the same capability to `pi-custom-provider` across all four APIs it serves lets custom gateway users solve the same compatibility issue declaratively.

## What Changes

- Each provider entry in `custom-provider.json` may declare optional `promptReplacements` (or `prompt_replacements`): an ordered array of `{ models, from, to }` rules matching exact model IDs or `*` wildcards.
- On `before_provider_request`, matching rules apply literal string replacement in declaration order to the request's leading system prompt across all four supported APIs (`openai-completions`, `openai-responses`, `anthropic-messages`, and `ollama-chat`).
- A rule whose provider or model does not match, or whose `from` text is absent, leaves the request unchanged without raising.
- Omitting `promptReplacements` (or passing `[]`) keeps existing requests unchanged and avoids registering the request hook when no provider uses it. No other field of the payload changes, and model discovery caching is unaffected.

## Capabilities

### New Capabilities

- `prompt-replacements`: model-scoped literal replacements applied to a custom provider request's leading system prompt across `openai-completions`, `openai-responses`, `anthropic-messages`, and `ollama-chat`.

### Modified Capabilities

None.

## Impact

`pi-custom-provider` configuration parsing (`config.ts`), `ProviderDefinition` (`types.ts`), a new `prompt-replacements.ts` module listed in `package.json` `files`, conditional `before_provider_request` registration in `index.ts`, the package README (and root README if its summary mentions the feature), package unit tests, and a Pi E2E scenario verifying real requests across all four supported APIs. `@indexyz/pi-custom-provider` receives a `minor` release intent because this adds backwards-compatible functionality.
