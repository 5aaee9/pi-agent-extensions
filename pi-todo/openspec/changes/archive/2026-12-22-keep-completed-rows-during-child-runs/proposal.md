# Proposal

## Why

A child session that shares its parent's extension instance starts its own run, and the panel took that for the next turn of the main session. Completed tasks disappeared before the user had moved on.

## What Changes

- Hide completed rows only when the session shown in the panel starts a run.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `todo-task-management`: State which session's run hides completed rows.

## Impact

- Affected package: `pi-todo/`, covered by its pending release intent.
