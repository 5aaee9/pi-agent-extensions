# Design

## Context

Pi asks extensions about every compaction through one hook, `session_before_compact`, whether it comes from `/compact`, the threshold, overflow recovery, or another extension. The hook can supply a compaction, cancel it, or return nothing, in which case Pi writes its own summary. This package supplies a native one for every model on the `openai-codex-responses` API and lets Pi's summary run only when a session's first native request fails.

A native checkpoint is opaque. Its session entry holds the encrypted window in `details` and a fixed marker as its `summary`. Pi knows only the marker: its next summary would take the marker as the previous summary and see no message from before the checkpoint. See proposal.md for the motivation.

## Goals / Non-Goals

**Goals:**

- Give Pi's textual compaction every trigger on an opted-out provider, with one condition in the existing hook.
- Never let the setting destroy history a native checkpoint already holds.

**Non-Goals:**

- Convert an existing native checkpoint to text.
- Relax or report the exact match that replay needs.
- Special-case Penro Loop or any other extension.

## Decisions

### One boolean per provider, on by default

`native_compaction` sits beside `compress_model` and `compress_service_tier`, the settings that already tune native compaction for a provider, and follows their spelling and their `null` rule. A non-boolean fails loading, because a string such as `"false"` would otherwise leave native compaction on without a word.

Choosing by model family was rejected: a relay can serve any model ID over the Codex API, and only its user knows which behaviour they want. A per-model setting was rejected because nothing asks for it yet, and it can be added later without changing this field.

### Decide inside the hook, after resolving the checkpoint

The hook returns nothing when the provider opted out, the command did not ask, and the session holds no native checkpoint. Pi then runs its own compaction with its custom instructions, retries, and usage accounting. The replay handler does not look at the setting, so an existing checkpoint keeps replaying.

Leaving the handlers unregistered was rejected: they serve every provider in the file, and replay of existing checkpoints would stop.

### A session with a native checkpoint stays native

Deferring to Pi there would replace the only copy the model can read with a summary of the marker. Two ways to convert the checkpoint were considered and left out. Summarizing the raw session entries again means sending the history that no longer fit the context window. Asking the model to write out the checkpoint is a new kind of request with its own failures. The issue accepts a setting limited to sessions without a checkpoint.

A checkpoint that belongs to another model or relay still cancels the compaction, as it does today, for the same reason.

### `/openai-compress` ignores the setting

The command names native compaction, so it is a request for exactly that. Deferring would also pass the command's internal marker to Pi's summary as custom instructions.

### xAI entries reject the field

xAI entries never compact natively and already reject the other native compaction settings. Accepting this one would suggest it does something there.

## Risks / Trade-offs

- [After `/openai-compress`, an opted-out session compacts natively from then on] → The README says so and points to a new session for text summaries.
- [A user expects the setting to convert sessions that already hold a checkpoint] → The README states the limit beside the setting.

## Migration Plan

No migration is required. Removing the field restores native compaction at the next load; a session with a textual summary then compacts natively from that summary, as it does today after a fallback.
