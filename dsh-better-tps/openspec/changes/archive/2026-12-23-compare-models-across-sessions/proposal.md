## Why

The averages belong to one session. Nothing answers "which of my models is fastest?" or "is this model slower than usual today?", although every request has been recorded since the plugin was installed.

## What Changes

- Settings gets a **Model speed** page that ranks every provider and model over all sessions.
- The details dialog compares the model with its own last 30 days and links to the page.

## Capabilities

### New Capabilities

- `model-comparison`: what the page and the dialog say about models across sessions, and which requests count.

### Modified Capabilities

- `tps-readout`: the dialog has a line comparing with the usual speed, and a link.

## Impact

The host half answers one request on DSH's Connection API, so `@deepseek-ai/dsh-client-connection` becomes a host dependency. The stored format does not change.
