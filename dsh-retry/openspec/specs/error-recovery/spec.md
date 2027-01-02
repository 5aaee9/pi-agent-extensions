# error-recovery Specification

## Purpose

Retry eligible failed model-request attempts inside the still-open agent turn when the built-in
executor declines them, bounded by a configurable exponential backoff policy, and record each
retry as a durable session event.

## Requirements

### Requirement: Fallback retry of eligible failures

The Host SHALL observe each finished model-request attempt after the built-in retry executor has
had the opportunity to handle it, and when the attempt ended with an `error` or `aborted` finish
whose failure code is in the configured eligible set, it SHALL request a retry of the same step
in the same open turn.

#### Scenario: PI_AI_ERROR is retried by default

- **WHEN** a model request fails with failure code `PI_AI_ERROR`, no earlier listener retried it, and the default policy is enabled with budget left
- **THEN** the Host schedules a retry and the agent loop re-sends the same step instead of ending the turn with an error

#### Scenario: Built-in decision wins

- **WHEN** the provider's built-in retry policy or another listener has already decided to retry the failed attempt
- **THEN** the plugin does not schedule a second, overlapping retry for that attempt

#### Scenario: Ineligible code ends the turn

- **WHEN** a request fails with a code not present in `retryableCodes` (for example `AUTH` or `INVALID_REQUEST`)
- **THEN** the plugin delegates without scheduling a retry and the turn ends with the original failure

#### Scenario: Successful attempt is untouched

- **WHEN** an attempt finishes with `stop`, `tool-calls` or `max-tokens`
- **THEN** the plugin returns the downstream decision unchanged

### Requirement: Configurable exponential backoff

The Host SHALL compute each local retry delay as
`min(initialDelayMs * multiplier^(retry-1), maxDelayMs)` with symmetric jitter of
`±jitterRatio`, clamped to `maxDelayMs`, and SHALL stop scheduling retries once the retry count
reaches `maxRetries` or the cumulative time since the first retry in the current retry chain
reaches `maxElapsedMs`.

#### Scenario: Delays grow exponentially and are capped

- **WHEN** retries 1, 2 and 3 are scheduled with `initialDelayMs = 500`, `multiplier = 2`, `maxDelayMs = 3000` and `jitterRatio = 0`
- **THEN** the scheduled delays are 500 ms, 1000 ms and 2000 ms, and a fourth would be clamped to 3000 ms

#### Scenario: Jitter stays within the configured band

- **WHEN** `jitterRatio = 0.2` and the random sample is 1
- **THEN** the delay is at most `min(base * 1.2, maxDelayMs)` and at least `base * 0.8`

#### Scenario: Retry budget exhausted

- **WHEN** the session already has `maxRetries` retries in the current chain for the same failure code set and the next attempt fails again
- **THEN** the plugin delegates and the turn ends with that failure

#### Scenario: Elapsed time exhausted

- **WHEN** the time from the first scheduled retry in the current chain to the next candidate retry would exceed `maxElapsedMs`
- **THEN** the plugin delegates instead of scheduling another retry

#### Scenario: Chain resets after progress

- **WHEN** a retry starts and the request then succeeds, or the step closes without a retry
- **THEN** the next failure starts a fresh retry chain with count 1 and a fresh elapsed window

#### Scenario: Zero retries disables the plugin's retry

- **WHEN** `maxRetries` is 0 or `enabled` is false
- **THEN** the plugin never schedules a retry and only the built-in executor's own behavior applies

### Requirement: Durable retry records

For every scheduled retry the Host SHALL append an `llm/retry` event to the session log before
starting the wait, and an `llm/retry-started` event after the wait completes and immediately
before the resent request, using the built-in normal-mode payload shape (a `retryId` shared by
one chain, `turn`, `step`, `provider`, `mode`, `policyKey`, `retry`, `maxRetries`, `delayMs`,
and the `failure` with its code and message).

#### Scenario: Scheduled retry is recorded before the wait

- **WHEN** a retry with a 1000 ms delay is scheduled
- **THEN** the `llm/retry` event exists in the session log before the timer starts, carrying the retry number, the `maxRetries` bound, the chosen `delayMs`, and the failure `code` and `message`

#### Scenario: Retry start is recorded

- **WHEN** the scheduled wait completes and the loop re-sends the request
- **THEN** an `llm/retry-started` event with the same `retryId`, `turn`, `step` and `retry` number exists in the log before the next `assistant/attempt`

#### Scenario: Failure message is preserved for the UI

- **WHEN** the failure carries a message such as `pi-ai stream for model "x" ended pending`
- **THEN** the stored `llm/retry` payload contains that message and its code unchanged

### Requirement: Cancellation and disposal

The Host SHALL make each retry wait cancellable by the turn's abort signal and by plugin
disposal, and SHALL NOT write a retry-start record or resend a request after cancellation or
after the plugin is unloaded.

#### Scenario: User stops the turn while waiting

- **WHEN** the turn's abort signal fires during a scheduled retry wait
- **THEN** the wait ends without writing `llm/retry-started`, the retry decision is withdrawn, and the turn ends cancelled

#### Scenario: Plugin unloads during a wait

- **WHEN** the plugin is disposed while a retry wait is pending
- **THEN** the wait is aborted and no further request is sent by this plugin

#### Scenario: Failed retry reschedules only within budget

- **WHEN** the resent request fails again with an eligible code and the budget still allows another retry
- **THEN** another retry with the next retry number and a longer delay is scheduled

### Requirement: Safe configuration

The Host SHALL validate its row configuration when the plugin loads: `initialDelayMs` and
`maxDelayMs` must be positive and `initialDelayMs <= maxDelayMs`, `multiplier` must be at least
1, `jitterRatio` in [0, 1], `maxRetries` a non-negative safe integer, `maxElapsedMs` positive,
and `retryableCodes` a non-empty list of non-empty unique strings; invalid configuration fails
plugin load with a message naming the field.

#### Scenario: Invalid backoff bounds rejected

- **WHEN** the configuration has `initialDelayMs = 5000` and `maxDelayMs = 1000`
- **THEN** plugin load fails with an error naming the offending field

#### Scenario: Empty eligible set rejected

- **WHEN** `retryableCodes` is an empty array
- **THEN** plugin load fails

#### Scenario: Live policy edits apply to the next retry

- **WHEN** `maxRetries`, `initialDelayMs`, `maxDelayMs`, `maxElapsedMs`, `jitterRatio`, `enabled` or `retryableCodes` is changed through the Host settings service
- **THEN** the next retry decision uses the new values without restarting the Host

#### Scenario: Default policy includes PI_AI_ERROR

- **WHEN** the row sets no configuration
- **THEN** `enabled` is true, `maxRetries` is 5, `initialDelayMs` is 500, `maxDelayMs` is 10000, `jitterRatio` is 0.1, `maxElapsedMs` is 120000, `multiplier` is 2, and `PI_AI_ERROR` is among `retryableCodes`
