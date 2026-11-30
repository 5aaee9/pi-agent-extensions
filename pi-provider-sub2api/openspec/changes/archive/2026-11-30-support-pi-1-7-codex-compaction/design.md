# Design

## Context

Pi's Codex adapter started using `prepareResponsesPrompt` in 1.6.1. With `effortBaseline: "initial"`, the first recorded assistant effort (or the current effort when there is no recorded one) becomes `reasoning.effort`. Subsequent distinct values produce `configuration_update` items. An assistant's update precedes its output, and the current turn gets a final update only if its effort differs. Both the 1.6.1 and 1.7.0 npm distributions contain the helper and its typed option. Pi 1.6.0 exposes only `convertResponsesMessages` and emitted an update for every applicable assistant and for the current turn. [Upstream Codex fix](https://github.com/earendil-works/pi/issues/12361)

The extension persists retained messages followed by an encrypted compaction item. On a later turn it locates the uniquely matching input sequence starting at Pi's textual compaction marker and replaces it with that window. The marker and retained assistant turns come from Pi's projection of the active branch. The historical assistant's effort is available there even when the resumed turn's `input` ends with an ordinary user message.

## Goals / Non-Goals

Reconstruct the history Pi actually serialized and preserve the reasoning settings of each surviving turn. Remote compaction consumes the conversation, a leading current system prompt and the trailing `compaction_trigger`. The effort placement issue arises when rewriting an ordinary generation request after that operation.

## Decisions

1. Use `prepareResponsesPrompt` from the existing host module in `loadPrivateRuntime` to render the replay prefix. Pass the Codex settings already derived from the effective model for transcript system messages and tools, plus `effortBaseline: "initial"`. Enable historical effort rendering when the effective model supports it and the request carries a string initial effort. Use that request-level value as the serializer's final effort argument. It enables rendering of recorded assistant effort. It need not be the current effort, since a synthetic trailing update is outside the prefix being matched. Drop a trailing item only when the host actually emitted a `configuration_update` there. This avoids reimplementing Pi's deduplication and retains the last historical response when the final update is coalesced.
2. Retain the existing unique sequence check. When replacing that sequence, compare the effort effective immediately before it with the effort at its end. If the removed history changed the operative effort, carry its last applicable change after the opaque window and before the surviving tail. Preserve the original request-level effort and later transitions. For example, a low → high history followed by another high turn gets no new high item from Pi. Discarding the historical change would run the new turn at low.
3. Keep `convertResponsesMessages` for the leading prompt and ordinary compaction input. Those paths intentionally serialize the input without generation effort settings. The V2 retention filter stores user, developer and system messages and the remote compaction item. The replay fix requires no additional persisted field. Existing V1 and V2 checkpoints can be read directly, including checkpoints created with Pi 1.6.0.
4. Document Pi 1.6.1 as the minimum supported host, pin development dependencies at the repository target of 1.7.0 and use the repository's minor-release precedent for a pre-1.0 package that raises its host minimum. A separate implementation of the older serialization rules would duplicate host behavior.

## Risks / Trade-offs

Matching the wrong transcript prefix would substitute unrelated history. Preserve the existing unique-match condition and exercise the actual request emitted by the packed extension, including cases with and without a final effort update.

The hosted relay owns the ciphertext. Offline scenarios validate its exact placement, surrounding effort fields and repeated compaction requests against a local protocol server. Live provider execution requires relay access.
