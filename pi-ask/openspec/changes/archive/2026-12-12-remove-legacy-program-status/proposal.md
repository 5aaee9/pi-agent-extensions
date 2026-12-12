# Proposal

## Why

Pi already owns terminal status while a question is visible. Supporting Pi 1.4.0 duplicates its lifecycle tracking and requires a second host solely to test the fallback.

## What Changes

- **BREAKING**: Hosts without native blocked status no longer get a synthetic status from pi-ask. Keep the host peer ranges unchanged.
- Use the native question option only. Remove manual OSC output, status tracking, capability probing and the legacy test dependency. Preserve notification settings and form behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ask-program-status`: Pi alone owns program status, including restoration and opt-out.

## Impact

The pi-ask controller, factory, tests, manifest and npm lockfile lose the fallback. Update package and repository guidance; retain real terminal checks on Pi 1.10.0.
