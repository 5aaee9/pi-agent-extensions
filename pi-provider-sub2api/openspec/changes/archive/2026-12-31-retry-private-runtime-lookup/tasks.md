# Tasks

## 1. Runtime lookup

- [x] 1.1 Make `loadPrivateRuntime()` try each distinct candidate entry and keep the first that loads and validates the serializer modules; verify a child process that loads `registerCodexCompaction` through `DefaultResourceLoader` registers `/openai-compress`, `session_before_compact`, and `before_provider_request`.
- [x] 1.2 Skip registration only when every candidate fails; verify a child process whose lookups cannot supply those modules registers neither the command nor the hooks.

## 2. Integration

- [x] 2.1 Record a patch release decision for `@indexyz/pi-provider-sub2api`; verify `npm run release:gate -- --base origin/main --head HEAD` accepts the branch.
- [x] 2.2 Run the scoped checks in `docs/workflow.md` and `docs/pi/README.md`, "Verify"; verify formatting, lint, the package check, the load check, and the Pi end-to-end suite pass.

## Workflow follow-up

- Archive the change after verification.
