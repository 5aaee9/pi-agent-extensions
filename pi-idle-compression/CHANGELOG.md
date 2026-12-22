# Changelog

## 0.2.0

### Minor Changes

- Set idleMinutes to "cache" to compact when the model's prompt cache expires. Contexts under 20,000 tokens are now skipped; set minContextTokens to 0 to compact them as before.

## 0.1.4

### Patch Changes

- Verify compatibility with Pi 1.11.0.

## 0.1.3

### Patch Changes

- Avoid full session-branch scans and intermediate allocations on session start, idle timer firing, and settings resolution.

## 0.1.2

### Patch Changes

- Show the active countdown and the next idle period’s settings separately in /idle-compression when you disable idle compression or change its duration.

## 0.1.1

### Patch Changes

- Cancel idle compaction timers when native compaction starts, including failed or cancelled attempts, and document interaction with idle cache warming. Verify against Pi 1.5.0.

## 0.1.0

### Minor Changes

- First release: compact a session's context automatically after it has been idle (no new input) for a configurable time, 50 minutes by default, set globally, per provider, or per model in `settings.json` under `piIdleCompression`. `/idle-compression` shows the effective idle time and the time left.
