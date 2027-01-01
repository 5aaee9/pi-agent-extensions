# Changelog

## 0.10.1

### Patch Changes

- Keep native Codex compaction registered on Pi 1.12.0 when the host aliases pi-ai, so /openai-compress stays available and saved checkpoints still replay.

## 0.10.0

### Minor Changes

- Add `native_compaction` to provider entries in `sub2api.json`. Set it to `false` to have Pi write its own text summaries for `/compact`, threshold compaction, and overflow recovery while chat requests keep the Codex transport. Sessions that already hold a native checkpoint and `/openai-compress` still compact natively.

## 0.9.1

### Patch Changes

- Dispose the temporary ModelRuntime created while loading cached built-in model metadata on Pi 1.11.0+.
- Enable Persistent on every Codex model that advertises it. Press Shift+Tab at the highest available thinking level, even on models without max.

## 0.9.0

### Minor Changes

- Use Shift+Tab after max for Persistent mode on GPT-6.3 Astra when the Codex relay advertises it. Remove /toggle-ultra and Ultra reasoning. Ultrafast service tiers remain available.

## 0.8.6

### Patch Changes

- Improve runtime performance across streaming compaction, request hooks, model caching, and footer rendering by streaming SSE compaction responses without full-body buffering, precompiling prompt-replacement patterns, eliminating redundant per-turn cloning and deep-equality work, and removing unused billing/quota parsing overhead.

## 0.8.5

### Patch Changes

- Keep thinking `off` unavailable for Codex models such as GPT-6.3 Astra that reject the `none` reasoning effort. Selecting `minimal` still sends `low`.

## 0.8.4

### Patch Changes

- Check Fast and Ultrafast against the selected Sub2API Codex model’s advertised tiers. Reject unsupported commands and flags, and keep unsupported saved tiers out of requests and the footer.

## 0.8.3

### Patch Changes

- Align Anthropic builtin `thinkingLevelMap` and `compat` metadata, update footer subscription detection and context-usage warning/error coloring to match Pi 1.9.0, and adopt `buildSessionProjection` for Codex native compaction.

## 0.8.2

### Patch Changes

- Include separately recorded model usage, such as cache warming and subagent calls, in the session footer’s token and cost totals.

## 0.8.1

### Patch Changes

- Add `--fast` and `--ultrafast` startup flags for the initial Sub2API model.

## 0.8.0

### Minor Changes

- **Breaking:** Requires Pi 1.6.1 or newer. Codex now replays saved native compaction checkpoints when the reasoning effort changes and preserves the selected effort on subsequent turns.

## 0.7.2

### Patch Changes

- Use Pi’s Anthropic model catalog for missing relay output limits so Claude models such as Fable 5.2 get their advertised output budget.

## 0.7.1

### Patch Changes

- Send Codex Responses prompts as developer messages, matching the Codex client, so a relay does not copy Pi's own prompt into top-level instructions.

## 0.7.0

### Minor Changes

- **Breaking:** Upgrade to Pi 1.6.0 or newer. Prompt replacements now edit the leading Codex system prompt and no longer apply on older hosts.
- Native compaction sends the current system prompt once and keeps it out of new checkpoints. Later turns can replay history with a different system prompt. A checkpoint written by 0.6.0 on Pi 1.6.0 may still contain a stale prompt until it falls outside the retention budget or you start a new session.
- Native compaction ignores custom guidance passed to `/compact <text>` and displays a notice.

## 0.6.0

### Minor Changes

- Add optional promptReplacements so a relay can replace literal text in a matching model's instructions. Other models, other providers, and the rest of the request stay unchanged.

## 0.5.3

### Patch Changes

- Relay requests add `type: "string"` to tool parameters whose `enum` holds only strings and has no type, so Kimi no longer rejects the whole request over them. Other enums and other providers' requests are unchanged. Affected tool definitions change once, which can cost one prompt cache miss after upgrading.

## 0.5.2

### Patch Changes

- Keep a Sub2API relay usable in the parent session after a child session that shares its models shuts down.

## 0.5.1

### Patch Changes

- Under `--offline` or `PI_OFFLINE=1` the extension no longer sends discovery, billing, or usage requests by itself. Cached models stay available, and model requests and `/sub2api-refresh` still reach the relay.
- `/reload` no longer keeps a previous registration: after an API switch only the current token is sent through the right handler, and a relay removed from `sub2api.json` is unlisted and receives nothing. `/sub2api-refresh` also drops the Codex handler when a relay's last Codex model disappears.
- A relayed `stream_read_error` is now retried by Pi instead of ending the turn after one attempt. The README's retry and compaction timeout statements are corrected.

## 0.5.0

### Minor Changes

- Cache the billing price multiplier with discovered models so a fresh cache can register prices without waiting on billing.

## 0.4.0

### Minor Changes

- Cache discovered relay models in `sub2api-models.json` for 12 hours, including Codex reasoning levels, so startup can register them without waiting on discovery. An expired cache is registered immediately and refreshed in the background; a failed refresh keeps the previous models. `/sub2api-refresh` fetches immediately even when the cache is still fresh.

## 0.3.1

### Patch Changes

- Raise the native Codex compaction timeout from three to five minutes. Sessions holding more than roughly 200k tokens regularly need longer than the old limit for a remote compaction round trip, and the abort threw away the native checkpoint and forced the textual fallback.

## 0.3.0

### Minor Changes

- Add Sub2API Grok entries with `api: "xai"`: Grok chat discovery with media filtering, xAI catalog metadata and reasoning-effort bounds, encrypted reasoning replay, local function tools kept local by opting out of the Free-account mixed-tool cache route, and Pi textual compaction. Configuration errors for invalid base URLs and failing `!command` tokens now name the provider and field and no longer echo the configured URL. Breaking: the extension now requires Pi 1.4.0 or newer.

## 0.2.0

### Minor Changes

- Fast, Ultrafast, and Daybreak are now per provider and model: `requestModes` and `modelRequestModes` in `sub2api.json` set saved defaults, toggles change only the selected model in memory, and the new `/sub2api-save` (or `/sub2api-save provider`) writes the current modes to the configuration. Breaking: toggles no longer apply to every provider and model, and turning a tier off now sends `service_tier: "default"` instead of leaving the request tier untouched. Native compaction without a configured tier follows the conversation model's resolved tier.

### Patch Changes

- Fix native Codex compaction loading in bundled Pi installs.

## 0.1.44

### Patch Changes

- Show the cache hit rate (CH<percent>%) of the latest response in the custom footer again, next to the cache read and write totals.

## 0.1.43 - 2026-10-11

- Support `!command` tokens at configuration load, reusing trimmed stdout for discovery, billing/quota, and model requests. Use `$!` for a literal leading bang.
- Bound credential commands with a timeout and output limit; reject failed or invalid output without logging secrets.

## 0.1.42 - 2026-10-08

- Restore Anthropic catalog context windows without adopting catalog output caps; retain relay-safe output defaults and unknown-model context fallbacks.
- Parse Anthropic `max_input_tokens` during model discovery, with remote context limits taking precedence over catalog values.

## 0.1.41 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-autocompact` for coordinated workspace releases.

## 0.1.40 - 2026-10-04

- Register `/openai-compress [model] [default|fast|ultrafast]` when native Codex models are available. Optional command arguments override configuration for one compaction only, with tier-only shorthand and explicit default-tier support.
- Add per-provider `compress_model` for native Codex compaction; omitted or `null` uses the current conversation model. Overrides preserve conversation checkpoint replay and use the selected model's registered pricing when available.

## 0.1.39 - 2026-10-04

- Add per-provider `compress_service_tier` (`fast`, `ultrafast`, or `null`) for native Codex compaction. Explicit values override the session tier; `null` or omission inherits the current `/toggle-fast` or `/toggle-ultrafast` setting.

## 0.1.38 - 2026-10-04

- Add `/toggle-daybreak` for explicit Daybreak Blue / standard selection and a `[DAYBREAK]` footer badge.
- Add `/toggle-ultrafast` for the Responses ultrafast service tier and a `[ULTRAFAST]` footer badge; Fast and Ultrafast disable each other.

## 0.1.37 - 2026-10-03

- Synchronize the package version for coordinated workspace releases.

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

- Synchronize the package version with `@indexyz/pi-custom-provider` for coordinated workspace releases.

## 0.1.29 - 2026-09-11

- Remove all extension-level retries so failed requests surface to Pi's own turn retry handling. The indefinite Codex stream retry loop (exponential backoff, stall heartbeats, buffered output) is gone; upstream errors, aborts, and thrown adapter failures now reach Pi unchanged. Model discovery, billing, and quota fetches run a single request each, and Codex native compaction attempts once before falling back to Pi's textual compaction or cancelling when a native checkpoint is active.

## 0.1.28 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-custom-provider` for coordinated workspace releases.

## 0.1.27 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-custom-provider` for coordinated workspace releases.

## 0.1.26 - 2026-09-06

- Support `${ENV_VAR_NAME}` token references in `sub2api.json`, including validation for missing, empty, whitespace-only, and control-character values.

## 0.1.25 - 2026-09-05

- Fill missing model limits and prices from Pi's locally cached runtime catalog before the bundled static catalog, fixing newly discovered models such as `gpt-6-astra` incorrectly falling back to a 16,384-token output limit. Keep cache reads offline and preserve remote limits and static fallbacks for unavailable caches or older hosts.

## 0.1.24 - 2026-09-05

- Discover explicitly configured `openai-codex-responses` providers directly from the Codex model manifest, without requesting or falling back to `/v1/models`.
- Map manifest model IDs, display names, reasoning levels, input modalities, and token limits into Pi; derive reasoning support from declared capabilities instead of model-name patterns. Preserve standard inventory discovery for automatically routed and other API providers.

## 0.1.23 - 2026-09-05

- Recognize GPT-6 models such as `gpt-6-astra` as reasoning-capable, discover their upstream reasoning levels even when token limits are already known, and retain fallback thinking levels when the Codex manifest is unavailable.

## 0.1.22 - 2026-08-30

- Retry transient Codex native compaction failures five times with one- through sixteen-second exponential backoff before falling back to Pi compaction.

## 0.1.21 - 2026-08-30

- Migrate Codex native compaction from the retired unary `POST /v1/responses/compact` endpoint to Remote Compaction V2 over streamed `POST /v1/responses`, validate the compaction-item/completion event sequence, reconstruct a bounded replay window around the returned opaque item, and keep existing version-1 checkpoints replayable.

## 0.1.20 - 2026-08-27

- Synchronize the package version with `@indexyz/pi-continue` for coordinated workspace releases.

## 0.1.19 - 2026-08-26

- Synchronize the package version with `@indexyz/pi-continue` for coordinated workspace releases.

## 0.1.18 - 2026-08-24

- Add `/toggle-fast` to send OpenAI requests with `service_tier: "priority"` and show `[FAST]` in the usage footer while enabled.
- Add protocol-specific `serverTools.responses` and `serverTools.anthropic` configuration for provider-hosted tools, with request merging, compatibility checks, and explicit rejection of tools that require Pi-side execution or unsupported output handling.

## 0.1.17 - 2026-08-21

- Add `/toggle-ultra` to switch max-thinking requests between the upstream `max` and `ultra` efforts, and mark the enabled state in the usage footer.
- Merge reasoning capabilities from the relay inventory and Codex manifest so a manifest-only `ultra` effort is not hidden by a lower `max` inventory entry.

## 0.1.16 - 2026-08-20

- Map Pi's `max` thinking level to the upstream `ultra` reasoning effort when advertised, while preserving `max` for models that use that wire value.

## 0.1.15 - 2026-08-20

- Discover per-model reasoning efforts from upstream `supported_reasoning_levels`, including `max` for the `gpt-5.6`/`gpt-5.6-sol` alias when advertised.

## 0.1.14 - 2026-08-16

- Load under OMP (oh-my-pi): probe pi's Codex adapter, `buildContextEntries`, and the private serializer runtime optionally instead of importing them statically, degrade Codex-shaped models to plain `openai-responses` and skip native compaction when the host cannot provide them, and guard the footer API. Pi behavior is unchanged.

## 0.1.13 - 2026-08-16

- Return Codex context-window overflow errors to Pi immediately instead of retrying them indefinitely, allowing Pi's compaction recovery to run.

## 0.1.12 - 2026-08-14

- Keep relayed Codex streams active with no-op progress events during buffered attempts and long retry backoffs so Pi's provider-stall watchdog does not abort an active retry.

## 0.1.11 - 2026-08-14

- Retry all relayed Codex upstream errors indefinitely, including `Upstream request failed`, while preserving active-turn cancellation.

## 0.1.10 - 2026-08-10

- Emit the relayed Codex stream lifecycle start when generation actually begins, so timing extensions measure real elapsed time instead of seeing synthetic start and terminal events in the same tick.

## 0.1.9 - 2026-08-07

- Retry relayed Codex `stream_read_error` failures indefinitely with exponential backoff from one second up to a 30-minute maximum interval, while preserving cancellation and leaving other errors terminal.

## 0.1.8 - 2026-08-06

- Restore Pi 0.84 startup compatibility by loading the pinned private Codex serializer runtime through absolute module URLs, avoiding Pi/Jiti's public `pi-ai` root alias rewriting private `api/*` imports under `compat.js`.
- Validate the published extension with Pi's real extension loader, update its pinned serializer runtime and development packages to 0.84.0, and retain host loading compatibility with Pi 0.83.

## 0.1.7 - 2026-08-06

- Fix npm-installed extension startup by installing the `pi-ai` runtime needed by the native Codex compaction serializers, while keeping Pi-provided public core packages as wildcard peers.

## 0.1.6 - 2026-08-06

- Add OpenAI Codex standalone server-side compaction for relay models using `openai-codex-responses`: serialize the active pi session to `POST /v1/responses/compact`, persist the returned native window in compaction details, and replace pi's textual summary replay with the opaque window plus the live tail on subsequent requests.
- Preserve repeated native checkpoints safely, account for compact-endpoint token usage, and fall back to pi compaction only before an opaque checkpoint becomes authoritative.
- Accept the `compaction_summary` output item emitted by Codex relays in addition to OpenAI's documented `compaction` item.
- Render a custom footer that preserves the project, token/model, and extension-status rows while placing relay usage on a dedicated final row below them.

## 0.1.5 - 2026-08-06

- Report relay usage on the final footer line, with automatic refreshes on session start, model selection, and turn end; remove the `/quota` command.
- Show loading and unavailable states so the usage line no longer disappears while the endpoint is pending or unsupported.
- Keep the usage footer line compact and flush-left by omitting leading padding, status icons, the `usage` label, and billing multipliers.
- Allow usage requests 30 seconds per attempt so relays with slow aggregate usage queries do not fail the previous 5-second timeout.

## 0.1.4 - 2026-08-06

- Read Sub2API's `GET /v1/sub2api/billing` multiplier and apply it to pi's built-in model prices, including long-context tiers.
- Parse official subscription, key-quota, aggregate-usage, and daily-usage fields from `GET /v1/usage`.
- Show the effective price multiplier plus subscription usage in the footer, and include plan, subscription-window, and key-quota details in `/quota`.

## 0.1.3 - 2026-08-06

- Enrich OpenAI model token limits from Sub2API's Codex manifest while keeping `/v1/models` authoritative for model availability, and resolve remaining limits from pi's API-specific built-in catalog.
- Map the `gpt-5.6` inventory alias to `gpt-5.6-sol` metadata and let later valid metadata aliases recover from invalid earlier values.

## 0.1.2 - 2026-08-06

- Rewrite Codex adapter requests from `/v1/codex/responses` to the relay's standard `/v1/responses` endpoint at the request boundary, and drop the fake `chatgpt-account-id` header. Sub2API relays do not expose ChatGPT's Codex passthrough route, so Codex models previously failed with `404 page not found`.
- Clamp the `minimal` thinking level to `low`; relayed Codex backends reject the `minimal` and `none` efforts with upstream 5xx errors. For plain OpenAI Responses models, `off` is no longer a selectable thinking level so the adapter omits the `reasoning` field instead of sending the unsupported `none` effort.

## 0.1.1 - 2026-08-05

- Add optional per-provider `api` selection for Anthropic Messages, Codex Responses, OpenAI Responses, and OpenAI Chat Completions.
- Route Claude models through pi's built-in Anthropic implementation without custom stream forwarding.
- Add OpenAI Responses fallback routing for non-Anthropic and non-OpenAI model IDs such as Grok.
- Preserve Codex request URLs and `chatgpt-account-id` headers while replacing only the fake JWT bearer credential at the request boundary.
- Migrate tests to Vitest and add repository-wide Oxlint and Oxfmt checks.
- Auto-detect `/usage` and `/v1/usage`, parse rate limits and daily usage, refresh quota on session/model/turn lifecycle events, show compact footer status, and add `/quota` details.
- Add a 5-second per-attempt timeout with two exponential-backoff retries for model and quota requests.
- Parse remote context/output limits from snake_case, camelCase, nested `limit`/`limits`, and numeric-string aliases.
- Abort quota work on session shutdown, reject authenticated redirects and URL credentials, bound JSON response sizes, and prevent stale lifecycle results from updating the footer.

## 0.1.0 - 2026-08-05

- Initial release.
- Discover relay models from the OpenAI-compatible `/v1/models` endpoint.
- Route Claude models through Anthropic Messages and other supported models through request-scoped Codex Responses SSE forwarding.
- Preserve literal relay tokens that contain pi config-expression characters such as `$` or a leading `!`.
- Bound model discovery with a per-relay startup timeout.
- Support multiple named relay providers from one configuration file.
