# Proposal

## Why

Selecting Fast or Ultrafast currently requires entering a slash command after Pi starts or editing `sub2api.json`. That prevents callers using Pi's print, RPC, and scripted startup flows from choosing the request tier before the first request. Pi 1.5.0 provides extension-owned CLI flags, so the existing temporary request-mode state can be initialized from startup arguments.

## What Changes

- Register the boolean Pi CLI flags `--fast` and `--ultrafast`.
- Apply the selected startup tier to the initial selected Sub2API OpenAI model after the session starts.
- Keep startup selections temporary and scoped to the selected provider/model, with the same protocol and model eligibility checks as the existing toggle commands.
- Keep `--fast` and `--ultrafast` mutually exclusive. Report an invalid combination without changing request-mode state.
- Preserve saved configuration and existing `/toggle-fast`, `/toggle-ultrafast`, compaction precedence, footer indicators, and model-switch behavior.
- Document the flags and add host-level coverage for flag registration and startup behavior.

## Capabilities

### New Capabilities

- None. The flags expose the existing request-mode behavior through another entry point.

### Modified Capabilities

- `request-mode-persistence`: startup CLI flags can initialize the temporary service tier for the initial selected model.

## Impact

The change affects `pi-provider-sub2api/index.ts`, request-mode state handling, package README documentation, and Pi end-to-end scenarios. It uses the pinned Pi `registerFlag` and `getFlag` APIs and adds no dependencies or configuration fields. The published package content changes and needs a release decision for `@indexyz/pi-provider-sub2api`.
