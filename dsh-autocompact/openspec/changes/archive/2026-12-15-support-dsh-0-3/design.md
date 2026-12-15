# Design

## Context

The removed `dsh-commands/brand` export also prevents the command module from loading.

## Goals / Non-Goals

Preserve command overrides, region selection, preset lookup and the composer settings entry. Leave user settings and profile data in place. The previous plugin version remains available for dsh 0.2.

## Decisions

Import `CommandDefinitionId` from the command package root. Mount session data before projections and the agent loop. Keep preset lookup through `serviceFor` and exercise settings writes, pressure and command overrides.

Use exact development pins for the host and keep runtime peers supplied by dsh. Limit the advertised range to the tested release line because compatibility with the previous API would need a second test matrix.

## Risks / Trade-offs

A type check can miss a service that never mounts. Exercise the plugin on the real host and verify installation from a packed tarball.

## Migration Plan

Upgrade the host and plugin together. For rollback, pair dsh 0.2 with `@indexyz/dsh-autocompact@0.2.2`.
