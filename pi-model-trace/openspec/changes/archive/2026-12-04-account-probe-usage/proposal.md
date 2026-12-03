## Why

ModelTrace makes three independent model calls. Their tokens and costs are missing from the session that requested the trace. Pi 1.8.0 lets extensions attribute that usage to a model.

## What Changes

- Include usage reported by completed probe responses in the parent session, including billed attempts that are retried.
- Keep fingerprint scoring and cancellation intact. Pi versions from 1.5.0 through 1.7.0 continue to support attribution.

## Capabilities

### Modified Capabilities

- `model-probes` gains parent-session usage accounting.

## Impact

The extension collects structured usage from the probe processes on hosts with usage accounting and records usage through the public extension API. The package's development host moves to 1.8.0.
