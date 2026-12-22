# Proposal

## Why

Suggestions always use the conversation's model, which may be expensive, and an unsuitable suggestion can only be dismissed.

## What Changes

- Add a `model` setting with a picker in Settings.
- Let bare Down Arrow replace the suggestion, at most three times per reply.

## Capabilities

### New Capabilities

- `prompt-suggestions-generation`: Define which model writes suggestions and how the user replaces one.

### Modified Capabilities

- None.

## Impact

- Affected package: `dsh-prompt-suggestions/`, with a release intent for `@indexyz/dsh-prompt-suggestions`.
