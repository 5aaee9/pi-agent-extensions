# Proposal

## Why

The current manifest blocks installation of `@indexyz/dsh-custom-provider-reasoning-efforts` on dsh 0.3.0-rc.2. The command imports a removed subpath and the host now reads overlay paths from the profile context.

## What Changes

- **BREAKING** Target dsh 0.3.x starting at 0.3.0-rc.2. Users on dsh 0.2.x can keep their existing plugin version.
- Use the public command export and run `/reasoning-efforts` against the current profile and settings services.
- Refresh exact development pins and installation guidance, and verify the packed plugin.

## Capabilities

### New Capabilities

- `reasoning-efforts-host-compatibility` covers installation and command registration, profile writes and provider discovery on the supported host.

### Modified Capabilities

None.

## Impact

Command import, profile fixture, provider discovery and settings tests. Existing settings and user workflows stay intact.
