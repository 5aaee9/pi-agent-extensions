# Design

## Context

The command imports a removed subpath and the host now reads overlay paths from the profile context.

## Goals / Non-Goals

Preserve command registration, profile writes and provider discovery. Leave user settings and profile data in place. The previous plugin version remains available for dsh 0.2.

## Decisions

Import `CommandDefinitionId` from the command package root. Give the real settings and config editor services the current profile context. Exercise discovery against the existing local endpoint and re-read the saved patch.

Use exact development pins for the host and keep runtime peers supplied by dsh. Limit the advertised range to the tested release line because compatibility with the previous API would need a second test matrix.

## Risks / Trade-offs

A type check can miss a service that never mounts. Exercise the plugin on the real host and verify installation from a packed tarball.

## Migration Plan

Upgrade the host and plugin together. For rollback, pair dsh 0.2 with `@indexyz/dsh-custom-provider-reasoning-efforts@0.2.1`.
