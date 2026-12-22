# Proposal

## Why

An open form covers the conversation that the question is about.

## What Changes

- Add `keymaps.global.collapse`, default `ctrl+]`, which collapses the form to one line and expands it again.
- Leave collapsing off for an existing keymap that already uses `ctrl+]`.

## Capabilities

### New Capabilities

- `ask-form-collapse`: Let the user read the conversation behind an open ask form without losing the answers.

### Modified Capabilities

- None.

## Impact

- Affected package: `pi-ask/`, with a release intent for `@indexyz/pi-ask`.
