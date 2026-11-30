# Proposal

## Why

Pi reports the status and headers of each provider HTTP response through `after_provider_response`. When Ollama rate-limits a chat request and a retry succeeds, extensions currently see only the final 200 and miss the 429 and its `Retry-After` header.

## What Changes

- Report each Ollama chat response before the adapter consumes its body or starts another attempt.
- Verify the response sequence through Pi's extension hook in the existing Ollama retry scenario.

## Capabilities

### New Capabilities

### Modified Capabilities

- `ollama-transcripts` gains a requirement for observing each HTTP response in a chat request.

## Impact

The change affects the native Ollama chat adapter in `ollama.ts` and the packed-plugin scenario in `scripts/e2e/pi/pi-custom-provider-ollama.e2e.ts`. It warrants a patch release of `@indexyz/pi-custom-provider`.
