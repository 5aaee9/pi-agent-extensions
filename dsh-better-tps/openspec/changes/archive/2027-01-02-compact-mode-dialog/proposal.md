# Proposal

## Why

With DSH's "Performance & usage" set to Compact, the TPS control is rendered as plain text, so clicking it does nothing and the detailed speed dialog cannot be reached. Users who prefer the compact reading still need the dialog on click.

## What Changes

- In Compact mode, the TPS control is a button like in Detailed mode and opens the same speed dialog on click.
- Compact mode still hides the extra inline fields (tokens, thinking time, request count) and keeps only TPS and TTFT in the status line.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `tps-readout`: the "Display mode follows DSH" requirement now says Compact also opens the dialog on click.

## Impact

- `src/client/control.tsx`: always render the button and mount the dialog; compact only controls which inline fields are shown.
- `test/client-control.test.ts`: the compact test now expects a clickable button that opens the dialog.
- `openspec/specs/tps-readout/spec.md`, `README.md`, and a release intent for `@indexyz/dsh-better-tps`.
