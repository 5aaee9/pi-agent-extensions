# Design

## Context

Discovery already records supportsPersistent for exact Codex manifest matches. The existing mode assumes a single eligible model per provider and uses max as its underlying Pi level.

## Goals / Non-Goals

Use the existing grant for every Codex model. Keep the task budget, wire effort and discovery sources unchanged.

## Decisions

- Use Pi's supported thinking levels to find the last ordinary level, including off when it is the only level. Keep the existing low exit and let Pi clamp it.
- Check both provider and model ID when applying the override. Keep clearing it on model and level changes and grant revocation.

## Risks / Trade-offs

Model catalogs can differ from the relay. Exercise the shortcut and inspect requests in Pi with an unfamiliar model ID and a limited set of levels.
