# Changelog

## 0.4.1

### Patch Changes

- Skip boundary and idle-input compaction when the session shuts down, restarts, or stops being idle while loading settings, guard concurrent idle-input events against re-entrant compaction, and avoid leaving a stale status indicator or notification after shutdown.

## 0.4.0

### Minor Changes

- Choose the model and thinking level that write compaction summaries with piAutocompact.summaryModel and piAutocompact.summaryThinkingLevel.

## 0.3.5

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.3.4

### Patch Changes

- Reduce hot-path overhead on turn boundaries and idle input by skipping context-usage scans when no threshold applies, reading user and project settings concurrently, and avoiding unnecessary allocations during compaction planning and limit resolution.

## 0.3.3

### Patch Changes

- Avoid retrying a failed summary in the same turn when another extension saves session metadata. The next turn can still retry.

## 0.3.2

### Patch Changes

- Automatic boundary summaries now send the session's reasoning effort and the model's output limit, matching a native compaction's request.
- A failed or aborted turn no longer sends a paid summary request; the next successful turn compacts instead.

## 0.3.1

### Patch Changes

- Preserve entries proposed by other extensions when automatic boundary compaction appends a summary. Verify against Pi 1.5.0.

## 0.3.0

### Minor Changes

- Add provider and global compaction caps (`providerLimits`, `globalLimit`, `/autocompact <value> --save-provider` / `--save-global`) and context-window percentages such as `80%` at every level. The effective threshold is the lowest of the model threshold, the caps, and the context window; `off` now also ignores the caps for the session.

## 0.2.0

### Minor Changes

- Save a model's compaction threshold with `/autocompact 300k --save` so later sessions reuse it. The value is stored in user settings under `piAutocompact.modelLimits`. Without `--save`, the threshold stays session-only.

## 0.1.43 - 2026-10-11

- Synchronize the package version with the provider packages for coordinated workspace releases.

## 0.1.42 - 2026-10-08

- Synchronize the package version with `@indexyz/pi-provider-sub2api` for coordinated workspace releases.

## 0.1.41 - 2026-10-08

- Add session-only per-model `/autocompact` thresholds and optional read-only global defaults.
- Compact at actionable session boundaries without aborting tool continuation or modifying model metadata.
