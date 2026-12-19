# Tasks

## 1. Process newly saved models

- [x] 1.1 On the dsh 0.3 plugin baseline, use the real settings service and a local HTTP server to reproduce a missing effort after adding a model to a running profile. Confirm the regression test fails before implementation.
- [x] 1.2 Observe additions in the configured namespace and scope discovery and explicit declarations to those pairs. Verify the regression passes, including first-provider and existing-provider cases, while untouched models and unrelated routes remain unchanged.
- [x] 1.3 Exercise disabled automation, read-only settings, discovery filters, explicit overrides, missing levels and Codex fallback in host tests. Assert request counts and persisted fields, including vision and metadata.
- [x] 1.4 Document automatic saves, opt-outs and manual recovery in README.md. Record a package release intent for the new behavior and check its scope.

## 2. Handle concurrent saves and teardown

- [x] 2.1 Coalesce rapid saves and serialize background work. Verify additions during startup and a pending probe survive, and that write-back, clear, reordering and unrelated edits trigger no additional requests.
- [x] 2.2 Account for a credential committed after the model save. Verify a delayed key with the real credentials provider and a local authenticated listing, including a bounded follow-up and no unrelated probes.
- [x] 2.3 Guard writes and revision retries against stale targets and cancel outstanding work on disposal. Use delayed responses, endpoint changes, removals and failing probes to verify no stale writes and successful later additions.

## 3. Verify integration

- [x] 3.1 Run the package-scoped format, lint, check and packed release smoke commands from docs/workflow.md and record the results.
- [x] 3.2 In a disposable dsh web profile, save a new model in the Models page and verify the running picker offers the advertised levels without a restart, refresh or command. Confirm that traffic stops after the write and report the host version and profile.
