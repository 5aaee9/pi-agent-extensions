# Design

## Context

Pi 1.5.0 parses unknown CLI options before creating the session and resolves them against flags registered by extensions. The extension receives the parsed values through `pi.getFlag()` after its flags are registered. Existing request-mode state already supports temporary per-provider/model overrides, protocol checks, wire mapping, footer rendering, and native compaction fallback.

## Goals / Non-Goals

**Goals:**

- Register the two boolean flags through Pi's extension API.
- Initialize the existing temporary service-tier state before the first request for the initial selected model.
- Preserve the current toggle, saved configuration, request injection, footer, and compaction behavior.
- Verify registration and request behavior through the real Pi host path.

**Non-Goals:**

- Add new configuration fields or persist CLI selections.
- Change the scope or lifetime of `/toggle-fast` and `/toggle-ultrafast`.
- Make startup flags follow later model switches.
- Add a generic CLI flag abstraction for other request modes.

## Decisions

### Register boolean flags at extension initialization

Use `pi.registerFlag("fast", { type: "boolean", ... })` and the equivalent `ultrafast` registration. Pi adds the `--` prefix in its CLI surface, and `pi.getFlag()` receives the registration name without that prefix. Register both before provider loading so Pi recognizes the options even while the extension initializes.

A direct `process.argv` scan was considered and rejected because it bypasses Pi's type validation, help output, and extension flag lifecycle.

### Read flags during `session_start`

The extension factory runs while Pi is discovering extensions. Pi applies command-line values after registration and before session services start, so startup mode resolution belongs in the existing `session_start` handler. For the `startup` event reason, the handler reads both flags, rejects the combination when both are true, and otherwise applies the selected tier through the existing temporary request-mode state after checking the current model with `supportsServiceTier`. Restricting this to `startup` lets `/reload` clear the override along with other temporary modes. Document Pi's `--` separator for positional prompts, since the parser can consume the next bare argument as an extension flag's value.

Reading flags in the factory was considered and rejected because command-line values are not guaranteed to be available until Pi has applied extension flag values.

### Keep the startup override on the initial model

The startup flag writes the same temporary per-model overlay used by the slash toggles. This makes the first selected model use the requested tier and lets all existing request, footer, and compaction resolution paths observe it. Later model switches continue using their own saved or temporary state, matching the current per-model scope.

A separate process-wide default was considered and rejected because it would bypass the established provider/model resolution model and alter later model selections unexpectedly.

### Handle invalid combinations and unsupported models without mutation

If both flags are present, the extension reports the conflict and returns before changing state. If the selected model is absent or does not support the requested tier, it reports the same unsupported-mode condition used by the toggles and leaves state untouched. The flags remain accepted by Pi, while the extension declines to activate an invalid request mode.

## Risks / Trade-offs

- [Risk] The initial model may be unavailable or unsupported when `session_start` runs → Reuse the existing support guard and report the condition without mutating saved or temporary state.
- [Risk] A Pi host version older than the pinned API may not provide extension flags → Keep the package pinned to the current host version and verify the published package through its real Pi host plane.
- [Risk] The two flags can be supplied together because they are independent booleans → Detect the combination explicitly before applying either tier.

## Migration Plan

No migration is required. Existing installations continue to behave as before when neither flag is supplied. Removing the extension or omitting the flags returns startup behavior to the existing configuration and toggle paths.
