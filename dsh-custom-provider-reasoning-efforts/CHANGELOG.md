# Changelog

## 0.5.0

### Minor Changes

- Support DeepSeek Harness 0.4.x (`>=0.4.0-rc.1 <0.5.0-0`). For dsh 0.3.x, keep version 0.4.1.

## 0.4.1

### Patch Changes

- Verify compatibility with DeepSeek Harness 0.3.0-rc.4.

## 0.4.0

### Minor Changes

- Discover reasoning levels, vision support and metadata when you save new provider models in dsh, without restarting or running a command.

## 0.3.0

### Minor Changes

- Load /reasoning-efforts through the public command API on dsh 0.3.x. Requires dsh 0.3.0-rc.2 or later in that line. For dsh 0.2.x, keep version 0.2.1.

## 0.2.1

### Patch Changes

- Rebuilt and retested against the dsh 0.2.2-alpha.2 host line, including its cordis 4.0.6-alpha.1 and schemastery 3.18.6-alpha.1 releases.

## 0.2.0

### Minor Changes

- Declare vision modalities for hand-written provider routes, and discover a bare
  gateway inventory's model metadata (context window, output cap, display name)
  without overwriting authored values.

## 0.1.1

### Patch Changes

- Read a Codex-shaped relay's reasoning levels from its /backend-api/codex/models manifest when its /v1/models inventory publishes none.

## 0.1.0 - 2026-10-17

- Initial release.
- Declare `reasoningEfforts` for a hand-written `llm-pi-ai` provider route, whose models otherwise resolve to `reasoning: false` because the installed pi-ai catalog ships no entry to inherit from.
- Carry the declarations in the plugin row's own `providers` table, keyed by provider route and exact model id, with each level mapped to the wire spelling it dispatches and `false` for a model that cannot reason; a malformed declaration fails the load, naming the route, the model, and the level.
- Write the missing field through the Harness settings service over the `llm-pi-ai` row's volatile `providers` field, so the change reaches the running adapter without a restart; only models the profile already declares are filled, and nothing is invented.
- Interrogate a custom route's `/v1/models` for the levels it advertises (`reasoning`, `supported_reasoning_levels`, and their sibling spellings) and map them onto the models the route declares, with endpoint failures contained to a warning.
- Add `/reasoning-efforts` with `status`, `apply`, `discover`, and `clear`, reporting every change, every already-current pair, and every skip with its reason.
- Run the pass once after startup, through the launcher's readiness signal when one exists, so a declaration lands without a restart and an unreachable gateway never blocks or fails boot.
