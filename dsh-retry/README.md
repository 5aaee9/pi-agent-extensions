# @indexyz/dsh-retry

Retry failed model requests inside the open turn for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (dsh) — including failures the built-in provider retry policy declines, such as `PI_AI_ERROR` — with configurable exponential backoff. A composer pill shows the retry happening right now and opens a history dialog with each failure's reason; **Settings → Retry** shows the session's retry overview and edits the policy.

## Install

This release supports dsh `>=0.4.0-rc.1 <0.5.0-0`.

```bash
dsh plugin --profile web add @indexyz/dsh-retry
```

From a checkout, build first, because a `link:` install reads the files on disk:

```bash
npm install
npm run build --workspace @indexyz/dsh-retry
dsh plugin --profile web add ./dsh-retry
```

Restart the Harness and refresh the page. To remove it, run `dsh plugin --profile web remove @indexyz/dsh-retry` and restart. Retry events already recorded in sessions stay readable by the host's own chat view.

## What it does

dsh's built-in `dsh-llm-retry` executor retries each provider's configured transient failure codes. This plugin runs after it on the same `agent/request-finish` seam and only acts when the built-in policy (or any earlier listener) declined:

- the attempt ended with an `error`, the failure code is in `retryableCodes`, and retries are enabled;
- the chain for this open step still has budget (`maxRetries`) and the planned wait fits `maxElapsedMs`;
- every retry is recorded with the existing durable `llm/retry` / `llm/retry-started` session events before and after its cancellable wait, so the host's chat view shows the retry rows too and the history survives reload, resume and fork.

Each retry is another billed provider request. Retrying a code like `PI_AI_ERROR` cannot repair a deterministic failure, so the default budget is finite and the delay grows exponentially to a cap.

### Backoff

For retry number `retry` (1-based) within one open step:

```
base  = min(initialDelayMs * multiplier^(retry - 1), maxDelayMs)
delay = min(base * (1 - jitterRatio + 2 * jitterRatio * random()), maxDelayMs)
```

where `random()` is a sample in [0, 1). A retry is not scheduled when `retry > maxRetries` or when `now - chainStart + delay > maxElapsedMs`. The chain resets when the step closes (success, failure, cancellation or a new turn).

### Policy configuration

Set fields in the `retry` bundle row's `config` (profile `cordis.patch.yml`) or edit them on the Settings page:

```yaml
- id: retry
  config:
    enabled: true
    maxRetries: 5
    maxElapsedMs: 120000
    initialDelayMs: 500
    multiplier: 2
    maxDelayMs: 10000
    jitterRatio: 0.1
    retryableCodes:
      - PI_AI_ERROR
      - RATE_LIMIT
      - SERVER
      - TIMEOUT
      - TRANSPORT
      - STREAM_CLOSED
```

| Field            | Default         | Meaning                                                                    |
| ---------------- | --------------- | -------------------------------------------------------------------------- |
| `enabled`        | `true`          | Master switch for this plugin's fallback retries.                          |
| `maxRetries`     | `5`             | Maximum fallback retries per open step (`0` disables the fallback).        |
| `maxElapsedMs`   | `120000`        | Longest total wait from the first scheduled retry of a chain.              |
| `initialDelayMs` | `500`           | Base wait before the first retry.                                          |
| `multiplier`     | `2`             | Growth factor per retry; at least 1.                                       |
| `maxDelayMs`     | `10000`         | Cap on one retry's wait; must be at least `initialDelayMs`.                |
| `jitterRatio`    | `0.1`           | Symmetric random spread around the base delay, in [0, 1].                  |
| `retryableCodes` | six codes above | Failure codes this plugin retries after the built-in policy declines them. |

All fields are `.volatile()` in the plugin's `Config`: the Settings page writes them through the host settings service guarded by revision, and the running plugin reads the new value on the next retry decision with no restart. Invalid configuration (for example `initialDelayMs > maxDelayMs`, a multiplier below 1, a non-negative-integer retry count, or an empty/duplicate code list) fails plugin load with a message naming the field.

## UI

### Composer pill

A compact pill sits in the composer's ambient row (`conversation.composer.dock`), styled with the host's own dock tokens:

| State                                         | Shows                     |
| --------------------------------------------- | ------------------------- |
| a retry is waiting out its delay or in flight | `Retrying 2/5` (spinning) |
| idle, but this session has retry history      | `Retried 2`               |
| no active retry and no history                | nothing                   |

Clicking opens the **Retry history** dialog anchored above the pill: newest retry first, each row with its retry number, failure code, failure message, scheduled delay and outcome (`Waiting 2s` with a live countdown, `Retrying`, `Succeeded`, `Failed`, `Cancelled`). Escape, an outside click, or clicking the pill again closes it. When the settings shell exposes its store, the dialog's **View all in Settings** entry closes it and opens the Retry section.

### Settings → Retry

The section (`settings.section`, plus its `settings.section.icon`) shows:

- **This session** — total retries, turns affected, the latest failure code and message, and a per-day bar chart of retries; an empty-state line when there are none;
- **Retry policy** — the row's editable fields (switch for `enabled`, numeric inputs for the bounds, a removable token list for `retryableCodes`), the same validation as plugin load, a read-only notice when the profile does not accept writes, a `settings/conflict` notice that reloads the fresh values, and an error boundary around the page.

The plugin reads the session's retry view from the `dshRetry` session projection, folded from durable session events; the Settings section reads the session retained by the main view.

## Development

Both halves are TypeScript; only their build targets differ. Run these from this package's directory.

```bash
npm run check          # typecheck, build both halves, then test
npm run build          # lib/ (Host, tsc) + client.js (browser half, tsdown)
npm run build:host     # Host half only
npm run build:client   # browser half only
```

| File                                    | Role                                                                                   |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| `index.ts`                              | Host entry: `name`, `inject`, volatile `Config`, `apply` wiring projection + recovery  |
| `src/shared/policy.ts`                  | Defaults, validation, delay math, policy key                                           |
| `src/host/recovery.ts`                  | `agent/request-finish` fallback listener, chain-from-log, durable records, cancel wait |
| `src/host/projection.ts`                | `dshRetry` projection and its wire view                                                |
| `src/shared/view.ts`                    | `RetryView` types and zod wire schema                                                  |
| `src/client/index.tsx`                  | Browser `apply`: dictionaries, pill, Settings section + icon                           |
| `src/client/pill.tsx`, `dialog.tsx`     | Composer pill and history dialog                                                       |
| `src/client/settings/*`                 | Settings overview and policy editor state                                              |
| `src/client/styles.ts`, `dictionary.ts` | Theme-token styles and en/zh strings                                                   |
| `test/*.test.ts`                        | Host-plane, projection, policy, settings-state, real-web-plane client tests            |
| `test/smoke-release.ts`                 | Packed-tarball check run by `npm run test:e2e -- --package @indexyz/dsh-retry`         |

## License

MIT
