# Proposal

## Why

In DSH a model-request failure such as `PI_AI_ERROR` (pi-ai's catch-all for unclassified
provider failures, including streams that end `pending`/`deferred`) is not in the built-in
provider retry policy's eligible codes, so the failed step ends the turn and the session
stops until the user resubmits. There is no user-facing watch over retries either: built-in
retries appear only as transient rows in the transcript, with no at-a-glance count and no
consolidated history of why requests were retried, and no place to inspect or change the
retry policy.

## What Changes

- New DSH package `@indexyz/dsh-retry` (directory `dsh-retry/`) with a Host half and a Web
  client half, modeled on `dsh-better-tps` (session projection + composer pill with dialog +
  Settings section) and `dsh-autocompact` (validated row `Config` editable from the UI).
- Host: after the built-in retry executor declines a failed request attempt, retry it in the
  same open turn when the failure code is in the configured eligible set (default includes
  `PI_AI_ERROR`, `RATE_LIMIT`, `SERVER`, `TIMEOUT`, `TRANSPORT`, `STREAM_CLOSED`).
- Bounded exponential backoff with symmetric jitter, configured in the bundle row `config`
  (`enabled`, `maxRetries`, `maxElapsedMs`, `initialDelayMs`, `multiplier`, `maxDelayMs`,
  `jitterRatio`, `retryableCodes`).
- Each scheduled retry and its start are written to the session log as the existing durable
  `llm/retry` / `llm/retry-started` records, so history survives reload, resume and fork and
  the built-in chat view shows the same retry rows.
- Web client follows the `dsh-better-tps` layout:
  - a compact pill in `conversation.composer.dock` shows the live retry count
    (`重试 2/5`) while a retry is scheduled or in flight, and a quiet total
    (`已重试 2`) once the session has retry history; clicking it opens a popover dialog
    listing each retry's reason, code, delay, time and outcome, newest first, with a
    "compare all" style link into the Settings page;
  - a **Retry** section in the Settings sidebar (`settings.section` + `settings.section.icon`,
    like `dsh-better-tps`'s "Model speed") shows the current session's retry history chart
    and floor, and an editable policy form that writes the bundle row's volatile fields
    through the Host settings service, guarded by revision.
- Both strings and appearance follow the host locale and theme; English and Chinese
  dictionaries.

## Capabilities

### New Capabilities

- `error-recovery`: Host-side retry of eligible failed model-request attempts within the open
  turn, with configurable exponential backoff budgets, durable retry records, and cancellation
  and disposal behavior.
- `retry-readout`: Session-scoped Web UI showing the current retry count in the composer dock
  and a history dialog of retry reasons derived from durable session records.
- `retry-settings`: Settings section that displays retry statistics for the current session
  and edits the persisted retry policy through the Host settings service.

### Modified Capabilities

(none)

## Impact

- New package `dsh-retry/` only; no existing package or shared root tooling changes.
- Runtime host peers: `@deepseek-ai/cordis`, `@deepseek-ai/dsh-agent`,
  `@deepseek-ai/dsh-llm`, `@deepseek-ai/dsh-llm-retry`, `@deepseek-ai/dsh-session`,
  `@deepseek-ai/dsh-session-projection`, `@deepseek-ai/dsh-schemastery`; runtime dependency
  `zod` for the projection schema (same as `dsh-better-tps`).
- Reads the existing durable `llm/retry` and `llm/retry-started` session events with the
  built-in normal-mode payload shape; no new session event types.
- Root `package.json` workspaces, `package-lock.json`, root `README.md` table and a release
  intent for `@indexyz/dsh-retry` are updated during implementation, after design approval.
- Behavior change for users who enable the plugin: each retry is another billed provider
  request, and codes outside the built-in eligible set (notably `PI_AI_ERROR`) can now be
  retried up to `maxRetries` within `maxElapsedMs`.
