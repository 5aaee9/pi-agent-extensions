# Proposal

## Why

The current manifest blocks installation of `@indexyz/dsh-thread-summary` on dsh 0.3.0-rc.2. The title request purpose now comes from a separate type declaration and session construction moved out of `dsh-session`.

## What Changes

- **BREAKING** Target dsh 0.3.x starting at 0.3.0-rc.2. Users on dsh 0.2.x can keep their existing plugin version.
- Keep the `session-title` request purpose and run the first-prompt provider on the new session data and projection services.
- Refresh exact development pins and installation guidance, and verify the packed plugin.

## Capabilities

### New Capabilities

- `thread-summary-host-compatibility` covers installation and first-prompt titles, replay, manual rename and model selection on the supported host.

### Modified Capabilities

None.

## Impact

Title generation types, replay, projection, model routing and settings tests. Existing settings and user workflows stay intact.
