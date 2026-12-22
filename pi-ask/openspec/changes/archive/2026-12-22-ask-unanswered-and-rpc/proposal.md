# Proposal

## Why

A form can only be answered or cancelled as a whole, only in a terminal, and it waits forever. The agent cannot tell a skipped question from an overlooked one, does not learn why a form was cancelled, and gets no answer at all in an editor.

## What Changes

- Skip a single question on purpose, and cancel with a reason. Both reach the agent.
- Ask through Pi's dialogs in RPC mode instead of returning a cancelled result.
- Add an optional timeout for forms nobody touches. It is off by default, any key stops it, and a form with a required question always waits.
- Save the config file in one step, so another Pi process never reads half of it.

## Capabilities

### New Capabilities

- `ask-unanswered-questions`: Define what the agent learns when a question or form ends without an answer.
- `ask-rpc-dialogs`: Ask the user in hosts that show Pi's dialogs instead of a terminal.
- `ask-config-save`: Keep the config file whole for every reader.

### Modified Capabilities

- `ask-auto-submit`: A skipped question counts as settled.

## Impact

- Affected package: `pi-ask/`, with release intents for `@indexyz/pi-ask`.
- An RPC client that ignores `extension_ui_request` now blocks the turn unless a timeout is set.
