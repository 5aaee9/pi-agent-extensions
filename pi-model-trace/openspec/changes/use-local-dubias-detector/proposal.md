# Proposal

## Why

The hand-ported ModelTrace scorer is tied to an old 34-model bank. Starting three Pi processes reloads project resources, misses providers registered only in the current host, and puts the resulting report in future model context.

## What Changes

- Keep the existing /model-trace command forms. Generate three independent challenges and score the replies locally with Dubias and a matched, packaged reference snapshot. No SDK downloads, background checks, uploads or telemetry, even on first use or data failure. Trust the selected Pi provider for inference and necessary authentication.
- **BREAKING**: replace child sessions with the running Pi model registry. Remove PI_MODEL_TRACE_BIN and subprocess usage forwarding. Keep session cancellation and usage accounting. Show live progress, bound decoded output and retry provider errors once, but no longer retry local deadlines or output limits.
- Replace the old similarity and calibration fields with ranked candidates, conditional family summaries when calibrated, diagnostics and explicit partial, unscorable and not_model outcomes.
- **BREAKING**: show new reports as local model-trace entries, not model-visible messages. RPC readers use get_entries instead of get_messages. Never persist raw probe answers.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `model-probes`: current-host sampling, offline attribution, progress and local reporting.

## Impact

Changes @indexyz/pi-model-trace, its vendored SDK distribution and host dependency lockfile, bundled data and license notices, documentation, package tests and Pi-only packed scenarios. The SDK and data update together with the plugin. The larger, different candidate set and new scoring method mean results are not directly comparable across versions. No multi-round mode, file import, tokenizer or image probes, or changes to other providers.
