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

A request entry SHALL hold the provider and model, the outcome, the burst reason if any, TTFT, time to the first text or tool fragment, elapsed, thinking and output time, TPS, output TPS, thinking TPS and throughput, token counts (input, cache read, cache write, output, visible output, thinking), whether tokens were estimated, whether thinking was absent, hidden or streamed, and the number of fragments, stalls and stalled time. A figure that is not available SHALL be `null`.

#### Scenario: Request without reasoning

- **WHEN** a reply without a reasoning block is recorded
- **THEN** its thinking is `none` and its thinking TPS is `null`

### Requirement: Records live outside the session log

Records SHALL be kept in DSH's storage service under the domain `better_tps`, one document per session. They SHALL survive a Host restart and SHALL contain no message text. A failed write SHALL be logged and SHALL NOT affect the session or the control.

#### Scenario: Host restart

- **WHEN** the Host restarts and a further turn completes in the same session
- **THEN** the session's document holds the earlier records and the new one

#### Scenario: Forked session

- **WHEN** a session is forked and a turn completes in the fork
- **THEN** the fork's document holds only the turns made in the fork
