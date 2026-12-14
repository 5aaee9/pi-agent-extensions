# Proposal

## Why

GPT-6.3 Astra offers Codex Persistent for long tasks. Sub2API currently filters out this capability and uses a global Ultra switch for the highest thinking level.

## What Changes

- **BREAKING** Remove /toggle-ultra, the Ultra badge and the fallback from max to ultra. Keep Ultrafast service tiers independent.
- Offer Persistent after max in the thinking cycle of eligible Sub2API Codex models and show the active mode in the footer.
- Send the Codex effort, developer guidance and renewable task deadline while active. Keep ordinary turns and saved settings unchanged.

## Capabilities

### New Capabilities

- `codex-persistent` covers eligibility, switching and generation requests.

### Modified Capabilities

- `xai-relay` drops the obsolete command from xAI session behavior and keeps Persistent isolated.

## Impact

Changes affect Pi relay discovery, cache reads, model registration, input handling, footer and outgoing Codex generations. Update the package README, release intent and Pi host scenarios. No new dependencies.
