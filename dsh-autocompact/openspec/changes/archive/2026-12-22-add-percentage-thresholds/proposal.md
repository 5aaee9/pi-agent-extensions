# Proposal

## Why

A token limit that suits a 1M context window never triggers on a 128k one, so one default cannot serve several models.

## What Changes

- Accept a percentage of the context window, such as `80%`, in `/autocompact`, Settings and the profile.
- Show the resolved token count next to a percentage.

## Capabilities

### New Capabilities

- `autocompact-thresholds`: Define the values a compaction threshold accepts and how they apply to different models.

### Modified Capabilities

- None.

## Impact

- Affected package: `dsh-autocompact/`, with a release intent for `@indexyz/dsh-autocompact`.
