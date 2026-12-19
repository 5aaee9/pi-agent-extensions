# Proposal

## Why

A model saved after startup can remain without an Effort menu until the user restarts dsh or runs `/reasoning-efforts discover`. The running settings service already reports these saves and can update the model picker live.

## What Changes

- Automatically apply declarations and discover capabilities for models added to the active profile, including a new provider's first models.
- Limit background probes to affected routes and writes to added models. Keep existing manual commands, startup behavior and opt-outs.
- Combine rapid saves and ignore the plugin's own capability writes. Discard stale results when the target changes.

## Capabilities

### New Capabilities

- `reasoning-efforts-discovery` gains requirements for live model additions alongside the original unarchived discovery delta.

### Modified Capabilities

None in the current main spec inventory.

## Impact

The host plugin observes dsh settings events, scopes the existing discovery and settings writer, and updates tests and documentation. Saving new models can now contact the same configured endpoints as startup. No additional dependency, stored state or browser extension is required.
