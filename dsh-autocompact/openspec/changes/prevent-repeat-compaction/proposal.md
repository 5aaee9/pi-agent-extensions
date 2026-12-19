# Proposal

## Why

A pressure compaction that fails to reduce the selected history can be submitted again at every `agent/pre-step`. The repeated attempts produce identical checkpoint summaries and repeated `summary is not smaller than the shadowed content` errors, while the context remains unchanged.

## What Changes

- Track the route, effective threshold, and model-visible surface that reached a no-progress state.
- Suppress another attempt for that unchanged surface while allowing new content or configuration changes to retry.
- Make a bounded second attempt at one boundary when the first successful compaction changes the surface but pressure remains above the threshold.
- Add real-plane regression coverage and update the compaction behavior specification.

## Capabilities

### New Capabilities

- `autocompact-compaction`: pressure compaction stops after a failed or no-progress attempt on an unchanged surface.

### Modified Capabilities

None. The existing capability description is still being introduced by the unarchived package change, so this delta adds the no-progress requirement alongside it.

## Impact

- Host half: `index.ts` session state and pressure hook.
- Tests: `test/index.test.ts`.
- Planning: the package-local OpenSpec compaction requirement.
- No command, configuration field, client behavior, or dependency changes.
