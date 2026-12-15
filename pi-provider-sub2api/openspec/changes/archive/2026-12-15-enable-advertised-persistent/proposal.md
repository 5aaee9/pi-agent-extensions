# Proposal

## Why

The Codex manifest already tells Sub2API which models support Persistent. The editor ignores that capability for every model except GPT-6.3 Astra and requires a max level that some models lack.

## What Changes

- Offer Persistent after the highest available thinking level for every Codex model that advertises it.
- Keep the override specific to the selected model and retain the existing request format and refresh behavior.

## Capabilities

### New Capabilities

### Modified Capabilities

- `codex-persistent` — use the model's advertised capability and available levels.

## Impact

The Sub2API extension's editor shortcut, footer, documentation and Pi terminal scenarios change. Discovery and cache formats stay the same.
