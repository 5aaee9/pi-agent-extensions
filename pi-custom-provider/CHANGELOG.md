# Changelog

## 0.4.2

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.4.1

### Patch Changes

- Speed up model discovery, models.dev enrichment, prompt replacement matching, and Ollama NDJSON streaming with single-pass transcript transforms, O(1) catalog fallback indexing, and fewer per-request allocations.

## 0.4.0

### Minor Changes

- Add `rank` and `label` support in `modelOverrides` and `modelDefaults` (effective on Pi 1.9.0+), and align vendored `buildBaseOptions` with Pi 1.9.0.
- Add optional model-scoped promptReplacements to replace literal text in the leading system prompt across openai-completions, openai-responses, anthropic-messages, and ollama-chat.

## 0.3.3

### Patch Changes

- Report each Ollama HTTP response through Pi's `after_provider_response` hook. Extensions now receive the rate-limit status and `Retry-After` header before Ollama retries the request.

## 0.3.2

### Patch Changes

- Ollama output-token limits now respect Pi 1.6.0’s input safety margin. Its base stream options also forward `disableContinuation`.

## 0.3.1

### Patch Changes

- A `!command` key with `authHeader: "authorization"` now goes through Pi's own authorization handling, so the command no longer runs a second time for each request.
- Ollama requests no longer send another model's thinking as visible assistant text after a model switch, and token limits now use the same estimate as Pi.
- `--offline` and `PI_OFFLINE=1` now stop the extension's automatic model discovery, models.dev fetches, and background refreshes: it registers cached models or `fallbackModels` instead. `/refresh-custom-provider-models` still works.

## 0.3.0

### Minor Changes

- Require Pi 1.5.0 and restore Ollama tool declarations and current system prompt updates. Forward raw Ollama stream events to request observers and align provider types with the host.

## 0.2.0

### Minor Changes

- Startup no longer waits for the network when model caches exist: expired provider caches and models.dev metadata are registered immediately and refreshed in the background after the session starts, providers without a cache are fetched concurrently, models.dev lookups are indexed, and the cache file keeps only the models.dev fields enrichment needs.

## 0.1.43 - 2026-10-11

- Resolve `!command` API keys and headers during model discovery, including Ollama metadata requests, while retaining Pi's runtime credential expressions.
- Add asynchronous, cancellable command execution with a timeout, output limit, and secret-safe failures; discovery retains its cache/fallback behavior.

## 0.1.42 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.41 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-autocompact` for coordinated workspace releases.

## 0.1.40 - 2026-10-04

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.39 - 2026-10-04

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.38 - 2026-10-04

- Synchronize the package version for coordinated workspace releases.

## 0.1.37 - 2026-10-03

- Fix the extension failing to load under pi hosts that only map the public `@earendil-works/pi-ai` entrypoints: `api/simple-options`, `api/transform-messages`, and the token estimator are now vendored into `pi-ai-internal.ts` (ported from pi-ai 0.99.1) instead of imported from unmapped `api/*` submodules. Mid-conversation system messages from newer hosts are also mapped onto Ollama's `system` role instead of falling through to tool results.

## 0.1.36 - 2026-10-02

- Declare host-provided pi packages as wildcard `peerDependencies` instead of `dependencies`.

## 0.1.35 - 2026-09-15

- Synchronize the package version with `@indexyz/pi-model-trace` for coordinated workspace releases.

## 0.1.34 - 2026-09-15

- Synchronize the package version with `@indexyz/pi-model-trace` for coordinated workspace releases.

## 0.1.33 - 2026-09-12

- Synchronize the package version with `@indexyz/pi-skill` for coordinated workspace releases.

## 0.1.32 - 2026-09-12

- Synchronize the package version with `@indexyz/pi-skill` for coordinated workspace releases.

## 0.1.31 - 2026-09-12

- Synchronize the package version with `@indexyz/pi-skill` for coordinated workspace releases.

## 0.1.30 - 2026-09-11

- Add Ollama native chat API support (`api: "ollama-chat"`, aliases `ollama`, `ollama-chat-api`). Discovery uses `GET /api/tags` plus per-model `POST /api/show` to read capabilities (`thinking` → reasoning, `vision` → image input) and `model_info.*.context_length`; chat requests stream `POST /api/chat` NDJSON with thinking blocks, tool calls, usage (`prompt_eval_count`/`eval_count`/`prompt_eval_cached_count`), and `think` effort strings mapped through `thinkingLevelMap` (`low`/`medium`/`high`/`max`). A trailing `/v1` on `baseURL` is stripped for Ollama endpoints.

## 0.1.29 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.28 - 2026-09-11

- Fix `authHeader: "authorization"` hiding all provider models: the API key was moved into an `Authorization` header and the registered `apiKey` cleared, but pi's availability check only counts `apiKey`/OAuth, so the provider was treated as unconfigured and its models were filtered out of `/model` and `--list-models`. The key now stays registered and pi's native `authHeader: true` flag emits `Authorization: Bearer <apiKey>` at request time. `!command` keys still use the generated header so the command output is wrapped in `Bearer`.

## 0.1.27 - 2026-09-11

- Parse `max_input_tokens`/`maxInputTokens` (and `limit.input`) as context window sources, matching Anthropic-style catalogs.
- Add `reasoningPattern`, `modelDefaults`, and `fallbackModels` provider options for upstreams that do not publish capability metadata.
- Add `sessionAffinityHeader` to inject the pi session UUID (e.g. `x-session-id`) on every provider request, including retries.
- Register `refreshModels` on every provider so pi's native model refresh re-discovers catalogs; stored `auth.json` credentials take precedence over the configured `apiKey`.
- Fix `authHeader: "authorization"` with a `!command` apiKey: the command is now executed inside the generated `Bearer` header instead of being sent literally.

## 0.1.26

- Add generic OpenAI Chat Compatible, Anthropic Messages, and OpenAI Responses provider support.
- Add upstream model discovery with persistent, stale-safe caching.
- Map upstream reasoning capabilities and thinking levels into pi model metadata.
- Cache models.dev metadata and merge prices, limits, modalities, names, and reasoning fields without overriding upstream values.
