# Proposal

## Why

Summaries are written by the session's own model, which can be far more expensive than a summary needs.

## What Changes

- Add `piAutocompact.summaryModel` and `piAutocompact.summaryThinkingLevel` to user settings.
- Use them for every compaction in the session and show them in `/autocompact`.
- Fall back to the session's model, with a warning, when the chosen one cannot write the summary.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `autocompact-thresholds`: Add `piAutocompact.summaryModel` and `piAutocompact.summaryThinkingLevel` to user settings.

## Impact

- Affected package: `pi-autocompact/`, with a release intent for `@indexyz/pi-autocompact`.
