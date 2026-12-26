# telemetry-records Specification

## Purpose

Define what is stored about each turn and request, and where.

## Requirements

### Requirement: One stored record per turn

When a turn ends, the plugin SHALL store one record holding the turn number, its start time, its duration, whether it completed, and one entry per measured request. A turn without a measured request SHALL store nothing. Failed attempts SHALL be left out; an interrupted request SHALL be included and marked as aborted.

#### Scenario: Turn with a tool call

- **WHEN** a turn makes two requests with a tool run between them
- **THEN** one record with two request entries is stored

#### Scenario: Stop button

- **WHEN** the user stops a streaming reply
- **THEN** the turn's record is stored, not marked as completed, and its request is marked as aborted

### Requirement: Request entry

A request entry SHALL hold the provider and model, outcome, whether it was a burst and its reason if any, a sustained rate basis marker, TTFT, time to first text or tool fragment, elapsed, thinking and output time, sustained generation time and generated tokens, TPS, active TPS, end-to-end TPS, stall ratio, output TPS, thinking TPS and fallback throughput, token counts (input, cache read, cache write, output, visible output, thinking), whether tokens were estimated, whether thinking was absent, hidden or streamed, and fragment, stall and stalled-time counts. A new entry SHALL carry `rateBasis: "sustained"`. A figure that is not available SHALL be `null`.

#### Scenario: Request without reasoning

- **WHEN** a reply without a reasoning block is recorded
- **THEN** its thinking is `none`, its thinking TPS is `null`, its burst is `false` and its rate basis is `sustained`

#### Scenario: Sustained short reply

- **WHEN** a completed non-burst reply streams with enough separated arrivals to rate
- **THEN** its entry records positive generation time and generated tokens, no burst reason and its sustained TPS

#### Scenario: Burst reply

- **WHEN** a reply arrives in too few visible batches to rate
- **THEN** its entry has burst `true`, a burst reason, no TPS and a throughput figure when it has at least 50 visible tokens

### Requirement: Records live outside the session log

Records SHALL be kept in DSH's storage service under the domain `better_tps`, one document per session. They SHALL survive a Host restart and SHALL contain no message text. A failed write SHALL be logged and SHALL NOT affect the session or the control.

#### Scenario: Host restart

- **WHEN** the Host restarts and a further turn completes in the same session
- **THEN** the session's document holds the earlier records and the new one

#### Scenario: Forked session

- **WHEN** a session is forked and a turn completes in the fork
- **THEN** the fork's document holds only the turns made in the fork

### Requirement: Older stored records remain readable

Stored request entries written before the sustained basis SHALL remain readable without rewriting the session document. An entry whose `burst` is a string or null SHALL be decoded to a burst flag with its known reason, and an obsolete `cluster` reason SHALL leave the burst flag set without a reason. Missing sustained fields SHALL decode as null, and the entry SHALL keep its token, TTFT and stall figures.

#### Scenario: Legacy burst entry

- **WHEN** a stored entry has `burst: "few-batches"` and no sustained fields
- **THEN** it decodes as a burst with reason `few-batches` and null sustained fields

#### Scenario: Legacy cluster entry

- **WHEN** a stored entry has `burst: "cluster"` and no rate basis
- **THEN** it decodes as a burst with no burst reason and remains in the model's request count

#### Scenario: Legacy non-burst entry

- **WHEN** a stored entry has `burst: null` and speed figures from the old rules
- **THEN** it remains readable and counts toward requests, TTFT and stalls
