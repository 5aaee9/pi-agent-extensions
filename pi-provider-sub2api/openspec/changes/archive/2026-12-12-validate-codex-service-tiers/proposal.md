# Proposal

## Why

Fast and Ultrafast can be selected on non-Codex routes or for tiers absent from the selected model's Codex manifest. Saved settings can also send those tiers and show misleading footer indicators.

## What Changes

- **BREAKING**: only activate Fast and Ultrafast on this extension's Codex routes with the corresponding advertised service tier. Include auto-routed models.
- Report invalid toggles and flags without changing preferences. Keep invalid saved selections inactive and preserve Daybreak and independent compaction overrides.
- Carry per-model tier IDs through discovery, caching and refresh.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `request-mode-persistence`: validate the four inputs and filter active conversation tiers.
- `model-discovery-cache`: retain advertised Codex tiers per provider and exact model ID.

## Impact

Sub2API discovery, cache, request modes, documentation and Pi relay tests. No new dependencies or configuration keys.
