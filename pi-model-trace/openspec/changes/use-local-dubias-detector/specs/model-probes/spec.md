# Spec Delta

## MODIFIED Requirements

### Requirement: Probe host selection

Probes SHALL use the running Pi host's registered providers, including session-only registrations, without invoking an executable or observing PI_MODEL_TRACE_BIN. The command SHALL accept the selected model, an explicit provider/model, or a unique available bare model ID. Invalid, ambiguous or absent targets SHALL produce a local error without inference.

#### Scenario: Pi is absent from PATH

- **WHEN** the user starts Pi by absolute path and runs /model-trace with a session-only provider selected
- **THEN** all three probes use that provider in the running Pi host

#### Scenario: Explicit executable

- **WHEN** PI_MODEL_TRACE_BIN names a different executable and the user requests a registered provider/model
- **THEN** the probes use that model without running the executable

#### Scenario: Resolve bare IDs

- **WHEN** a bare ID is unique, ambiguous or unknown
- **THEN** only the unique case starts a batch and the other cases explain the resolution failure

### Requirement: Probe settings and isolation

After Pi becomes idle, the command SHALL submit three independent concurrent requests with distinct randomized Dubias challenges to the selected target. Each request SHALL contain only its challenge as input, with no Pi system prompt, project context, history, other answers or tools provided by the extension. The selected model and effective thinking level including off supplied to Pi SHALL stay fixed across attempts; trusted provider or virtual routing may vary actual responders and effort.

#### Scenario: Explicit thinking off

- **WHEN** the current session uses thinking off while saved settings enable thinking
- **THEN** all probe requests retain thinking off even if the session level changes before a retry

#### Scenario: Existing conversation

- **WHEN** a trace is requested during a turn in a project with context files and tools
- **THEN** probes wait for idle and each gets only one challenge, without a persisted probe session

### Requirement: Bounded probe lifecycle

Only one batch SHALL run per extension instance. Each attempt SHALL stop at ten minutes or above one MiB of decoded text, thinking and tool arguments. Failed or truncated replies SHALL NOT be scored. Provider errors including HTTP errors SHALL be retried once with the same challenge, not completed invalid replies, local limits or cancellation. Session shutdown or abort of a supplied Pi signal SHALL cancel outstanding work and prevent retries and late reports.

#### Scenario: Failed output contains numbers

- **WHEN** a stream fails after returning a numeric sequence
- **THEN** only its successful retry can contribute to the ranking and exhausted failures appear in the report

#### Scenario: Limit exceeded

- **WHEN** a stream exceeds the time or output budget
- **THEN** the extension aborts that attempt and rejects all its output, including an otherwise valid prefix, without retrying it

#### Scenario: Session shutdown

- **WHEN** the session shuts down (including session replacement) or a supplied Pi signal aborts while probes are running
- **THEN** outstanding work is cancelled with no further retries or report

#### Scenario: Concurrent invocation

- **WHEN** a second invocation arrives while the first is waiting or running
- **THEN** Pi warns the user and no additional probes start

## ADDED Requirements

### Requirement: Local detector with no extra network activity

The extension SHALL generate challenges and score replies locally using the packaged Dubias detector and matching data. Only the selected Pi provider and its trusted routes may perform inference and necessary provider operations such as credential refresh. The extension and detector SHALL NOT contact other services, download data, check for updates, upload samples or send telemetry. Missing, corrupt or mismatched local data SHALL fail before inference without remote fallback.

#### Scenario: First and repeated runs offline

- **WHEN** only the local test inference endpoint is reachable and the detector cache is empty or stale
- **THEN** both runs score with the packaged data without attempting any other connection or updating the cache

#### Scenario: Invalid installation

- **WHEN** either packaged file is absent, corrupt or belongs to a different build
- **THEN** the command explains the local failure and makes no network requests

### Requirement: Evidence-based attribution

The report SHALL distinguish the requested target, reported response models when available and fingerprint prediction. It SHALL show sample diagnostics, sequence check when available, elapsed time, reported token and cost totals, SDK and data versions, and the closed-set limitation. Only calibrated full results SHALL show probabilities. The report SHALL distinguish the leading candidate's family from the family with the largest summed probability.

#### Scenario: Calibrated full ranking

- **WHEN** three valid replies yield calibrated results
- **THEN** the report shows the leading candidates, aggregates all candidate probabilities by family and shows within-family shares for nonzero totals

#### Scenario: Insufficient or uncalibrated evidence

- **WHEN** one or two valid replies yield a partial ranking or a full ranking lacks calibration
- **THEN** the report shows ranked scores and explains why no percentages are available

#### Scenario: No ranking

- **WHEN** no samples qualify or the sequence check rejects the samples
- **THEN** the report distinguishes unscorable from not_model outcomes without attributing a model or asserting fraud

### Requirement: Local progress and private reports

The command SHALL show transient per-probe progress and clear it on completion or failure. Each finished batch SHALL produce a locally rendered model-trace session entry readable via RPC, not a model-visible message. The extension SHALL NOT persist raw replies, thinking, credentials or raw provider errors, nor include these or its reports in later model context.

#### Scenario: Observable progress

- **WHEN** one probe streams while another has completed
- **THEN** the user can distinguish their states and see numeric progress against each requested count before the batch finishes

#### Scenario: Subsequent conversation

- **WHEN** the user inspects the session and sends another prompt after a trace
- **THEN** the report is visible in the terminal and RPC get_entries, absent from get_messages and absent from the next inference request

#### Scenario: Request routing limitations

- **WHEN** a ranking is available
- **THEN** the report warns that this is a reference-set match for these probes, not proof of the model or route serving normal conversation turns
