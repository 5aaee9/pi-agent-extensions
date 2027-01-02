# Tasks

## 1. Scaffold package

- [x] 1.1 Create `dsh-retry/` with `package.json` (`@indexyz/dsh-retry`, `dsh.bundle.patch`, `dsh.client`, scripts, peers, devDeps, `release.smoke`), `cordis.patch.yml`, `tsconfig.json`, `tsconfig.build.json`, `tsdown.config.ts`, `vitest.config.ts`, `LICENSE`, `CHANGELOG.md`; add the workspace to root `package.json` and splice the workspace link entries into `package-lock.json`; verify `npm run typecheck --workspace @indexyz/dsh-retry` and `npm run build --workspace @indexyz/dsh-retry` succeed
- [x] 1.2 Write `README.md` (purpose, install, config table such as UI) and record the release intent in `.changeset/add-dsh-retry.md`; `npx oxfmt --check dsh-retry .changeset` passes

## 2. Host policy and recovery

- [x] 2.1 Implement `src/shared/policy.ts` (defaults, validation, delay with multiplier/jitter/cap, elapsed check, policy key) and unit tests for delay growth, jitter bounds, cap, Config schema bounds, and invalid-config messages; `test/policy.test.ts` passes (8 tests)
- [x] 2.2 Implement `src/host/recovery.ts`: `agent/request-finish` listener that delegates to `next()` first, retries eligible `error` failures with budget and elapsed limits, appends durable `llm/retry` before a cancellable wait and `llm/retry-started` after, derives chain state from the durable projection (so success/failure/cancel close the chain); host-plane tests through the pinned runtime for truncated-stream retry, `PI_AI_ERROR` retry, ineligible-code end, built-in-wins, maxRetries exhaustion, exponential delays, elapsed budget, user cancellation, live volatile write, and plugin disposal (`test/recovery.test.ts`, 10 tests)
- [x] 2.3 Wire `index.ts` (`name`, `inject`, volatile `Config`, `apply` validating initial values via `resolvePolicy` then registering projection and recovery); `test/policy.test.ts` covers schema rejection

## 3. Session projection and shared view

- [x] 3.1 Implement `src/shared/view.ts` + `src/shared/projection-key.ts` (`RetryView`, per-entry outcome, totals/byDay/lastFailure, zod wire schema) and `src/host/projection.ts` folding `llm/retry`, `llm/retry-started`, `assistant/message`, `step/start`, `step/end`, `turn/end`; projection tests for live count, started state, success/fail/cancel classification, settle-once, malformed events, totals/byDay/lastFailure, and unchanged-reference for unrelated events (`test/projection.test.ts`, 7 tests)
- [x] 3.2 Register the projection in `index.ts` and read chain state from its handle in recovery; projection tests pass

## 4. Client pill and history dialog

- [x] 4.1 Implement `src/client/contracts.ts`, `dictionary.ts` (en/zh), `format.ts`, `styles.ts`, `boundary.tsx`, `services.ts`; typecheck passes
- [x] 4.2 Implement `pill.tsx` and `dialog.tsx` registered on `conversation.composer.dock`: active count, idle total, hidden with no history, click-toggle dialog with newest-first rows, countdown, Escape/outside close, settings link when a settings shell store is reachable; real web-plane tests (`test/client-pill.test.ts`, 4 tests) cover the visible states, dialog rows, closing, countdown, settings link, and no-pill session
- [x] 4.3 `effectiveSettingsLink()` in `src/client/services.ts` checks the settings shell store capability and returns `undefined` otherwise; the dialog omits the link when absent; real-plane settings-link click was verified

## 5. Settings page

- [x] 5.1 Implement `src/client/settings/state.ts`, `overview.tsx`, `page.tsx`: session overview (total, turns, last failure, per-day bars, empty state) and policy editor (load via `remote:settings`, validation, save changed volatile fields with revision, pending state, conflict re-read, read-only notice when `writable === false`); tests: real web-plane edit/persist/invalid-block/conflict/empty (`test/client-settings.test.ts`, 4 tests) plus pure state and formatting tests (`test/settings-state.test.ts`, 8 tests); the read-only branch is implemented and gated on the host's `writable` flag, but the pinned host always reports `writable: true`, so a real read-only profile was not exercised
- [x] 5.2 Register `settings.section` and `settings.section.icon` in `index.tsx`; real-plane tests confirm the "Retry" section appears in the host Settings sheet and renders through the page crash boundary wrapper

## 6. Packaging, release metadata, and end-to-end verification

- [x] 6.1 Update root `README.md` package tables and the package README to match the final config/UI; `npx oxfmt --check dsh-retry .changeset` and `npx oxlint --deny-warnings dsh-retry` pass (0 warnings, 0 errors)
- [x] 6.2 Implement `test/smoke-release.ts`; `npm run check --workspace @indexyz/dsh-retry` passes (typecheck, host+client build, 6 files / 41 tests). The root `npm run test:e2e -- --package @indexyz/dsh-retry` wrapper fails on this Windows host with `spawn npm ENOENT` (the same failure reproduces for the existing `@indexyz/dsh-better-tps`, a shared root-tooling issue not touched here); the equivalent steps were run by hand: `npm pack`, isolated `npm install --omit=peer --legacy-peer-deps` of the tarball, and `node test/smoke-release.ts <installed-dir>` passed against the real `dsh web`
- [x] 6.3 Record the release decision in `.changeset/add-dsh-retry.md` (`minor`), and archive the OpenSpec change

## Workflow follow-up

- Publish with the first-release flow (`docs/releases/first-release.md`) only after the owner's explicit confirmation; push to a release branch is not part of this change.
