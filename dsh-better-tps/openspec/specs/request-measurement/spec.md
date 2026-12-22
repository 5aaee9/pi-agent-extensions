# request-measurement Specification

## Purpose

Define how one model request is timed and counted: time to first token, live and settled speed, stalls, bursts and calibration.

## Requirements

### Requirement: One measurement per model request

The system SHALL measure each model request of a session separately. A request SHALL start at the latest of its step start, the settlement of a failed attempt in that step, the start of a retry, and the end of a compaction in that step. It SHALL end at the last record of its stream. Model calls outside the session's steps SHALL NOT be measured.

#### Scenario: Automatic retry

- **WHEN** an attempt fails after 5 s, a retry starts after a 2 s wait, and its first token arrives 0.8 s later
- **THEN** TTFT is 0.8 s

#### Scenario: Title generation

- **WHEN** DSH calls a model to name the session
- **THEN** no measurement is created

### Requirement: Host timestamps are the time source

Durations SHALL come from the timestamps the Host records for each stream chunk. While a request is in flight, the time since the last chunk SHALL be advanced with the browser's monotonic clock. A negative interval SHALL count as zero.

#### Scenario: Browser clock differs from the Host

- **WHEN** the browser's wall clock is 10 minutes ahead of the Host's
- **THEN** live TPS and TTFT are unaffected

### Requirement: Time to first token

TTFT SHALL run from the request start to the first non-empty text, reasoning or tool-argument fragment. If that fragment is reasoning whose block start was reported, TTFT SHALL end at the block start. A reasoning block without fragments SHALL NOT end it.

#### Scenario: Visible reasoning

- **WHEN** a reasoning block starts at 1.1 s and its first fragment arrives at 1.3 s
- **THEN** TTFT is 1.1 s

#### Scenario: Hidden reasoning

- **WHEN** a reasoning block opens at 0.5 s and closes at 8.0 s without fragments, and text starts at 8.2 s
- **THEN** TTFT is 8.2 s

### Requirement: Thinking time and output time

Thinking time SHALL be the total duration of the request's reasoning blocks, silence included. A block without a reported end SHALL close at the next text or tool fragment, or at the end of the request. Output time SHALL be the sum of the gaps between consecutive text or tool fragments of one output phase that are shorter than 500 ms.

#### Scenario: Silence between reasoning summaries

- **WHEN** a reasoning block lasts 11 s and its fragments are 4 s apart
- **THEN** thinking time is 11 s

#### Scenario: Stall in the answer

- **WHEN** text streams for 3 s, pauses for 1.2 s and streams for 2 s
- **THEN** output time is 5 s

### Requirement: Live TPS while output streams

During an output phase, live TPS SHALL be calibrated tokens divided by counted time over the last 5 s of counted time. A fragment's tokens belong to the gap before it, prorated at the window edge. The gap before a phase's first fragment, stalls, and the 300 ms after a phase starts or a stall ends SHALL NOT count. Live TPS SHALL be unavailable below 1.5 s of counted time.

#### Scenario: Buffered text at the start

- **WHEN** the first 200 tokens arrive within 100 ms and 10 tokens then arrive every 100 ms
- **THEN** live TPS first appears about 1.8 s after the first fragment and reads about 100 tokens per second

#### Scenario: Pause

- **WHEN** output at 60 tokens per second pauses for 2 s and resumes at the same speed
- **THEN** live TPS stays about 60 tokens per second and does not drop toward zero

### Requirement: Live TPS while thinking streams

While a reasoning block that has produced fragments is open, live TPS SHALL be the calibrated thinking tokens divided by the thinking time so far. It SHALL be unavailable below 1.5 s of thinking time and for a block without fragments.

#### Scenario: Reasoning summaries

- **WHEN** a reasoning block has been open for 4 s and its fragments amount to 640 calibrated tokens
- **THEN** live TPS is 160 tokens per second

#### Scenario: Hidden reasoning

- **WHEN** a reasoning block is open without fragments
- **THEN** live TPS is unavailable

### Requirement: Settled TPS with thinking

When a request had a reasoning block, its settled TPS SHALL be the provider-reported output tokens, reasoning included, divided by thinking time plus output time. A total under 1 s SHALL yield no TPS.

#### Scenario: Hidden reasoning

- **WHEN** usage reports 1200 output tokens, a hidden reasoning block lasted 20 s and output time is 3 s
- **THEN** settled TPS is about 52

### Requirement: Settled TPS without thinking

When a request had no reasoning block, its settled TPS SHALL use only counted output, by the live rules applied to the whole request. Tokens SHALL be the reported output minus reported reasoning, scaled by the counted share of the estimated tokens. Counted time under 1 s SHALL yield no TPS.

#### Scenario: Reasoning reported but never streamed

- **WHEN** usage reports 1210 output tokens of which 900 are reasoning, no reasoning block was seen, and 10 estimated tokens arrive every 100 ms from 0 s to 3.0 s
- **THEN** settled TPS is 100, not about 400

#### Scenario: Short tool call

- **WHEN** a request without reasoning streams for 0.4 s
- **THEN** it has no settled TPS

### Requirement: Missing or inconsistent usage

Without a positive reported output count, settled figures SHALL use the calibrated estimate and SHALL NOT update calibration. Reported reasoning SHALL be capped at the reported output, and negative or non-finite counts SHALL be treated as absent.

#### Scenario: Provider reports no usage

- **WHEN** a request finishes without usage after streaming an estimated 500 tokens over 5 s of counted time
- **THEN** settled TPS is about 100

### Requirement: Burst detection

A completed request SHALL be a burst when fewer than 5 arrival batches carried at least 50 output tokens, when one 100 ms window outside the opening 300 ms of an output phase carried at least half of the output of a stream of at least 50 tokens longer than 1 s, or when its TPS exceeds 10 000. Fragments at most 1 ms apart SHALL form one batch. Reasoning fragments SHALL NOT be burst evidence.

#### Scenario: Reply in one piece

- **WHEN** a 900-token reply arrives in 3 fragments
- **THEN** the request is a burst

#### Scenario: Short reply

- **WHEN** a 12-token reply arrives in 3 fragments
- **THEN** the request is not a burst and has no TPS

#### Scenario: Fast genuine stream

- **WHEN** 400 fragments arrive about 3 ms apart
- **THEN** the request is not a burst

### Requirement: Burst throughput

A burst request SHALL have no TPS. It SHALL report throughput instead: output tokens divided by the time from request start to end.

#### Scenario: Proxy buffers the reply

- **WHEN** a 900-token reply arrives in one piece 4 s after the request
- **THEN** its throughput is 225 tokens per second

### Requirement: Estimates do not depend on fragment size

Token estimates SHALL be the same for the same text regardless of how it is split into fragments, for runs of up to 512 word or separator characters. A later fragment MAY lower the running total; such a correction SHALL NOT count as arriving tokens.

#### Scenario: Different splits

- **WHEN** the same Chinese and English text streams one character at a time and in 200-character fragments
- **THEN** both totals are equal

### Requirement: Calibration within the session

The system SHALL keep an output ratio and a thinking ratio per model within the session and multiply live estimates by them. Only a completed, non-burst request with reported usage SHALL update them, and only from more than 50 estimated tokens. Samples SHALL be limited to 0.25–4 for output and 0.25–100 for thinking; the first sets the ratio and later ones carry weight 0.3.

#### Scenario: Second request of a model

- **WHEN** a model's first request reported 1000 tokens for an estimate of 800
- **THEN** the next request's live estimates are multiplied by 1.25

### Requirement: Calibration samples

With a reasoning count, reasoning and visible output SHALL be sampled separately. Without one, the reported output divided by everything estimated SHALL be the sample for each kind that streamed; it SHALL be discarded when it exceeds 2 or when a reasoning block produced no fragments, because the count then includes tokens that were never streamed.

#### Scenario: Full reasoning text without a count

- **WHEN** usage reports 900 output tokens without a reasoning count, after 500 estimated thinking and 250 estimated output tokens
- **THEN** both samples are 1.2

#### Scenario: Hidden reasoning without a count

- **WHEN** usage reports 1500 output tokens without a reasoning count, a reasoning block produced no fragments and the answer was estimated at 300 tokens
- **THEN** no ratio changes

### Requirement: Thinking and visible output counts

A request's thinking tokens SHALL be the reported reasoning count when positive, otherwise the calibrated estimate of streamed reasoning capped at the reported output, otherwise absent. Its visible output tokens SHALL be the output tokens minus the thinking tokens.

#### Scenario: Streamed reasoning without a count

- **WHEN** usage reports 900 output tokens without a reasoning count and the streamed reasoning is estimated at 500 calibrated tokens
- **THEN** the request has 500 thinking and 400 visible output tokens
