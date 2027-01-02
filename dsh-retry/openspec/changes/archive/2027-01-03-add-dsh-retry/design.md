# Design

## Context

See `proposal.md` — Why. Facts taken from the pinned host packages (`0.4.0-rc.2`):

- `@deepseek-ai/dsh-llm-retry` owns the provider-policy retry on the `agent/request-finish`
  waterfall. It handles `reason.kind === 'error' | 'aborted'`, consults the provider's
  `ResolvedRetryPolicy` (`mode: 'normal' | 'always'`), appends `llm/retry` before a cancellable
  wait, appends `llm/retry-started` after the wait, and returns `{ kind: 'retry' }`. Its
  eligible codes for normal mode come from the provider; `PI_AI_ERROR` is not in
  `RETRY_CODE_CHOICES` and not in the default set, so such failures fall through as `undefined`.
- The agent loop (`dsh-agent-loop/src/agent.ts`) awaits that waterfall after every finished
  attempt, calls `next()` through the chain, and on `{ kind: 'retry' }` settles the failed
  attempt and loops the same step. Waterfall runs outermost-first; an unhandled tail resolves
  `undefined`. Returning `{ kind: 'retry' }` from a listener that runs after the built-in one is
  therefore the supported, non-invasive seam.
- `dsh-session` already lists `llm/retry` and `llm/retry-started` in `KNOWN_SESSION_EVENT_TYPES`,
  and `dsh-client-ui-chat` renders them through `retry.ts` / `ModelRetryItem` (countdown, failure
  code and message). Reusing those two event types means no new session event vocabulary and no
  log-compatibility risk.
- On the client, `dsh-client-ui-chat` projects retry chains via `dsh-api-session-controller`'s
  `SessionEventSource` (docks receive `useProjection` for host projections; direct event folding
  happens in the client library). `dsh-better-tps` shows the working slot recipe:
  `conversation.composer.dock` with an anchored `popover`-less `position: fixed` panel,
  `settings.section` + `settings.section.icon`, and the `ctx.slots.entries("sidebar.settings")`
  → `openSection` lookup for deep-linking.
- `dsh-autocompact` shows the working config recipe: `z.object({...}).volatile()` fields written
  through `remote:settings` (`describe` / `mutate` / `update`) guarded by revision.

## Goals / Non-Goals

**Goals:**

- Retry `PI_AI_ERROR` (and a configurable set of other codes) after the built-in executor
  declines, inside the same turn, with bounded exponential backoff and jitter.
- Durable, replayable retry history using the existing `llm/retry` / `llm/retry-started` events.
- A composer pill (live count / quiet total) opening a history dialog, and a Settings section
  showing session retry statistics plus a validated, persisted policy editor.

**Non-Goals:**

- Replacing or reconfiguring the built-in per-provider retry policies (`dsh-llm-retry` stays the
  first line; this plugin is the fallback after it).
- Retrying tool failures, compaction failures or direct `ctx.llm.stream()` consumers.
- A new session event type, a new main panel tab, or an iframe/HTML page.
- Per-model or per-session policy overrides in this change.

## Decisions

### D1. Host seam: later `agent/request-finish` listener that delegates first

The plugin registers `ctx.on('agent/request-finish', handler)` and always awaits `next()`.
If the downstream result is `{ kind: 'retry' }`, it returns that decision untouched (built-in
first line preserved, no double counting). Otherwise it evaluates its own policy against
`payload.reason.failure` (`error` only; `aborted` with a user signal is never retried, and
`ABORTED` is not in the default code set) and either returns `{ kind: 'retry' }` after its own
wait, or `undefined`.
_Alternative:_ wrap `ctx.llm.stream()` — rejected: the loop already handles durable retry
records, and raw-stream wrapping would duplicate chunk handling and lose the loop's attempt
settlement.

### D2. Reuse `llm/retry` and `llm/retry-started` in normal-mode shape

Each scheduled retry appends `llm/retry` with `{ retryId, turn, step, provider, mode: 'normal',
policyKey, retry, maxRetries, delayMs, failure }`. `provider` is `payload.config.provider` (the
attempt's `LlmCallConfig`), `maxRetries` is the effective configured bound, and `retryId` is
minted per retry chain (first retry) and reused for subsequent retries in the chain, mirroring
the built-in executor. `policyKey` identifies this plugin's policy values so a chain does not
mix budgets after a live edit.
_Why:_ the built-in chat UI and persistence already understand these records; the Retry page
and dialog derive everything from the session log, so reload/resume/fork work with no extra
storage.

### D3. Retry-chain state and budgets

The chain is the contiguous run of retries for one `(session, turn, step)` that does not cross
a successful `assistant/message` for the step, a `step/end`, or a `turn/end`. State kept per
chain: `retry` count (next = previous + 1), `startedAt` (time of the first scheduled retry),
and `retryId`. `maxRetries` bounds the count; `maxElapsedMs` is checked as
`now - startedAt + plannedDelay > maxElapsedMs` → delegate. Delay:
`base = min(initialDelayMs * multiplier^(retry-1), maxDelayMs)`;
`delay = min(base * (1 - jitterRatio + 2*jitterRatio*random()), maxDelayMs)`.
`random` is injectable for tests (`random?: () => number` on an internals parameter, same
pattern as `dsh-llm-retry`). Chain state is rebuilt from the projection when absent (e.g. after
plugin reload mid-session).

### D4. Configuration and live edits

Schemastery `Config` row: `enabled` (default true), `maxRetries` (5), `maxElapsedMs` (120000),
`initialDelayMs` (500), `multiplier` (2), `maxDelayMs` (10000), `jitterRatio` (0.1),
`retryableCodes` (default `['PI_AI_ERROR','RATE_LIMIT','SERVER','TIMEOUT','TRANSPORT','STREAM_CLOSED']`).
All fields `.volatile()` so the Settings form writes them through `remote:settings` and the
running plugin sees them without restart (autocompact pattern; `liveValue()` helper). Extra
cross-field validation (initial <= max, bounds, unique non-empty codes) runs at load and on
save on the client before write.

### D5. Projection shape for the client

Host projection key `dshRetry`, `stateVersion: 1`, `wire.view`:

```ts
interface RetryView {
  active: { retry: number; maxRetries: number; turn: number; step: number } | null;
  entries: Array<{
    retryId: string;
    turn: number;
    step: number;
    provider: string;
    retry: number;
    maxRetries: number;
    delayMs: number;
    time: number;
    code: string;
    message: string;
    state: "scheduled" | "started" | "succeeded" | "failed" | "cancelled";
  }>;
  totals: { retries: number; turns: number; byDay: Record<string, number> };
  lastFailure: { code: string; message: string; time: number } | null;
}
```

Fold rules: `llm/retry` → append entry `scheduled`, set active; `llm/retry-started` → set that
retryId `started`; `assistant/message` for the open step → mark latest entry `succeeded`, active
= null; `turn/end` with `error` → latest entry `failed`; `turn/end` with `aborted`/other or
`step/end` without a message → `cancelled`/`succeeded` respectively. Unknown or malformed
events are ignored without throwing (`dsh-better-tps` pattern). Wire schema uses `zod` (already
a runtime dependency of the reference package).

### D6. Client surface layout (follows `dsh-better-tps`)

- Entry `src/client/index.tsx`: `inject = ['connection', 'locale', 'sessions', 'slots']`,
  `apply` registers locale (`NS = 'retry'`), dock pill, Settings section, Settings icon.
- **Pill** (`conversation.composer.dock`, `id: 'retry'`, `order: 20` after DSH's activity/usage
  at 0/1 and comparable to autocompact's 10): a `<button class="retry-pill">` like
  `better-tps-pill`: transparent, tertiary label color, `--dsw-radius-sm`, icon + text,
  `font-variant-numeric: tabular-nums`.
  - Active: spinning retry glyph (reduced-motion respected) + `重试 2/5` / `Retry 2/5`.
  - Idle with history: static retry glyph + `已重试 2` / `Retried 2`.
  - No history and not active: renders `null`.
- **Dialog** (`retry-dialog.tsx`): anchored above the pill like `better-tps-dialog` (`position:
fixed; bottom: calc(anchor(top) + 8px); left: anchor(left)`, `@position-try` fallback to the
  right edge), width `min(420px, 100vw - 24px)`, `max-height: calc(100dvh - 80px)`, overflow-y
  auto, `--dsw-specific-menu` surface, header with title "重试记录 / Retry history", total count,
  rows newest-first. Each row: `#2 · PI_AI_ERROR · 10:42:07`, message line (truncated to 2 lines,
  title attr for full text), delay chip `延迟 1.0s` / `Delay 1.0s`, state chip (等待中 with live
  `2.4s` countdown / 重试中 / 成功 / 失败 / 已取消). Footer link "在设置中查看全部 →" / "View
  all in Settings →" shown only when `settingsLink()` resolves; clicking closes the dialog and
  opens Settings → Retry.
  Uses the host's dialog patterns: `role="dialog"`, `aria-modal` not required for popover,
  Escape and outside pointerdown close, focus returns to pill.
- **Settings page** (`settings/page.tsx` registered on `settings.section`, `id: 'retry'`,
  `order: 16` after `better-tps` at 15, `label: () => t('pageTitle')`, plus
  `settings.section.icon` with `id: 'retry'`): page title "重试策略 / Retry", short intro, then
  a two-part layout mirroring `better-tps/page.tsx`: a card of stat tiles for the current
  session (total retries, turns affected, last failure code + message, per-day bars) and a
  policy `form` card with one row per field: labeled numeric inputs (`maxRetries`,
  `maxElapsedMs` shown in seconds with ms suffix, `initialDelayMs` ms, `multiplier` ×,
  `maxDelayMs` ms, `jitterRatio` % shown as ratio), a `role="switch"` checkbox for `enabled`, and
  a comma-separated token input with removable chips for `retryableCodes`. Save bar appears when
  dirty; per-field validation messages; read-only banner when `writable: false`; conflict notice
  with re-read.
- **Styles**: `styles.ts` exporting template strings, `--dsw-alias-*` tokens only (with the same
  `--dsw-radius-*` / `--dsw-specific-menu` usage as `dsh-better-tps`), `@media (prefers-reduced-
motion: reduce)` disables the pill spin; responsive: dialog and settings grid collapse to one
  column below 600px.
- **Copy**: `dictionary.ts` with `en` and `zh` keyed tables (like `dsh-better-tps`), all
  visible strings through `t()`.

### D7. Error isolation

A small `boundary.tsx` error boundary wraps the pill (renders `null` on crash) and the Settings
page (renders the failure message in place), matching `dsh-autocompact`.

### D8. Package layout

```
dsh-retry/
  index.ts                thin host entry: export name, inject, Config; apply() wires projection + policy
  policy.ts               pure policy: defaults, validation, delay math, key
  src/host/recovery.ts    request-finish listener, chain state, durable append, cancellable wait
  src/host/projection.ts  dshRetry projection definition
  src/shared.ts           RetryView and wire schema types
  src/client/index.tsx    apply + slot registrations
  src/client/contracts.ts inject/context/slot prop types
  src/client/dictionary.ts en/zh strings
  src/client/format.ts    ms/seconds/relative-time formatting
  src/client/styles.ts    token CSS strings
  src/client/boundary.tsx error boundary
  src/client/pill.tsx     composer pill
  src/client/dialog.tsx   history dialog
  src/client/settings-link.ts  openSection lookup (copied pattern)
  src/client/settings/page.tsx, fields.tsx, state.ts
  cordis.patch.yml        insert id: retry, name: "@indexyz/dsh-retry"
  package.json, tsconfig*.json, tsdown.config.ts, vitest.config.ts, README.md, CHANGELOG.md, LICENSE
  test/*.test.ts          host-plane, projection, client plane, smoke-release
  openspec/               this change
```

## Risks / Trade-offs

- [Double retry with built-in policies] → the plugin delegates first and never counts or retries
  when `next()` already returns `{ kind: 'retry' }`; test asserts one retry per failed attempt.
- [Retry storm on a permanent `PI_AI_ERROR`] → bounded by `maxRetries` and `maxElapsedMs`, and
  the delay grows exponentially to `maxDelayMs`; both default finite. Each retry bills a request;
  documented in README.
- [Plugin reload mid-chain loses in-memory chain state] → chain state is reconstructed from the
  projection's latest entries for the open step, so budgets continue rather than resetting.
- [Live policy edit mid-session] → `policyKey` changes, a new chain starts; safest for budgets.
- [Dialog countdown vs. clock skew] → deadlines anchored to browser `Date.now()` when an entry is
  first rendered as scheduled, same approach as the built-in `ModelRetryItem`.
- [Client cannot import host client packages] → all client types declared locally in
  `contracts.ts`; a crash is contained by the boundary.

## Migration Plan

New package; no migration. Rollback: remove the bundle row or disable the plugin; durable
`llm/retry` records remain ordinary built-in events readable by the host UI.

## Open Questions

None that change the specs. Field display units in the Settings form (s vs ms) can be tuned
during implementation without changing behavior.
