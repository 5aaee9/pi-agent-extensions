# Proposal

## Why

The current manifest blocks installation of `@indexyz/dsh-prompt-suggestions` on dsh 0.3.0-rc.2. The former constructors for the sessions used to exercise suggestion generation are no longer exported by `dsh-session`.

## What Changes

- **BREAKING** Target dsh 0.3.x starting at 0.3.0-rc.2. Users on dsh 0.2.x can keep their existing plugin version.
- Exercise the suggestion engine, authenticated route and composer with the new session lifecycle.
- Refresh exact development pins and installation guidance, and verify the packed plugin.

## Capabilities

### New Capabilities

- `prompt-suggestions-host-compatibility` covers installation and turn eligibility, cancellation, authenticated route and draft acceptance on the supported host.

### Modified Capabilities

None.

## Impact

Session fixtures, model route, client slots, settings and composer tests. Existing settings and user workflows stay intact.
