# Proposal

## Why

The current manifest blocks installation of `@indexyz/dsh-autocompact` on dsh 0.3.0-rc.2. The removed `dsh-commands/brand` export also prevents the command module from loading.

## What Changes

- **BREAKING** Target dsh 0.3.x starting at 0.3.0-rc.2. Users on dsh 0.2.x can keep their existing plugin version.
- Register `/autocompact` through the public command entry and exercise the new session and projection services.
- Refresh exact development pins and installation guidance, and verify the packed plugin.

## Capabilities

### New Capabilities

- `autocompact-host-compatibility` covers installation and command overrides, region selection, preset lookup and the composer settings entry on the supported host.

### Modified Capabilities

None.

## Impact

Command import, agent graph, token meter, compaction and composer tests. Existing settings and user workflows stay intact.
