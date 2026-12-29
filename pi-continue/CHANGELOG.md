# Changelog

## 0.2.4

### Patch Changes

- Prevent rapid or concurrent `/continue`, `F5`, and `Alt+R` triggers from retrying the same interrupted turn more than once or injecting duplicate empty retry messages, and cancel pending retry waits on session shutdown or tree navigation.

## 0.2.3

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.2.2

### Patch Changes

- Avoid per-turn context array copies when no retry marker is present and scan only tail session entries from the current leaf when locating interrupted turns.

## 0.2.1

### Patch Changes

- After switching models, you can use `/continue` again if Pi closes unexpectedly during a retry.

## 0.2.0

### Minor Changes

- `F5` and `Alt+R` retry the interrupted or failed turn, the keys omp uses for its retry action.

### Patch Changes

- `/continue`, `F5`, and `Alt+R` now behave identically: during a running turn they report that the agent is busy, instead of restarting the turn when you interrupt it.

## 0.1.44

### Patch Changes

- `/continue` now retries the turn in print and JSON modes, where it previously exited without sending a model request.
- Simplify how `/continue` cleans up after itself. A retry sends the same request as before.
- `/continue` now reports "No model selected" instead of retrying with Pi's placeholder `unknown/unknown` model when no model is selected.

## 0.1.43 - 2026-10-11

- Synchronize the package version with the provider packages for coordinated workspace releases.

## 0.1.42 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.41 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-autocompact` for coordinated workspace releases.

## 0.1.40 - 2026-10-04

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.39 - 2026-10-04

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.38 - 2026-10-04

- Synchronize the package version for coordinated workspace releases.

## 0.1.37 - 2026-10-03

- Synchronize the package version for coordinated workspace releases.

## 0.1.36 - 2026-10-02

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.35 - 2026-09-15

- Synchronize the package version with `@indexyz/pi-model-trace` for coordinated workspace releases.

## 0.1.34 - 2026-09-15

- Synchronize the package version with `@indexyz/pi-model-trace` for coordinated workspace releases.

## 0.1.33 - 2026-09-12

- Synchronize the package version with `@indexyz/pi-skill` for coordinated workspace releases.

## 0.1.32 - 2026-09-12

- Synchronize the package version with `@indexyz/pi-skill` for coordinated workspace releases.

## 0.1.31 - 2026-09-12

- Synchronize the package version with `@indexyz/pi-skill` for coordinated workspace releases.

## 0.1.30 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-custom-provider` for coordinated workspace releases.

## 0.1.29 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.28 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-custom-provider` for coordinated workspace releases.

## 0.1.27 - 2026-09-11

- Synchronize the package version with `@indexyz/pi-custom-provider` for coordinated workspace releases.

## 0.1.26 - 2026-09-06

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.25 - 2026-09-05

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.24 - 2026-09-05

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.23 - 2026-09-05

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.22 - 2026-08-30

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.21 - 2026-08-30

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.20 - 2026-08-27

- Retry interrupted or failed turns directly without appending a synthetic user prompt.

## 0.1.19 - 2026-08-26

- Allow `/continue` to resume provider failures, including rate-limit errors, with the currently selected model.
- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.0

- Add `/continue` for resuming an aborted turn with the currently selected model.
- Support switching models between the interruption and continuation.
