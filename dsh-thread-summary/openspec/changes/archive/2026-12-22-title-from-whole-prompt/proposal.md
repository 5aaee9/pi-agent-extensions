# Proposal

## Why

Long prompts were cut to their opening, and the 256-token output limit could leave a reasoning model no room for the title. The session then kept the host's fallback title, which is only the first words of the prompt. A title could not be regenerated or styled.

## What Changes

- Send the whole first prompt, up to a 16 KiB budget, and both ends of a longer one.
- Raise the output limit to 4,096 tokens and use the least reasoning effort.
- Add `instructions` and `maxCharacters` settings.
- Add **Regenerate title** to the session menu.

## Capabilities

### New Capabilities

- `thread-summary-titles`: Define what a generated title is based on and how the user shapes or replaces it.

### Modified Capabilities

- None.

## Impact

- Affected package: `dsh-thread-summary/`, with a release intent for `@indexyz/dsh-thread-summary`.
