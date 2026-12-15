# Design

## Context

The former constructors for the sessions used to exercise suggestion generation are no longer exported by `dsh-session`.

## Goals / Non-Goals

Preserve turn eligibility, cancellation, authenticated route and draft acceptance. Leave user settings and profile data in place. The previous plugin version remains available for dsh 0.2.

## Decisions

Prepare and publish sessions using the new store and data services. Drive the real adapter and the composer to detect changes to session events, client services or editable elements that type checking misses.

Use exact development pins for the host and keep runtime peers supplied by dsh. Limit the advertised range to the tested release line because compatibility with the previous API would need a second test matrix.

## Risks / Trade-offs

A type check can miss a service that never mounts. Exercise the plugin on the real host and verify installation from a packed tarball.

## Migration Plan

Upgrade the host and plugin together. For rollback, pair dsh 0.2 with `@indexyz/dsh-prompt-suggestions@0.1.1`.
