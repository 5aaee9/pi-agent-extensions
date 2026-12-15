# Design

## Context

The title request purpose now comes from a separate type declaration and session construction moved out of `dsh-session`.

## Goals / Non-Goals

Preserve first-prompt titles, replay, manual rename and model selection. Leave user settings and profile data in place. The previous plugin version remains available for dsh 0.2.

## Decisions

Use the host’s `session-title` purpose declaration and its session store and data services. Verify first-prompt scheduling, projection replay and cancellation with the real title service and a local model endpoint.

Use exact development pins for the host and keep runtime peers supplied by dsh. Limit the advertised range to the tested release line because compatibility with the previous API would need a second test matrix.

## Risks / Trade-offs

A type check can miss a service that never mounts. Exercise the plugin on the real host and verify installation from a packed tarball.

## Migration Plan

Upgrade the host and plugin together. For rollback, pair dsh 0.2 with `@indexyz/dsh-thread-summary@0.1.2`.
