# Tasks

## 1. Configuration

- [x] 1.1 Read `native_compaction` from a provider entry, with an omitted or `null` value meaning on, and reject any other non-boolean value and every non-null value on an xAI entry; verify the new cases in `test/sub2api.test.ts` and `test/xai.test.ts` fail before the change and pass after it.

## 2. Compaction

- [x] 2.1 Leave a compaction to Pi when the provider opted out, the session holds no native checkpoint, and `/openai-compress` did not start it; verify new scenarios in `scripts/e2e/pi/` cover `/compact` with instructions, threshold, overflow, a second provider, an existing checkpoint, and the command, and that each fails once against a package without the behaviour it guards.
- [x] 2.2 Document the setting, its limits, and its effect after `/openai-compress` in the README, and correct the statements that say Codex models always compact natively; verify the documented example loads and the new links resolve.

## 3. Integration

- [x] 3.1 Record a minor release decision for `@indexyz/pi-provider-sub2api`; verify `npm run release:gate -- --base origin/main --head HEAD` accepts the branch.
- [x] 3.2 Run the scoped checks in `docs/workflow.md` and `docs/pi/README.md`, "Verify"; verify formatting, lint, the package check, the load check, and the Pi end-to-end suite pass.

## Workflow follow-up

- Archive the change after verification, and extend the `native-compaction` purpose to say that a provider can opt out.
