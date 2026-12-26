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

Thinking time SHALL be the total duration of the request's reasoning blocks, silence included. A block without a reported end SHALL close at the next text or tool fragment, or at the end of the request. Output time SHALL be the sum of the gaps between consecutive text or tool fragments of one output phase that are shorter than 500 ms. Consecutive gaps of 500 ms or more SHALL count as one stall event with their combined time.

#### Scenario: Silence between reasoning summaries

- **WHEN** a reasoning block lasts 11 s and its fragments are 4 s apart
- **THEN** thinking time is 11 s

#### Scenario: Stall in the answer

- **WHEN** text streams for 3 s, pauses for 1.2 s and streams for 2 s
- **THEN** output time is 5 s and there is one stall of 1.2 s

#### Scenario: Consecutive paused fragments

- **WHEN** two consecutive gaps in one output phase are each at least 500 ms
- **THEN** they form one stall event whose stalled time is the sum of both gaps

### Requirement: Live TPS while output streams

Live TPS SHALL divide timed estimated tokens by elapsed time since the selected timing origin within the trailing 5 s, silence included. It SHALL require the output arrival evidence before appearing; burst guards SHALL use cumulative arrival estimates over the observed span, not the trailing window. It SHALL be absent during open hidden thinking and SHALL NOT use ticker age as evidence.

#### Scenario: Buffered text at the start

- **WHEN** the first 200 tokens arrive in one batch and 10 tokens then arrive every 100 ms
- **THEN** the opening batch is outside the timed span and live TPS reads about 100 tokens per second once evidence exists

#### Scenario: Pause

- **WHEN** output at 60 tokens per second pauses for 2 s and resumes at the same speed
- **THEN** live TPS falls through the pause as it enters the window instead of holding 60

#### Scenario: Early in a short stream

- **WHEN** only one output batch has arrived, 0.8 s ago
- **THEN** live TPS is unavailable

#### Scenario: Window shorter than 5 s

- **WHEN** 3 s have passed since the first output delta and the deltas after it carried 5 tokens every 100 ms
- **THEN** live TPS is about 50 tokens per second

#### Scenario: Delta across the window edge

- **WHEN** a delta of 30 tokens closes a 1 s interval of which 0.4 s lie inside the window
- **THEN** that delta contributes 12 tokens and 0.4 s

#### Scenario: Silence after output stops

- **WHEN** no output arrives for a full 5 s after a stream
- **THEN** live TPS approaches zero instead of remaining at the earlier rate

#### Scenario: Implausible live rate

- **WHEN** cumulative timed output exceeds 10 000 tokens per second with at least 50 visible tokens or timed thinking
- **THEN** live TPS is unavailable

### Requirement: Live TPS while thinking streams

While the first reasoning block streams fragments and qualifies as timed thinking, live TPS SHALL be calibrated thinking tokens so far divided by thinking time so far. While a later reasoning block is open, live TPS SHALL keep the selected basis and count elapsed time without adding thinking tokens. A reasoning block without fragments SHALL leave live TPS unavailable.

#### Scenario: Reasoning summaries

- **WHEN** a leading reasoning block has streamed enough separated batches for 4 s and its fragments amount to 640 calibrated tokens
- **THEN** live TPS is 160 tokens per second

#### Scenario: Hidden reasoning

- **WHEN** a reasoning block is open without fragments
- **THEN** live TPS is unavailable

#### Scenario: Later thinking in a visible-first stream

- **WHEN** a visible-first stream opens a later reasoning block that streams fragments
- **THEN** live TPS keeps measuring visible delivery and counts the block's elapsed time

### Requirement: Settled TPS with thinking

When the request observed a reasoning phase, settled TPS SHALL use sustained delivery timing. If the very first block is streamed reasoning that meets the timed reasoning evidence, all output tokens SHALL be divided by the time from the TTFT boundary to the last content delta. Otherwise visible output SHALL be measured from the end of the opening visible batch to the last visible delta, scaled by that batch's share of positive visible arriving estimates. Reported output SHALL be preferred, with positive reported reasoning subtracted for visible timing; without a positive reasoning count after observed thinking, raw visible estimates SHALL be used for speed only. Under 50 ms or without positive timed tokens the request SHALL have no settled TPS.

#### Scenario: Hidden reasoning

- **WHEN** usage reports 1200 output and 900 reasoning after a 20 s hidden block and 300 visible tokens arrive in 30 equal batches over 3 s
- **THEN** settled TPS uses the 300 visible tokens and their visible span, not the hidden 900 tokens or their time

#### Scenario: Hidden reasoning without a count

- **WHEN** a hidden reasoning block lasts 2 s before a 5 s stream at 100 estimated tokens per second and usage reports 1500 output tokens without reasoning
- **THEN** settled TPS is about 100 from visible delivery, not about 214 from the reported output

#### Scenario: Leading streamed reasoning qualifies

- **WHEN** the first block streams 300 ms of qualifying thinking followed immediately by 400 ms of output and usage reports 200 output tokens
- **THEN** the request has a settled TPS over the combined 700 ms

#### Scenario: Sparse summary does not qualify

- **WHEN** one summary chunk arrives with its block start at 10 s and ten visible batches of ten tokens follow every 10 ms
- **THEN** TTFT remains 10 s and settled TPS is computed from the visible delivery only

### Requirement: Settled TPS without thinking

When the request observed no reasoning phase, settled TPS SHALL divide the counted visible token basis by the time from the end of the opening visible arrival batch to the last visible delta, including stalls. The basis SHALL be reported output minus positive reported reasoning when present, otherwise the calibrated visible estimate; the opening batch's share of positive arrival estimates SHALL be excluded. The request SHALL require arrival evidence and positive timed tokens and duration.

#### Scenario: Reasoning reported but never streamed

- **WHEN** usage reports 1210 output tokens of which 900 are reasoning, no reasoning block was seen, and 10 estimated tokens arrive every 100 ms from 0 s to 3.0 s
- **THEN** settled TPS is 100, not about 400

#### Scenario: Short tool call

- **WHEN** a request without reasoning streams 12 tokens in 3 batches over 0.4 s
- **THEN** it has no settled TPS

#### Scenario: Opening backlog

- **WHEN** usage reports 600 output tokens, the first output delta carries 100 estimated tokens and 10 estimated tokens follow every 100 ms until 5.0 s
- **THEN** the 100 opening tokens are excluded and the remaining 500 over 5 s give about 100 tokens per second

#### Scenario: Short fast reply

- **WHEN** many visible tokens arrive in closely spaced separated milliseconds beginning 1.4 s after submission
- **THEN** TTFT is 1.4 s and the reply is rated from its sustained visible delivery rather than rejected for lasting under a second

#### Scenario: Sparse reply

- **WHEN** three visible batches arrive over 400 ms without thinking
- **THEN** there is no settled or active TPS

#### Scenario: No arriving estimate

- **WHEN** usage reports output 100 and whitespace-only output deltas add no estimate
- **THEN** generated tokens and generation time are zero and the request has no settled TPS

### Requirement: Missing or inconsistent usage

Without a positive reported output count, settled figures SHALL use the calibrated estimate and SHALL NOT update calibration. Reported output SHALL be rounded only when estimated. Reported reasoning SHALL be capped at the reported output, and negative or non-finite counts SHALL be treated as absent.

#### Scenario: Provider reports no usage

- **WHEN** a request finishes without usage after streaming an estimated 500 tokens over 5 s of counted time
- **THEN** settled TPS is about 100

#### Scenario: Inconsistent usage

- **WHEN** usage reports reasoning 500 for output 300, or a negative or non-finite count
- **THEN** reasoning is capped at the output and invalid counts are treated as absent

### Requirement: Burst detection

A completed request SHALL be a burst in two cases. With no timed reasoning, a reply with at least 50 visible tokens SHALL be `few-batches` when it has no separated arrival gap or fewer than five visible batches spanning under 50 ms. With at least 50 visible tokens or timed reasoning, a timed rate above 10 000 tokens per second SHALL be `rate`. Arrival concentration over 100 ms SHALL NOT be a separate burst rule, and reasoning fragments SHALL NOT be burst evidence.

#### Scenario: Reply in one piece

- **WHEN** a 900-token reply arrives in 3 fragments
- **THEN** the request is a burst with reason `few-batches`

#### Scenario: Short reply

- **WHEN** a 12-token reply arrives in 3 fragments
- **THEN** the request is not a burst and has no TPS

#### Scenario: Fast genuine stream

- **WHEN** 400 fragments arrive about 3 ms apart
- **THEN** the request is not a burst

#### Scenario: Flush in the middle of a slow stream

- **WHEN** a slow stream receives one dense 400-token flush and then continues
- **THEN** the request is not a burst and its sustained rate includes the whole span

#### Scenario: Hidden reasoning then a short tool call

- **WHEN** usage reports output 940 and reasoning 900 after a hidden block, and 40 visible tokens arrive in 3 fragments
- **THEN** the request is not a burst because only 40 output-stream tokens arrived

### Requirement: Burst throughput

A burst request SHALL have no generation, active, output or thinking TPS. A settled burst request SHALL report throughput instead: total output tokens divided by the whole request time.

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

With a positive reasoning count, visible usage (output minus reasoning) and streamed reasoning SHALL be sampled separately against their raw estimates. Without a positive reasoning count, reported output SHALL be sampled against all streamed raw estimates, and the sample SHALL be discarded when any block was hidden. Zero or non-finite reasoning counts SHALL behave like an absent breakdown. No ratio SHALL update from an aborted request.

#### Scenario: Full reasoning text without a count

- **WHEN** usage reports 900 output tokens without a positive reasoning count after 500 estimated thinking and 250 estimated output tokens
- **THEN** the output sample is 900 / 750 = 1.2

#### Scenario: Hidden reasoning without a count

- **WHEN** usage reports 1500 output tokens without a reasoning count, a reasoning block produced no fragments and the answer was estimated at 300 tokens
- **THEN** no ratio changes

#### Scenario: Reasoning reported as zero with streamed thinking

- **WHEN** usage reports 900 output and reasoning 0 after 500 estimated thinking and 250 estimated output tokens
- **THEN** the output sample is 900 / 750 = 1.2 and no thinking ratio updates

### Requirement: Thinking and visible output counts

A request's thinking tokens SHALL be the reported reasoning count when positive, otherwise the calibrated estimate of streamed reasoning capped at the reported output, otherwise absent. Its visible output tokens SHALL be the output tokens minus the thinking tokens.

#### Scenario: Streamed reasoning without a count

- **WHEN** usage reports 900 output tokens without a reasoning count and the streamed reasoning is estimated at 500 calibrated tokens
- **THEN** the request has 500 thinking and 400 visible output tokens

### Requirement: Arrival batches

Same-phase fragments SHALL share an arrival batch while they arrive less than 1 ms after the batch's first fragment. With DSH's whole-millisecond timestamps, fragments in the same millisecond share a batch and distinct milliseconds are separated arrivals. A batch SHALL end at its last fragment, and its tokens SHALL merge without double-counting time.

#### Scenario: Same millisecond

- **WHEN** two same-phase fragments arrive with the same DSH timestamp
- **THEN** they form one batch whose end is that timestamp and whose tokens add together

#### Scenario: Next millisecond

- **WHEN** a same-phase fragment arrives one millisecond after the previous batch's first fragment
- **THEN** it starts a new separated batch

#### Scenario: Moved endpoint

- **WHEN** a later same-millisecond fragment extends an existing batch
- **THEN** the batch end advances to that fragment without counting its interval twice

### Requirement: Visible timing evidence

Visible timing SHALL require at least five visible batches, at least four separated gaps covering at least half the visible span, at least 50 ms from the end of the opening batch to the last visible fragment, and either at least 32 timed tokens or a visible span of at least 1 s. Insufficient evidence SHALL leave TPS absent rather than substitute request throughput for a normal sample.

#### Scenario: Steady short stream

- **WHEN** 100 visible tokens arrive in batches of 20 tokens every 20 ms
- **THEN** the stream meets the visible evidence rule and is rated over its 80 ms span

#### Scenario: Three sparse batches

- **WHEN** three visible batches arrive over 400 ms
- **THEN** the evidence rule fails and no sustained TPS exists

#### Scenario: Few small batches

- **WHEN** five batches arrive within 30 ms carrying 10 timed tokens
- **THEN** the evidence rule fails for lack of span and timed tokens

### Requirement: Thinking timing evidence

Timed thinking SHALL require at least half its span in separated time and either a span of at least 1 s or a span of at least 50 ms with five thinking batches, four separated gaps and 32 raw estimated tokens. An explicit start-to-first-fragment wait of at least 0.25 ms MAY count toward separated time but not toward gaps.

#### Scenario: Sparse summary with explicit start

- **WHEN** a thinking block starts at 8 s and its first summary chunk arrives at 10 s
- **THEN** the explicit wait makes the reasoning evidence qualify for inclusive timing

#### Scenario: Summary at its own start

- **WHEN** a single summary chunk arrives in the same millisecond as its block start
- **THEN** it has neither a separated gap nor sufficient separated time and does not qualify

#### Scenario: Dense short reasoning chain

- **WHEN** 400 thinking tokens stream in 40 separated batches over 200 ms
- **THEN** the reasoning evidence qualifies even though the span is under 1 s

### Requirement: Timed reasoning basis

Inclusive timing SHALL apply only when the very first content block is streamed thinking that passes thinking timing evidence and no visible content preceded it. A prior hidden reasoning block SHALL disqualify inclusive timing. Later reasoning SHALL add elapsed visible-delivery time without contributing thinking tokens; without inclusive timing the origin SHALL be the end of the opening visible batch.

#### Scenario: Hidden block before streamed reasoning

- **WHEN** a hidden reasoning block precedes a 400-token streamed block over 200 ms and a 60-token tool call
- **THEN** only visible delivery is eligible and the atomic tool call leaves the request unrated

#### Scenario: Thinking after visible output

- **WHEN** text streams first and a later thinking block streams for 2 s between visible batches
- **THEN** the 2 s lowers visible-delivery speed and no thinking token enters its numerator

#### Scenario: Late summary with usage reasoning

- **WHEN** a single summary chunk at its start boundary precedes visible delivery and usage reports reasoning
- **THEN** only the visible usage enters the visible-delivery numerator

### Requirement: Request diagnostics

A request record SHALL expose `endToEndTps` for positive output over positive total request seconds, including TTFT and trailing protocol time, and `stallRatio` as stall time divided by positive sustained time, at most 1. `outputTps` and `thinkingTps` SHALL require at least 1 s of their phase span and SHALL be absent on bursts. No diagnostic SHALL replace or alter the primary sustained sample.

#### Scenario: Paused stream

- **WHEN** two uniform 1 s stretches at 1500 tokens per second surround a 1.5 s pause ending in one token, with 3002 total output and 5 s request time
- **THEN** sustained TPS is about 857, stall ratio is about 0.429 and end-to-end TPS is about 600

#### Scenario: Burst has no phase rates

- **WHEN** a request is marked burst
- **THEN** its TPS, active TPS, output TPS and thinking TPS are absent

### Requirement: Active diagnostic

`activeTps` SHALL be exposed only alongside a sustained TPS when at least 1 s remains after excluding phase openings, stalls and their adaptive recovery windows, and the retained token estimate is positive. Each recovery window SHALL last 300 ms after the opening or recovery batch and extend in 100 ms steps to at most 1.5 s while arrivals exceed 2.5 times the established pace, or a drop rule when no pace is established.

#### Scenario: Clean but short retained time

- **WHEN** a qualified visible stream lasts 1.2 s and has a 300 ms opening filter
- **THEN** sustained TPS exists but the remaining 900 ms provide no active TPS

#### Scenario: Enough retained time

- **WHEN** 10 tokens arrive every 100 ms from 0 through 1.3 s without stalls
- **THEN** both sustained and active TPS are about 100 tokens per second

### Requirement: Throughput fallback

A settled non-burst request without sustained TPS SHALL record `throughputTps` as total output tokens divided by total request seconds when it has at least 50 visible tokens by the burst size rule and positive output and elapsed time. Aborted requests, rated requests and replies with fewer than 50 visible tokens SHALL NOT record it. The fallback SHALL NOT mark a burst or feed the primary TPS average.

#### Scenario: Too little timing evidence

- **WHEN** a 300-token settled answer arrives in three batches spanning 400 ms after 1.4 s TTFT
- **THEN** it is not a burst, has no sustained or active TPS, and has fallback throughput of about 167 tokens per second

#### Scenario: Tiny tool call

- **WHEN** a 20-token tool call settles without a sustained rate
- **THEN** it records no fallback throughput and still reports end-to-end TPS when elapsed time is positive

#### Scenario: Aborted request

- **WHEN** the user stops a request that streamed 60 visible tokens
- **THEN** it has end-to-end TPS but no fallback throughput
