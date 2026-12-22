# Proposal

## Why

A `$name` inside pasted shell or PHP code is a variable. When a loaded skill has the same name, the prompt loads it unasked.

## What Changes

- Skip `$name` tokens inside fenced code blocks and inline code.
- Keep every other token working as before.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `skill-invocation`: Skip `$name` tokens inside fenced code blocks and inline code.

## Impact

- Affected package: `pi-skill/`, with a release intent for `@indexyz/pi-skill`.
