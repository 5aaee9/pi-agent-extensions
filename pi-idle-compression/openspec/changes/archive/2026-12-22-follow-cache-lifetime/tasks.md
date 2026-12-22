# Tasks

## 1. Implement

- [x] 1.1 Accept `idleMinutes: "cache"`, which waits as long as the model's prompt cache lives.
- [x] 1.2 Add `minContextTokens`, default 20000. This is a new default: smaller contexts are no longer compacted when idle.

## 2. Verify and document

- [x] 2.1 Cover each scenario through the package's real host tests.
- [x] 2.2 Update the package README and record the release intent.
