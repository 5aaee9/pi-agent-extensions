# Design

## Context

See `proposal.md` for motivation. `pi-custom-provider` loads provider definitions from `~/.pi/agent/custom-provider.json`, parses them in `config.ts`, registers each provider via `pi.registerProvider()`, and currently registers `before_provider_headers` only when at least one provider configures `sessionAffinityHeader`.

`pi-custom-provider` supports four APIs (`SUPPORTED_APIS` in `types.ts`):

- `openai-completions` (Pi built-in adapter)
- `openai-responses` (Pi built-in adapter)
- `anthropic-messages` (Pi built-in adapter)
- `ollama-chat` (package-local `streamOllamaChatSimple` in `ollama.ts`, which invokes `options?.onPayload?.(payload, model)`)

In Pi (`@earendil-works/pi-coding-agent` 1.5.0+, pinned at 1.7.0 here), `onPayload` drives the `before_provider_request` extension hook for all four APIs, including custom `streamSimple` implementations. Returning `undefined` from a `before_provider_request` handler preserves the incoming payload object; returning a new object replaces it for later handlers and the outgoing HTTP request.

## Goals / Non-Goals

**Goals:**

- Opt-in, per-provider `promptReplacements` (and `prompt_replacements` alias) matching the rule shape and validation contract established in issue #29 and `pi-provider-sub2api`.
- Literal, ordered replacement of only the leading system prompt across all four APIs `pi-custom-provider` supports, without mutating incoming payloads or breaking `cache_control` metadata.
- Zero hook overhead when no provider configures replacement rules, and no impact on model discovery cache keys.

**Non-Goals:**

- Sharing runtime code across packages: each `pi-*` package publishes independently, so `pi-custom-provider` owns its own `prompt-replacements.ts`.
- Rewriting mid-conversation system/developer messages, user messages, assistant messages, or tool definitions.
- Using `before_agent_start` (which forces an opaque `forceSystemPrompt` and disables incremental section diffing) or `context_with_system` (which runs before `forceSystemPrompt` projection and would require mutating structured sections).
- Adding default replacement rules or any new dependency.

## Decisions

### 1. Hook layer: `before_provider_request`

Running replacements in `before_provider_request` guarantees:

- Every turn (including retries and tool-use continuations) goes through the same provider-scoped rewrite after all other prompt hooks (`before_agent_start`, `context`, `context_with_system`) have finished.
- Pi's structured prompt sections and mid-conversation section patching remain intact; `ctx.getSystemPrompt()` and the persisted session transcript are unaffected.
- All four APIs work through one hook, because Pi's three native adapters and `ollama.ts` all pass their serialized body through `options.onPayload`.

Alternatives considered:

- `before_agent_start`: returning `systemPrompt` flattens the prompt into `forceSystemPrompt`, breaking incremental section patches and missing later prompt edits.
- `context_with_system`: runs before `forceSystemPrompt` projection in Pi 1.7.0 and operates on structured `SystemMessage.sections`, which makes cross-section literal replacements awkward and can be overwritten by a forced prompt.

### 2. Per-API leading system prompt locators

Each API places the leading system prompt in a well-defined location in Pi 1.7.0's outgoing payload:

- **`openai-responses`**: `payload.input[0]` when `type` is `undefined` or `"message"`, `role` is `"developer"` or `"system"`, and `typeof content === "string"`. Returns `{ ...request, input: [{ ...lead, content }, ...request.input.slice(1)] }`.
- **`openai-completions`**: `payload.messages[0]` when `role` is `"system"` or `"developer"`. Handles both:
  - `typeof lead.content === "string"` (standard OpenAI chat completions)
  - `Array.isArray(lead.content)` (when `compat.cacheControlFormat === "anthropic"` wraps the system prompt into `[{ type: "text", text, cache_control }]`), rewriting `text` on each `{ type: "text", text: string }` part while preserving `cache_control` and any other part fields.
- **`anthropic-messages`**: top-level `payload.system`. Handles both:
  - `typeof request.system === "string"`
  - `Array.isArray(request.system)` (Pi's standard shape `[{ type: "text", text, cache_control? }, ...]`), rewriting `text` on each `{ type: "text", text: string }` block while preserving `cache_control` and other block fields. Mid-conversation system messages live in `payload.messages` and are never touched.
- **`ollama-chat`**: `payload.messages[0]` when `role` is `"system"` and `typeof content === "string"`. Returns `{ ...request, messages: [{ ...lead, content }, ...request.messages.slice(1)] }`.

In all cases:

- Look up rules by `model.provider`, check `request.model === model.id`, and apply matching rules in declaration order via `text.split(rule.from).join(rule.to)`.
- If no text actually changed, return `undefined` so the original payload object reference is preserved.
- Never mutate the input payload object or its nested arrays/blocks in place.

### 3. Configuration parsing and conditional registration

- Add `PromptReplacement` (`{ models: string[]; from: string; to: string }`) and `promptReplacements: PromptReplacement[]` to `ProviderDefinition` in `types.ts`.
- Parse `record.promptReplacements ?? record.prompt_replacements` in `parseProvider` (`config.ts`) via `parsePromptReplacements(name, value)` in `prompt-replacements.ts`, matching the existing camelCase/snake_case convention in `config.ts`.
- Validation uses `isSafeModelId` from `util.ts` for each pattern in `models` (1–256 chars, no surrounding whitespace, no control characters), requires `models` to be a non-empty array, `from` to be a non-empty string, and `to` to be a string, ignores unknown rule keys, and throws errors naming `provider <name>` and the field without ever echoing `apiKey`/`token`.
- Keep `cacheKey(provider)` in `cache.ts` unchanged so editing `promptReplacements` does not invalidate cached model catalogs.
- In `index.ts`, build a `Map<string, PromptReplacement[]>` of providers with non-empty rules (mirroring `affinityHeaders`) and register `pi.on("before_provider_request", ...)` only when the map is non-empty.

### 4. Testing and verification

- Unit tests in `pi-custom-provider/test/prompt-replacements.test.ts` covering config validation (omitted, `[]`, `prompt_replacements` alias, invalid shapes, secret exclusion, unknown fields), pattern matching (`*`, exact, regex metacharacters, case sensitivity), replacement ordering and edge cases (`to: ""`, missing phrase, repeated phrase, non-mutation), and all four API payload shapes (including `openai-completions` with `cache_control` blocks, `anthropic-messages` with multiple blocks and `cache_control`, and absent/unexpected shapes).
- Pi E2E scenario in `scripts/e2e/pi/pi-custom-provider-prompt-replacements.e2e.ts` exercising the installed tarball through the real `pi` bin against local protocol servers for all four APIs (`openai-completions`, `openai-responses`, `anthropic-messages`, and `ollama-chat`), verifying matching model replacement, non-matching model preservation, unconfigured provider preservation, and untouched user prompt / tools. This directly guards silent host payload-shape drift across Pi releases.

### 5. Release

New, opt-in, backwards-compatible provider feature → `minor` release intent for `@indexyz/pi-custom-provider`.

## Risks / Trade-offs

- [A future Pi release changes the serialized payload shape of one of the native adapters] → The new Pi E2E scenario drives all four APIs through the published `pi` bin (and runs in the daily `Rehearse the next Pi release` workflow), so any payload-shape drift fails loudly before users see it.
- [A short `from` string matches unintended occurrences elsewhere in the leading system prompt] → Expected behavior for literal global replacement; documented in the README so users choose specific phrases.
- [Modifying the leading system prompt causes a one-time prompt cache miss when enabled or changed] → Expected for any prompt rewrite; keeping the setting opt-in avoids any impact on providers that omit it.

## Migration Plan

Add `promptReplacements` to any provider entry in `~/.pi/agent/custom-provider.json` and run `/reload` (or restart Pi). Remove the field to restore original prompts. No cache or config file migration is required.
